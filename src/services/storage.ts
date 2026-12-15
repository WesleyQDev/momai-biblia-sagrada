import {
  MAX_BOOKMARKS,
  MAX_BOOKMARK_NOTE_LENGTH,
  bookmarkKey,
  bookmarkRef,
  normalizeBookmarks,
  type BibleBookmark
} from '../types/bookmarks'
import type { BibleDailyTracker, ReadingProgress, TodayCompletedChapter } from '../types/reading'
import { isBibleLanguageId, type BibleLanguageId } from './bible-languages'
import { bibleData } from './bible-data'
import { executeBibleTool, hasWorkerBridge } from './worker-bridge'

/**
 * Sync debt (documented, not solved here): bookmarks, last reading and the
 * active language have a canonical copy in the host KV store through the
 * worker commands (import_bookmarks, list_bookmarks, set_last_reading,
 * get_last_reading, set_active_language). Other preferences (daily tracker,
 * harpa favorites and last hymn, text zoom, etc.) still live only in
 * localStorage under this `momai_biblia_v1_` prefix, outside the host direct
 * cleanup. Migrating those preferences needs a command/sync architecture in
 * the worker; do not invent storage outside the SDK to work around it.
 */
const PREFIX = 'momai_biblia_v1_'

export function getTodayDateString(d: Date = new Date()): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}


// Total hymns in the Harpa Cristã dataset (assets/harpa/harpa-crista.json).
// Bounds keep a corrupted value from opening a missing hymn screen.
const HARPA_TOTAL_HYMNS = 640

const memoryFallback = new Map<string, string>()

// ---------------------------------------------------------------------------
// Worker sync: bookmarks and reading progress are owned by the background
// worker (host SQLite, shared with the AI tools). This module keeps the local
// cache for instant reads and mirrors every change through the command bridge.
// ---------------------------------------------------------------------------

const DIRTY_FLAG_KEY = `${PREFIX}worker_dirty`
const MIGRATED_FLAG_KEY = `${PREFIX}worker_migrated`
const BOOKMARK_REMOVALS_KEY = `${PREFIX}bookmark_removals`
const HYDRATE_MIN_INTERVAL_MS = 3000

type DirtyKey = 'bookmarks' | 'reading'

interface HydratedPayload {
  bookmarks?: BibleBookmark[]
  lastReading?: ReadingProgress
}

const hydratedListeners = new Set<(payload: HydratedPayload) => void>()
let hydrationPromise: Promise<HydratedPayload | null> | null = null
let lastHydrationAt = 0
let syncInitialized = false

// In-memory generations: bumped on every local mutation so an async push or
// hydration fetch can tell whether the local copy changed while it was away.
let bookmarksGeneration = 0
let readingGeneration = 0
let bookmarksPushInFlight: Promise<boolean> | null = null
let bookmarksPushQueued = false
let readingPushInFlight: Promise<boolean> | null = null
let readingPushQueued = false

function readDirtyKeys(): Set<DirtyKey> {
  try {
    const raw = readValue(DIRTY_FLAG_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? (parsed as DirtyKey[]) : [])
  } catch {
    return new Set()
  }
}

function writeDirtyKeys(keys: Set<DirtyKey>): void {
  writeValue(DIRTY_FLAG_KEY, JSON.stringify([...keys]))
}

function markDirty(key: DirtyKey): void {
  const keys = readDirtyKeys()
  if (!keys.has(key)) {
    keys.add(key)
    writeDirtyKeys(keys)
  }
}

function clearDirty(key: DirtyKey): void {
  const keys = readDirtyKeys()
  if (keys.delete(key)) writeDirtyKeys(keys)
}

function isMigrated(): boolean {
  return readValue(MIGRATED_FLAG_KEY) === '1'
}

function setMigrated(): void {
  writeValue(MIGRATED_FLAG_KEY, '1')
}

// Pending bookmark removals (tombstones): ids and refs removed locally that
// still have to be pushed to the worker, so a removal never resurrects when
// the remote list is hydrated before the push lands.
function readPendingRemovals(): string[] {
  try {
    const raw = readValue(BOOKMARK_REMOVALS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.filter((value): value is string => typeof value === 'string'))]
  } catch (e) {
    console.warn('[biblia:storage] Failed to parse pending bookmark removals:', e)
    return []
  }
}

function writePendingRemovals(removals: string[]): void {
  writeValue(BOOKMARK_REMOVALS_KEY, JSON.stringify([...new Set(removals)]))
}

function addPendingRemovals(ids: string[]): void {
  writePendingRemovals([...readPendingRemovals(), ...ids])
}

function clearPendingRemovals(sentIds: string[]): void {
  const sent = new Set(sentIds)
  writePendingRemovals(readPendingRemovals().filter((id) => !sent.has(id)))
}

function bookmarksEqual(a: BibleBookmark[], b: BibleBookmark[]): boolean {
  const left = normalizeBookmarks(a)
  const right = normalizeBookmarks(b)
  if (left.length !== right.length) return false
  return left.every((bookmark, index) => {
    const other = right[index]
    return (
      bookmark.id === other.id &&
      bookmark.bookId === other.bookId &&
      bookmark.bookName === other.bookName &&
      bookmark.bookAbbrev === other.bookAbbrev &&
      bookmark.testament === other.testament &&
      bookmark.chapter === other.chapter &&
      bookmark.verse === other.verse &&
      bookmark.text === other.text &&
      (bookmark.note ?? undefined) === (other.note ?? undefined) &&
      bookmark.createdAt === other.createdAt
    )
  })
}

function readingsEqual(a: ReadingProgress, b: ReadingProgress): boolean {
  return (
    a.bookId === b.bookId &&
    a.bookName === b.bookName &&
    a.bookAbbrev === b.bookAbbrev &&
    a.testament === b.testament &&
    a.chapter === b.chapter &&
    (a.verse ?? undefined) === (b.verse ?? undefined) &&
    a.updatedAt === b.updatedAt
  )
}

function readStoredLastReading(): ReadingProgress | null {
  try {
    const raw = readValue(`${PREFIX}last_reading`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as ReadingProgress) : null
  } catch (e) {
    console.warn('[biblia:storage] Failed to parse stored last reading:', e)
    return null
  }
}

interface PushOutcome {
  ok: boolean
  changedDuring: boolean
}

async function pushBookmarksOnce(): Promise<PushOutcome> {
  const generationAtStart = bookmarksGeneration
  const snapshot = normalizeBookmarks(bibleStorage.getBookmarks())
  if (snapshot.length > MAX_BOOKMARKS) {
    console.warn(
      `[biblia:storage] Refusing to push ${snapshot.length} bookmarks (max ${MAX_BOOKMARKS}); not truncating`
    )
    return { ok: false, changedDuring: bookmarksGeneration !== generationAtStart }
  }
  const removedIds = readPendingRemovals()
  let result: { ok?: boolean; bookmarks?: BibleBookmark[] } | null = null
  try {
    result = await executeBibleTool<{ ok?: boolean; bookmarks?: BibleBookmark[] }>('import_bookmarks', {
      bookmarks: snapshot,
      removedIds
    })
  } catch (e) {
    console.warn('[biblia:storage] Failed to push bookmarks:', e)
    return { ok: false, changedDuring: bookmarksGeneration !== generationAtStart }
  }
  if (!result || result.ok === false) {
    // Keep dirty flag and tombstones so the removal/mutation is retried later.
    return { ok: false, changedDuring: bookmarksGeneration !== generationAtStart }
  }
  const changedDuring = bookmarksGeneration !== generationAtStart
  if (!changedDuring) {
    clearDirty('bookmarks')
    clearPendingRemovals(removedIds)
    if (Array.isArray(result.bookmarks)) {
      bibleStorage.setBookmarksFromSync(result.bookmarks)
    }
  }
  // When the generation changed during the push, dirty and tombstones stay
  // pending and the serialized loop below pushes the current snapshot next.
  return { ok: true, changedDuring }
}

function pushBookmarks(): Promise<boolean> {
  if (bookmarksPushInFlight) {
    bookmarksPushQueued = true
    return bookmarksPushInFlight
  }
  bookmarksPushInFlight = (async (): Promise<boolean> => {
    try {
      for (;;) {
        bookmarksPushQueued = false
        const outcome = await pushBookmarksOnce()
        if (!outcome.ok) {
          bookmarksPushInFlight = null
          return false
        }
        if (!outcome.changedDuring && !bookmarksPushQueued) {
          bookmarksPushInFlight = null
          return true
        }
      }
    } catch (e) {
      console.warn('[biblia:storage] Failed to push bookmarks:', e)
      bookmarksPushInFlight = null
      return false
    }
  })()
  return bookmarksPushInFlight
}

async function pushReadingOnce(): Promise<PushOutcome> {
  const generationAtStart = readingGeneration
  const reading = readStoredLastReading()
  if (!reading) {
    if (readingGeneration === generationAtStart) clearDirty('reading')
    return { ok: true, changedDuring: readingGeneration !== generationAtStart }
  }
  let result: { ok?: boolean } | null = null
  try {
    result = await executeBibleTool<{ ok?: boolean }>('set_last_reading', {
      bookId: reading.bookId,
      chapter: reading.chapter,
      verse: reading.verse ?? 1
    })
  } catch (e) {
    console.warn('[biblia:storage] Failed to push last reading:', e)
    return { ok: false, changedDuring: readingGeneration !== generationAtStart }
  }
  if (!result || result.ok === false) {
    return { ok: false, changedDuring: readingGeneration !== generationAtStart }
  }
  const changedDuring = readingGeneration !== generationAtStart
  if (!changedDuring) clearDirty('reading')
  return { ok: true, changedDuring }
}

function pushReading(): Promise<boolean> {
  if (readingPushInFlight) {
    readingPushQueued = true
    return readingPushInFlight
  }
  readingPushInFlight = (async (): Promise<boolean> => {
    try {
      for (;;) {
        readingPushQueued = false
        const outcome = await pushReadingOnce()
        if (!outcome.ok) {
          readingPushInFlight = null
          return false
        }
        if (!outcome.changedDuring && !readingPushQueued) {
          readingPushInFlight = null
          return true
        }
      }
    } catch (e) {
      console.warn('[biblia:storage] Failed to push last reading:', e)
      readingPushInFlight = null
      return false
    }
  })()
  return readingPushInFlight
}

function notifyHydrated(payload: HydratedPayload): void {
  hydratedListeners.forEach((listener) => {
    try {
      listener(payload)
    } catch {
      // A broken listener must never break the sync loop
    }
  })
}

/**
 * Pulls bookmarks and reading progress from the worker (the same data the AI
 * uses) and applies pending local changes first. Returns the values that
 * changed, or null when the bridge is unavailable.
 */
function hydrateFromWorker(force = false): Promise<HydratedPayload | null> {
  if (typeof window === 'undefined' || !hasWorkerBridge()) return Promise.resolve(null)
  if (hydrationPromise) return hydrationPromise
  const nowMs = Date.now()
  if (!force && nowMs - lastHydrationAt < HYDRATE_MIN_INTERVAL_MS) return Promise.resolve(null)
  lastHydrationAt = nowMs

  hydrationPromise = (async () => {
    const payload: HydratedPayload = {}

    const language = bibleStorage.getBibleLanguageId()
    if (language) void executeBibleTool('set_active_language', { languageId: language })

    const dirty = readDirtyKeys()
    if (dirty.has('bookmarks')) await pushBookmarks()
    if (dirty.has('reading')) await pushReading()

    const generationBeforeList = bookmarksGeneration
    const list = await executeBibleTool<{ total?: number; bookmarks?: BibleBookmark[] }>(
      'list_bookmarks',
      {}
    )
    if (list) {
      const remote = normalizeBookmarks(Array.isArray(list.bookmarks) ? list.bookmarks : [])
      const local = bibleStorage.getBookmarks()
      // Only apply the remote copy when no local mutation raced the fetch and
      // nothing is still pending: overwriting a dirty cache (or one with
      // tombstones) would resurrect removals or lose local changes.
      const canApplyRemote =
        bookmarksGeneration === generationBeforeList &&
        !readDirtyKeys().has('bookmarks') &&
        readPendingRemovals().length === 0
      if (remote.length === 0 && local.length > 0 && !isMigrated()) {
        // One-time migration of bookmarks created before the worker sync.
        // Only mark migrated when the push actually succeeded; on failure the
        // local cache is preserved untouched for the next attempt.
        if (canApplyRemote) {
          const pushed = await pushBookmarks()
          if (pushed) {
            setMigrated()
            payload.bookmarks = bibleStorage.getBookmarks()
          }
        }
      } else {
        if (canApplyRemote && !isMigrated()) setMigrated()
        if (canApplyRemote && !bookmarksEqual(local, remote)) {
          bibleStorage.setBookmarksFromSync(remote)
          payload.bookmarks = remote
        }
      }
    }

    const generationBeforeReading = readingGeneration
    const remoteReading = await executeBibleTool<{ reading?: ReadingProgress | null }>(
      'get_last_reading',
      {}
    )
    if (
      remoteReading &&
      readingGeneration === generationBeforeReading &&
      !readDirtyKeys().has('reading')
    ) {
      const remote = remoteReading.reading
      const local = readStoredLastReading()
      if (remote && (!local || remote.updatedAt >= local.updatedAt)) {
        if (!local || !readingsEqual(local, remote)) {
          bibleStorage.setLastReadingFromSync(remote)
          payload.lastReading = remote
        }
      }
    }

    if (payload.bookmarks || payload.lastReading) notifyHydrated(payload)
    return payload
  })().finally(() => {
    hydrationPromise = null
  })

  return hydrationPromise
}


function readValue(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key)
    }
  } catch {
    // Private mode or unavailable storage falls through to memory
  }
  return memoryFallback.has(key) ? memoryFallback.get(key)! : null
}

function writeValue(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value)
      return
    }
  } catch (e) {
    console.warn('[biblia:storage] Failed to save preference:', e)
  }
  memoryFallback.set(key, value)
}

export const bibleStorage = {
  getBookmarks(): BibleBookmark[] {
    try {
      const data = readValue(`${PREFIX}bookmarks`)
      if (!data) return []
      const parsed = JSON.parse(data)
      if (!Array.isArray(parsed)) return []
      return normalizeBookmarks(parsed as BibleBookmark[])
    } catch (e) {
      console.warn('[biblia:storage] Failed to parse bookmarks:', e)
      return []
    }
  },

  setBookmarks(bookmarks: BibleBookmark[]): boolean {
    if (!Array.isArray(bookmarks)) {
      console.warn('[biblia:storage] Refusing to save bookmarks: expected an array')
      return false
    }
    const normalized = normalizeBookmarks(bookmarks)
    if (normalized.length > MAX_BOOKMARKS) {
      // Never truncate silently: reject and keep the previous local copy.
      console.warn(
        `[biblia:storage] Refusing to save ${normalized.length} bookmarks (max ${MAX_BOOKMARKS}); not truncating`
      )
      return false
    }
    writeValue(`${PREFIX}bookmarks`, JSON.stringify(normalized))
    bookmarksGeneration += 1
    markDirty('bookmarks')
    void pushBookmarks()
    return true
  },

  /** Applies the worker copy without echoing it back (sync-internal). */
  setBookmarksFromSync(bookmarks: BibleBookmark[]): void {
    try {
      const normalized = normalizeBookmarks(Array.isArray(bookmarks) ? bookmarks : [])
      writeValue(`${PREFIX}bookmarks`, JSON.stringify(normalized))
    } catch (e) {
      console.warn('[biblia:storage] Failed to cache bookmarks:', e)
    }
  },

  addBookmark(bookmark: Omit<BibleBookmark, 'id' | 'createdAt'>): BibleBookmark | null {
    if (
      bookmark.note !== undefined &&
      (typeof bookmark.note !== 'string' || bookmark.note.length > MAX_BOOKMARK_NOTE_LENGTH)
    ) {
      console.warn(
        `[biblia:storage] Refusing to save bookmark with invalid note (max ${MAX_BOOKMARK_NOTE_LENGTH} chars); not truncating`
      )
      return null
    }
    const bookmarks = this.getBookmarks()
    const now = Date.now()
    const id = `${bookmark.bookAbbrev}-${bookmark.chapter}-${bookmark.verse}-${now}`
    const newBookmark: BibleBookmark = {
      ...bookmark,
      id,
      createdAt: now
    }
    const newKey = bookmarkKey(newBookmark)
    const hasSameRef = bookmarks.some((b) => bookmarkKey(b) === newKey)
    if (!hasSameRef && bookmarks.length >= MAX_BOOKMARKS) {
      console.warn(
        `[biblia:storage] Refusing to add bookmark at the ${MAX_BOOKMARKS} limit; not truncating`
      )
      return null
    }
    // Avoid duplicate bookmarks for the same verse; updating an existing
    // reference is allowed even at the limit because the count does not grow.
    const filtered = bookmarks.filter((b) => bookmarkKey(b) !== newKey)
    filtered.unshift(newBookmark)
    if (!this.setBookmarks(filtered)) return null
    return newBookmark
  },

  removeBookmark(idOrRef: string): boolean {
    if (typeof idOrRef !== 'string' || !idOrRef) return false
    const bookmarks = this.getBookmarks()
    const removed = bookmarks.filter(
      (b) => b.id === idOrRef || bookmarkRef(b) === idOrRef || bookmarkKey(b) === idOrRef
    )
    if (removed.length === 0) return false
    const filtered = bookmarks.filter((b) => !removed.includes(b))
    // Register tombstones before saving/pushing so the push carries the
    // removals to the worker and hydration cannot resurrect them.
    const removalsBefore = readPendingRemovals()
    addPendingRemovals([
      idOrRef,
      ...removed.flatMap((b) => [b.id, bookmarkRef(b), bookmarkKey(b)])
    ])
    if (!this.setBookmarks(filtered)) {
      writePendingRemovals(removalsBefore)
      return false
    }
    return true
  },

  isVerseBookmarked(bookId: number, chapter: number, verse: number): boolean {
    const bookmarks = this.getBookmarks()
    return bookmarks.some((b) => b.bookId === bookId && b.chapter === chapter && b.verse === verse)
  },

  getLastReading(): ReadingProgress {
    try {
      const data = readValue(`${PREFIX}last_reading`)
      if (data) {
        return JSON.parse(data)
      }
    } catch (e) {
      console.warn('[biblia:storage] Failed to parse last reading:', e)
    }

    // Default to João 1. updatedAt stays 0 so the synthetic default never
    // blocks adoption of a real (possibly older) reading from the worker.
    return {
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 1,
      verse: 1,
      updatedAt: 0
    }
  },

  setLastReading(reading: ReadingProgress): void {
    writeValue(`${PREFIX}last_reading`, JSON.stringify(reading))
    readingGeneration += 1
    markDirty('reading')
    void pushReading()
  },

  /** Applies the worker copy without echoing it back (sync-internal). */
  setLastReadingFromSync(reading: ReadingProgress): void {
    writeValue(`${PREFIX}last_reading`, JSON.stringify(reading))
  },

  getBibleLanguageId(): BibleLanguageId | null {
    const saved = readValue(`${PREFIX}bible_language`)
    return isBibleLanguageId(saved) ? saved : null
  },

  setBibleLanguageId(id: BibleLanguageId): void {
    if (!isBibleLanguageId(id)) return
    writeValue(`${PREFIX}bible_language`, id)
    this.syncActiveLanguage(id)
  },

  /**
   * Tells the worker which translation the reader is using, so the AI tools
   * quote/search the same text shown on screen.
   */
  syncActiveLanguage(id: BibleLanguageId): void {
    if (!isBibleLanguageId(id)) return
    void executeBibleTool('set_active_language', { languageId: id })
  },

  /**
   * Refreshes the local cache from the worker (bookmarks + reading progress).
   * Returns the values that changed, or null when the bridge is unavailable.
   */
  hydrateFromWorker(force = false): Promise<HydratedPayload | null> {
    return hydrateFromWorker(force)
  },

  /** Subscribes to worker data that arrived and changed the local cache. */
  onHydrated(listener: (payload: HydratedPayload) => void): () => void {
    hydratedListeners.add(listener)
    return () => {
      hydratedListeners.delete(listener)
    }
  },

  /**
   * Hydrates immediately and whenever the window regains focus/visibility, so
   * bookmarks added by the AI show up without reopening the extension.
   */
  initDataSync(): () => void {
    if (syncInitialized || typeof window === 'undefined') return () => {}
    syncInitialized = true
    void hydrateFromWorker(true)

    const refresh = () => {
      void hydrateFromWorker()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
      syncInitialized = false
    }
  },

  getLastHymn(): number {
    const saved = Number(readValue(`${PREFIX}harpa_last_hymn`))
    return Number.isInteger(saved) && saved >= 1 && saved <= HARPA_TOTAL_HYMNS ? saved : 1
  },

  setLastHymn(number: number): void {
    if (!Number.isInteger(number) || number < 1 || number > HARPA_TOTAL_HYMNS) return
    writeValue(`${PREFIX}harpa_last_hymn`, String(number))
  },

  getHymnFavorites(): number[] {
    const saved = readValue(`${PREFIX}harpa_favorites`)
    if (!saved) return []
    try {
      const parsed = JSON.parse(saved)
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (value): value is number => Number.isInteger(value) && value >= 1 && value <= HARPA_TOTAL_HYMNS
      )
    } catch {
      return []
    }
  },

  isHymnFavorite(number: number): boolean {
    return this.getHymnFavorites().includes(number)
  },

  addHymnFavorite(number: number): void {
    if (!Number.isInteger(number) || number < 1 || number > HARPA_TOTAL_HYMNS) return
    const favorites = this.getHymnFavorites()
    if (favorites.includes(number)) return
    writeValue(`${PREFIX}harpa_favorites`, JSON.stringify([number, ...favorites]))
  },

  removeHymnFavorite(number: number): void {
    const favorites = this.getHymnFavorites().filter((value) => value !== number)
    writeValue(`${PREFIX}harpa_favorites`, JSON.stringify(favorites))
  },

  getTextZoom(): number {
    const raw = readValue(`${PREFIX}text_zoom`)
    const val = raw ? parseFloat(raw) : 0.95
    return Number.isFinite(val) && val >= 0.75 && val <= 1.8 ? val : 0.95
  },

  setTextZoom(zoom: number): void {
    if (!Number.isFinite(zoom)) return
    const clamped = Math.max(0.75, Math.min(1.8, +zoom.toFixed(2)))
    writeValue(`${PREFIX}text_zoom`, String(clamped))
  },

  getDailyTracker(): BibleDailyTracker {
    const today = getTodayDateString()
    const raw = readValue(`${PREFIX}daily_tracker`)
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<BibleDailyTracker>
        const dailyGoal = Math.max(1, Math.min(20, Number(parsed.dailyGoal) || 3))
        const currentBookId = Number(parsed.currentBookId) || 1
        const currentChapter = Number(parsed.currentChapter) || 1
        const totalChaptersRead = Number(parsed.totalChaptersRead) || 0
        const streakDays = Number(parsed.streakDays) || 0
        const lastStreakDate = typeof parsed.lastStreakDate === 'string' ? parsed.lastStreakDate : ''
        const lastActiveDate = typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : today

        // If today is a new day compared to last active date, reset today's session
        if (lastActiveDate !== today) {
          const updated: BibleDailyTracker = {
            currentBookId,
            currentChapter,
            dailyGoal,
            completedToday: 0,
            lastActiveDate: today,
            totalChaptersRead,
            streakDays,
            lastStreakDate,
            todayCompletedChapters: []
          }
          this.setDailyTracker(updated)
          return updated
        }

        return {
          currentBookId,
          currentChapter,
          dailyGoal,
          completedToday: Number(parsed.completedToday) || 0,
          lastActiveDate: today,
          totalChaptersRead,
          streakDays,
          lastStreakDate,
          todayCompletedChapters: Array.isArray(parsed.todayCompletedChapters)
            ? (parsed.todayCompletedChapters as TodayCompletedChapter[])
            : []
        }
      } catch (e) {
        console.warn('[biblia:storage] Failed to parse daily tracker:', e)
      }
    }

    // Default tracker starting from Genesis 1 or last reading
    const last = this.getLastReading()
    const initialTracker: BibleDailyTracker = {
      currentBookId: last.bookId || 1,
      currentChapter: last.chapter || 1,
      dailyGoal: 3,
      completedToday: 0,
      lastActiveDate: today,
      totalChaptersRead: 0,
      streakDays: 0,
      lastStreakDate: '',
      todayCompletedChapters: []
    }
    return initialTracker
  },

  setDailyTracker(tracker: BibleDailyTracker): void {
    try {
      writeValue(`${PREFIX}daily_tracker`, JSON.stringify(tracker))
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('momai_biblia_tracker_update', { detail: tracker }))
      }
    } catch (e) {
      console.warn('[biblia:storage] Failed to save daily tracker:', e)
    }
  },

  advanceDailyTracker(customGoal?: number): BibleDailyTracker {
    const tracker = this.getDailyTracker()
    const today = getTodayDateString()
    const targetGoal = customGoal && customGoal > 0 ? customGoal : tracker.dailyGoal || 3

    // Record currently completed chapter
    const completedItem: TodayCompletedChapter = {
      bookId: tracker.currentBookId,
      chapter: tracker.currentChapter,
      completedAt: Date.now()
    }
    const todayChapters = [...tracker.todayCompletedChapters, completedItem]
    const nextCompletedToday = tracker.completedToday + 1
    const nextTotalRead = tracker.totalChaptersRead + 1

    let nextStreakDays = tracker.streakDays
    let nextLastStreakDate = tracker.lastStreakDate
    if (nextCompletedToday >= targetGoal && tracker.lastStreakDate !== today) {
      nextStreakDays += 1
      nextLastStreakDate = today
    }

    // Calculate next chapter
    const nextStep = bibleData.getNextChapter(tracker.currentBookId, tracker.currentChapter)
    const nextBookId = nextStep ? nextStep.bookId : 1
    const nextChapter = nextStep ? nextStep.chapter : 1

    const updated: BibleDailyTracker = {
      currentBookId: nextBookId,
      currentChapter: nextChapter,
      dailyGoal: targetGoal,
      completedToday: nextCompletedToday,
      lastActiveDate: today,
      totalChaptersRead: nextTotalRead,
      streakDays: nextStreakDays,
      lastStreakDate: nextLastStreakDate,
      todayCompletedChapters: todayChapters
    }

    this.setDailyTracker(updated)

    // Also synchronize lastReading in storage so main reader opens right at the new chapter
    const nextBook = bibleData.getBookById(nextBookId)
    if (nextBook) {
      this.setLastReading({
        bookId: nextBookId,
        bookName: nextBook.name,
        bookAbbrev: nextBook.abbrev,
        testament: nextBook.testament,
        chapter: nextChapter,
        verse: 1,
        updatedAt: Date.now()
      })
    }

    return updated
  },

  resetDailyTrackerToday(): BibleDailyTracker {
    const tracker = this.getDailyTracker()
    const today = getTodayDateString()
    const updated: BibleDailyTracker = {
      ...tracker,
      completedToday: 0,
      lastActiveDate: today,
      todayCompletedChapters: []
    }
    this.setDailyTracker(updated)
    return updated
  },

  resetEntireBibleReading(): BibleDailyTracker {
    const tracker = this.getDailyTracker()
    const today = getTodayDateString()
    const updated: BibleDailyTracker = {
      currentBookId: 1,
      currentChapter: 1,
      dailyGoal: tracker.dailyGoal || 3,
      completedToday: 0,
      lastActiveDate: today,
      totalChaptersRead: 0,
      streakDays: 0,
      lastStreakDate: '',
      todayCompletedChapters: []
    }
    this.setDailyTracker(updated)

    const gen = bibleData.getBookById(1)
    if (gen) {
      this.setLastReading({
        bookId: 1,
        bookName: gen.name,
        bookAbbrev: gen.abbrev,
        testament: gen.testament,
        chapter: 1,
        verse: 1,
        updatedAt: Date.now()
      })
    }

    return updated
  },

  setDailyGoal(goal: number): BibleDailyTracker {
    const tracker = this.getDailyTracker()
    const clamped = Math.max(1, Math.min(20, goal))
    const updated: BibleDailyTracker = {
      ...tracker,
      dailyGoal: clamped
    }
    this.setDailyTracker(updated)
    return updated
  }
}

