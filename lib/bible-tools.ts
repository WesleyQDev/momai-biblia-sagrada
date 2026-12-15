import {
  buildBookLookup,
  buildVerseIndex,
  findBook,
  getChapterFromBooks,
  getVerseFromBooks,
  parseVerseReference,
  searchReference,
  searchVerseIndex,
  type BookLookup,
  type IndexedVerse
} from '../src/services/bible-search-core.ts'
import { CURATED_PASSAGES } from '../src/services/curated-verse-refs.ts'
import type { BibleVerse, RawBibleBook, Testament } from '../src/types/bible.ts'
import {
  MAX_BOOKMARKS,
  MAX_BOOKMARK_ABBREV_LENGTH,
  MAX_BOOKMARK_ID_LENGTH,
  MAX_BOOKMARK_NAME_LENGTH,
  MAX_BOOKMARK_NOTE_LENGTH,
  MAX_BOOKMARK_TEXT_LENGTH,
  MAX_BIBLE_CHAPTER,
  MAX_BIBLE_VERSE,
  bookmarkKey,
  bookmarkRef,
  normalizeBookmarks,
  type BibleBookmark
} from '../src/types/bookmarks.ts'

export { MAX_BOOKMARKS }

/**
 * Bible tool implementations used by the persistent background worker.
 *
 * The module is deliberately free of Node APIs, IPC and bundled JSON: the
 * worker (runtime.ts) and the tests inject the active dataset, the host
 * storage, and the event emitter, so every tool can be exercised in isolation.
 *
 * This module only implements handlers. The public tool declarations shown
 * to the model live in runtime.ts. The `import_bookmarks`,
 * `report_daily_verse` and `set_active_language` handlers are internal UI
 * sync commands (the reader screen reports imported bookmarks, the shown
 * daily verse and the active translation through the worker bridge); they
 * are intentionally not declared as public model tools.
 */

export interface BibleToolStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

export interface BibleTranslationInfo {
  id: string
  name: string
  short: string
}

export interface BibleToolsDeps {
  /** Books of the translation the reader currently has selected. */
  getBooks(): Promise<RawBibleBook[]>
  /** Translation metadata matching getBooks(). */
  getTranslation(): Promise<BibleTranslationInfo>
  storage: BibleToolStorage
  /** Sends an extension event to the host (automations, listeners). */
  emit(eventType: string, data: Record<string, unknown>): void
  /** Validates a language id before persisting it. */
  isValidLanguage(id: unknown): boolean
  now?(): number
}

export const BOOKMARKS_KEY = 'bookmarks'
export const READING_KEY = 'reading-progress'
export const ACTIVE_LANGUAGE_KEY = 'active-language'

interface DatasetContext {
  id: string
  books: RawBibleBook[]
  lookup: BookLookup
  index: IndexedVerse[]
}

interface ReadingProgress {
  bookId: number
  bookName: string
  bookAbbrev: string
  testament: Testament
  chapter: number
  verse: number
  updatedAt: number
}

type SearchTestament = Testament | 'ALL'

/** Strict integer check: only actual number values, never coerced strings. */
function isStrictInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

/**
 * Parses the optional testament argument without any silent fallback:
 * `undefined` means ALL, a valid value passes through, anything else
 * (including null and unknown strings) is rejected as null.
 */
function parseTestamentArg(value: unknown): SearchTestament | null {
  if (value === undefined) return 'ALL'
  if (value === 'AT' || value === 'NT' || value === 'ALL') return value
  return null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Converts a stored entry into a safe bookmark (or null when it cannot be
 * trusted). Core identity fields must be strictly valid; descriptive
 * fields missing from legacy entries are filled from the book id, and an
 * invalid timestamp only affects ordering (falls back to 0).
 */
function toStoredBookmark(value: unknown): BibleBookmark | null {
  if (!isPlainObject(value)) return null
  if (
    typeof value.id !== 'string' ||
    value.id.length === 0 ||
    value.id.length > MAX_BOOKMARK_ID_LENGTH
  ) {
    return null
  }
  if (!isStrictInteger(value.bookId) || value.bookId < 1 || value.bookId > 66) return null
  if (!isStrictInteger(value.chapter) || value.chapter < 1 || value.chapter > MAX_BIBLE_CHAPTER) {
    return null
  }
  if (!isStrictInteger(value.verse) || value.verse < 1 || value.verse > MAX_BIBLE_VERSE) {
    return null
  }
  if (typeof value.text !== 'string' || value.text.length > MAX_BOOKMARK_TEXT_LENGTH) return null
  if (typeof value.bookName !== 'undefined' && typeof value.bookName !== 'string') return null
  if (
    typeof value.bookName === 'string' &&
    value.bookName.length > MAX_BOOKMARK_NAME_LENGTH
  ) {
    return null
  }
  if (typeof value.bookAbbrev !== 'undefined' && typeof value.bookAbbrev !== 'string') return null
  if (
    typeof value.bookAbbrev === 'string' &&
    value.bookAbbrev.length > MAX_BOOKMARK_ABBREV_LENGTH
  ) {
    return null
  }
  if (
    typeof value.testament !== 'undefined' &&
    value.testament !== 'AT' &&
    value.testament !== 'NT'
  ) {
    return null
  }
  if (
    typeof value.note !== 'undefined' &&
    (typeof value.note !== 'string' || value.note.length > MAX_BOOKMARK_NOTE_LENGTH)
  ) {
    return null
  }
  const createdAt =
    typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) && value.createdAt >= 0
      ? value.createdAt
      : 0
  return {
    id: value.id,
    bookId: value.bookId,
    bookName: typeof value.bookName === 'string' ? value.bookName : '',
    bookAbbrev: typeof value.bookAbbrev === 'string' ? value.bookAbbrev : '',
    testament:
      value.testament === 'AT' || value.testament === 'NT'
        ? value.testament
        : value.bookId <= 39
          ? 'AT'
          : 'NT',
    chapter: value.chapter,
    verse: value.verse,
    text: value.text,
    note: typeof value.note === 'string' ? value.note : '',
    createdAt
  }
}

function isReading(value: unknown): value is ReadingProgress {
  if (!isPlainObject(value)) return false
  if (!isStrictInteger(value.bookId) || value.bookId < 1 || value.bookId > 66) return false
  if (!isStrictInteger(value.chapter) || value.chapter < 1) return false
  if (
    typeof value.verse !== 'undefined' &&
    (!isStrictInteger(value.verse) || value.verse < 1)
  ) {
    return false
  }
  return true
}

const BOOKMARK_REQUIRED_FIELDS = [
  'id',
  'bookId',
  'bookName',
  'bookAbbrev',
  'testament',
  'chapter',
  'verse',
  'text',
  'createdAt'
] as const

/**
 * Strictly validates one imported bookmark against BOOKMARK_ITEM_SCHEMA.
 * Returns the normalized bookmark (missing `note` becomes '') or an error
 * message naming the index and field. Nothing is filtered or truncated:
 * the caller rejects the whole import when this returns an error.
 */
function validateImportedBookmark(value: unknown, index: number): BibleBookmark | string {
  const prefix = `Marcador inválido no índice ${index}: `
  if (!isPlainObject(value)) return `${prefix}item deve ser um objeto.`

  const allowed = new Set<string>([...BOOKMARK_REQUIRED_FIELDS, 'note'])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) return `${prefix}campo desconhecido "${key}".`
  }
  for (const field of BOOKMARK_REQUIRED_FIELDS) {
    if (!(field in value)) return `${prefix}campo "${field}" é obrigatório.`
  }

  const checkString = (field: string, maxLength: number, allowEmpty = false): string | null => {
    const fieldValue = value[field]
    if (typeof fieldValue !== 'string') return `${prefix}${field} deve ser texto.`
    if (fieldValue.length > maxLength) {
      return `${prefix}${field} excede ${maxLength} caracteres.`
    }
    if (!allowEmpty && fieldValue.trim().length === 0) {
      return `${prefix}${field} não pode ser vazio.`
    }
    return null
  }
  const checkRange = (
    field: string,
    minimum: number,
    maximum: number
  ): number | string => {
    const fieldValue = value[field]
    if (!isStrictInteger(fieldValue)) return `${prefix}${field} deve ser número inteiro.`
    if (fieldValue < minimum || fieldValue > maximum) {
      return `${prefix}${field} deve estar entre ${minimum} e ${maximum}.`
    }
    return fieldValue
  }

  let error: string | null
  if ((error = checkString('id', MAX_BOOKMARK_ID_LENGTH))) return error
  if ((error = checkString('bookName', MAX_BOOKMARK_NAME_LENGTH))) return error
  if ((error = checkString('bookAbbrev', MAX_BOOKMARK_ABBREV_LENGTH))) return error
  if ((error = checkString('text', MAX_BOOKMARK_TEXT_LENGTH))) return error
  if (typeof value.note !== 'undefined') {
    if ((error = checkString('note', MAX_BOOKMARK_NOTE_LENGTH, true))) return error
  }

  const bookId = checkRange('bookId', 1, 66)
  if (typeof bookId === 'string') return bookId
  const chapter = checkRange('chapter', 1, MAX_BIBLE_CHAPTER)
  if (typeof chapter === 'string') return chapter
  const verse = checkRange('verse', 1, MAX_BIBLE_VERSE)
  if (typeof verse === 'string') return verse

  if (value.testament !== 'AT' && value.testament !== 'NT') {
    return `${prefix}testament deve ser "AT" ou "NT".`
  }
  if (
    typeof value.createdAt !== 'number' ||
    !Number.isFinite(value.createdAt) ||
    value.createdAt < 0
  ) {
    return `${prefix}createdAt deve ser número finito maior ou igual a zero.`
  }

  return {
    id: value.id as string,
    bookId,
    bookName: value.bookName as string,
    bookAbbrev: value.bookAbbrev as string,
    testament: value.testament,
    chapter,
    verse,
    text: value.text as string,
    note: typeof value.note === 'string' ? value.note : '',
    createdAt: value.createdAt
  }
}

export function createBibleTools(deps: BibleToolsDeps) {
  const now = deps.now ?? (() => Date.now())
  let context: DatasetContext | null = null

  // Serialize every read-modify-write operation on storage so concurrent
  // calls (add/remove/import bookmarks, reading progress, active language)
  // cannot interleave and lose updates.
  let writeQueue: Promise<void> = Promise.resolve()
  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(task)
    writeQueue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async function getContext(): Promise<DatasetContext> {
    const translation = await deps.getTranslation()
    if (context && context.id === translation.id) return context
    const books = await deps.getBooks()
    context = {
      id: translation.id,
      books,
      lookup: buildBookLookup(books),
      index: buildVerseIndex(books)
    }
    return context
  }

  async function loadBookmarks(): Promise<BibleBookmark[]> {
    const stored = await deps.storage.get(BOOKMARKS_KEY)
    if (!Array.isArray(stored)) return []
    const valid = stored
      .map(toStoredBookmark)
      .filter((bookmark): bookmark is BibleBookmark => bookmark !== null)
    return normalizeBookmarks(valid)
  }

  async function saveBookmarks(bookmarks: BibleBookmark[]): Promise<void> {
    await deps.storage.set(BOOKMARKS_KEY, bookmarks)
  }

  async function loadReading(): Promise<ReadingProgress | null> {
    const stored = await deps.storage.get(READING_KEY)
    return isReading(stored) ? stored : null
  }

  async function saveReading(reading: ReadingProgress): Promise<void> {
    await deps.storage.set(READING_KEY, reading)
  }

  function buildReading(ctx: DatasetContext, args: any): ReadingProgress {
    if (args && typeof args === 'object' && 'reading' in args) {
      throw new Error(
        'Campo "reading" não é aceito. Envie bookId, chapter e verse diretamente.'
      )
    }
    const bookId = args?.bookId
    if (!isStrictInteger(bookId) || bookId < 1 || bookId > 66) {
      throw new Error('bookId deve ser número inteiro entre 1 e 66.')
    }
    const book = ctx.books[bookId - 1]
    if (!book) throw new Error(`Livro ${bookId} não encontrado.`)
    const chapter = args?.chapter
    if (!isStrictInteger(chapter) || chapter < 1) {
      throw new Error('chapter deve ser número inteiro maior ou igual a 1.')
    }
    if (chapter > book.chapters.length) {
      throw new Error(`Capítulo ${chapter} inválido para ${book.name}.`)
    }
    let verse = 1
    if (typeof args?.verse !== 'undefined') {
      const totalVerses = book.chapters[chapter - 1]?.length ?? 0
      if (!isStrictInteger(args.verse) || args.verse < 1 || args.verse > totalVerses) {
        throw new Error(
          `Versículo inválido para ${book.name} ${chapter} (possui ${totalVerses} versículos).`
        )
      }
      verse = args.verse
    }
    return {
      bookId,
      bookName: book.name,
      bookAbbrev: book.abbrev,
      testament: book.testament,
      chapter,
      verse,
      updatedAt: now()
    }
  }

  async function pickRandomVerse(ctx: DatasetContext, testament: SearchTestament): Promise<BibleVerse | undefined> {
    const inTestament = (bookId: number) =>
      testament === 'ALL' || ctx.books[bookId - 1]?.testament === testament

    // 70% chance to select a curated verse for high devocional quality
    if (Math.random() < 0.7) {
      const curated = CURATED_PASSAGES.filter((passage) => inTestament(passage.bookId))
      if (curated.length > 0) {
        const item = curated[Math.floor(Math.random() * curated.length)]
        const verse = getVerseFromBooks(ctx.books, item.bookId, item.chapter, item.verse)
        if (verse) return verse
      }
    }

    const candidates = ctx.books.filter((book) => testament === 'ALL' || book.testament === testament)
    for (let attempts = 0; attempts < 10; attempts++) {
      const book = candidates[Math.floor(Math.random() * candidates.length)]
      if (!book || book.chapters.length === 0) continue
      const chapter = Math.floor(Math.random() * book.chapters.length) + 1
      const verses = book.chapters[chapter - 1]
      if (!verses || verses.length === 0) continue
      const verseNum = Math.floor(Math.random() * verses.length) + 1
      const text = verses[verseNum - 1]
      if (text && text.length >= 30 && text.length <= 260) {
        return getVerseFromBooks(ctx.books, book.id, chapter, verseNum)
      }
    }

    return getVerseFromBooks(ctx.books, 43, 3, 16)
  }

  async function execute(toolName: string, args: any = {}): Promise<Record<string, unknown>> {
    try {
      switch (toolName) {
        case 'search_bible': {
          const query = args?.query
          if (typeof query !== 'string' || !query.trim()) {
            return { ok: false, error: 'Consulta vazia.' }
          }
          const testament = parseTestamentArg(args?.testament)
          if (testament === null) {
            return { ok: false, error: 'testament deve ser "AT", "NT" ou "ALL".' }
          }
          let limit = 10
          if (typeof args?.limit !== 'undefined') {
            if (!isStrictInteger(args.limit) || args.limit < 1 || args.limit > 50) {
              return { ok: false, error: 'limit deve ser número inteiro entre 1 e 50.' }
            }
            limit = args.limit
          }
          const ctx = await getContext()
          const reference = parseVerseReference(query, ctx.lookup)
          const referenceHits = reference ? searchReference(ctx.books, reference, limit) : []
          const textHits = searchVerseIndex(ctx.index, query, { testament, limit })
          const merged = [...referenceHits, ...textHits]
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
          const results = merged.map((hit) => ({
            id: hit.verse.id,
            bookId: hit.verse.bookId,
            bookName: hit.verse.bookName,
            bookAbbrev: hit.verse.bookAbbrev,
            testament: hit.verse.testament,
            chapter: hit.verse.chapter,
            verse: hit.verse.verse,
            text: hit.verse.text,
            matchType: hit.matchType
          }))
          return {
            ok: true,
            total: results.length,
            results,
            translation: ctx.id
          }
        }

        case 'get_verse': {
          if (typeof args?.book !== 'string' || !args.book.trim()) {
            return { ok: false, error: 'book deve ser texto não vazio.' }
          }
          const chapter = args?.chapter
          const verseNum = args?.verse
          if (
            !isStrictInteger(chapter) ||
            chapter < 1 ||
            !isStrictInteger(verseNum) ||
            verseNum < 1
          ) {
            return {
              ok: false,
              error: 'Capítulo e versículo precisam ser números inteiros maiores ou iguais a 1.'
            }
          }
          const ctx = await getContext()
          const book = findBook(ctx.lookup, args.book, ctx.books)
          if (!book) return { ok: false, error: `Livro "${args.book}" não encontrado na Bíblia.` }
          const verse = getVerseFromBooks(ctx.books, book.id, chapter, verseNum)
          if (!verse) {
            return { ok: false, error: `Versículo ${book.name} ${chapter}:${verseNum} não encontrado.` }
          }
          return {
            ok: true,
            verse,
            reference: `${verse.bookName} ${verse.chapter}:${verse.verse}`,
            text: verse.text,
            translation: ctx.id
          }
        }

        case 'get_chapter': {
          if (typeof args?.book !== 'string' || !args.book.trim()) {
            return { ok: false, error: 'book deve ser texto não vazio.' }
          }
          const chapter = args?.chapter
          if (!isStrictInteger(chapter) || chapter < 1) {
            return {
              ok: false,
              error: 'Capítulo precisa ser número inteiro maior ou igual a 1.'
            }
          }
          const ctx = await getContext()
          const book = findBook(ctx.lookup, args.book, ctx.books)
          if (!book) return { ok: false, error: `Livro "${args.book}" não encontrado.` }
          if (chapter > book.chapters.length) {
            return {
              ok: false,
              error: `Capítulo ${chapter} inválido para ${book.name} (possui ${book.chapters.length} capítulos).`
            }
          }
          const verses = getChapterFromBooks(ctx.books, book.id, chapter).map((verse) => ({
            verse: verse.verse,
            text: verse.text
          }))
          return {
            ok: true,
            book: book.name,
            chapter,
            totalVerses: verses.length,
            verses,
            translation: ctx.id
          }
        }

        case 'get_random_verse': {
          const testament = parseTestamentArg(args?.testament)
          if (testament === null) {
            return { ok: false, error: 'testament deve ser "AT", "NT" ou "ALL".' }
          }
          const ctx = await getContext()
          const verse = await pickRandomVerse(ctx, testament)
          if (!verse) {
            return { ok: false, error: 'Não foi possível selecionar um versículo.' }
          }
          deps.emit('bible_daily_verse', {
            reference: `${verse.bookName} ${verse.chapter}:${verse.verse}`,
            text: verse.text,
            book: verse.bookName,
            chapter: verse.chapter,
            verse: verse.verse,
            translation: ctx.id
          })
          return {
            ok: true,
            verse,
            reference: `${verse.bookName} ${verse.chapter}:${verse.verse}`,
            translation: ctx.id
          }
        }

        case 'get_last_reading': {
          const reading = await loadReading()
          return { ok: true, reading, hasReading: reading !== null }
        }

        case 'list_bookmarks': {
          if (typeof args?.book !== 'undefined' && typeof args.book !== 'string') {
            return { ok: false, error: 'book deve ser texto quando informado.' }
          }
          const ctx = await getContext()
          const bookmarks = await loadBookmarks()
          const bookQuery = typeof args?.book === 'string' ? args.book : ''
          const filtered = bookQuery.trim()
            ? bookmarks.filter((b) => b.bookId === findBook(ctx.lookup, bookQuery, ctx.books)?.id)
            : bookmarks
          return {
            ok: true,
            total: filtered.length,
            bookmarks: filtered,
            translation: ctx.id
          }
        }

        case 'add_bookmark': {
          return await enqueueWrite(async () => {
            if (typeof args?.book !== 'string' || !args.book.trim()) {
              return { ok: false, error: 'book deve ser texto não vazio.' }
            }
            const chapter = args?.chapter
            const verseNum = args?.verse
            if (
              !isStrictInteger(chapter) ||
              chapter < 1 ||
              !isStrictInteger(verseNum) ||
              verseNum < 1
            ) {
              return {
                ok: false,
                error: 'Capítulo e versículo precisam ser números inteiros maiores ou iguais a 1.'
              }
            }
            if (
              typeof args?.note !== 'undefined' &&
              (typeof args.note !== 'string' || args.note.length > MAX_BOOKMARK_NOTE_LENGTH)
            ) {
              return {
                ok: false,
                error: `note deve ser texto com até ${MAX_BOOKMARK_NOTE_LENGTH} caracteres.`
              }
            }
            const ctx = await getContext()
            const book = findBook(ctx.lookup, args.book, ctx.books)
            if (!book) return { ok: false, error: `Livro "${args.book}" não encontrado.` }
            const verse = getVerseFromBooks(ctx.books, book.id, chapter, verseNum)
            if (!verse) return { ok: false, error: 'Versículo não encontrado.' }

            const key = bookmarkKey({ bookId: book.id, chapter, verse: verseNum })
            const bookmarks = await loadBookmarks()
            const created = !bookmarks.some((b) => bookmarkKey(b) === key)
            if (created && bookmarks.length >= MAX_BOOKMARKS) {
              return {
                ok: false,
                error: `Limite de ${MAX_BOOKMARKS} marcadores já atingido. Nada foi salvo.`
              }
            }
            const bookmark: BibleBookmark = {
              id: `${book.abbrev}-${chapter}-${verseNum}-${now()}`,
              bookId: book.id,
              bookName: book.name,
              bookAbbrev: book.abbrev,
              testament: book.testament,
              chapter,
              verse: verseNum,
              text: verse.text,
              note: typeof args?.note === 'string' ? args.note : '',
              createdAt: now()
            }
            const updated = normalizeBookmarks([
              ...bookmarks.filter((b) => bookmarkKey(b) !== key),
              bookmark
            ])
            await saveBookmarks(updated)

            if (created) {
              deps.emit('bible_bookmark_created', {
                reference: `${book.name} ${chapter}:${verseNum}`,
                text: verse.text,
                book: book.name,
                translation: ctx.id
              })
            }

            return { ok: true, bookmark, created }
          })
        }

        case 'remove_bookmark': {
          return await enqueueWrite(async () => {
            const id = args?.id
            if (typeof id !== 'string' || !id.trim()) {
              return { ok: false, error: 'Informe o id do marcador como texto não vazio.' }
            }
            const bookmarks = await loadBookmarks()
            const removed = bookmarks.find((b) => b.id === id || bookmarkRef(b) === id)
            if (!removed) {
              return { ok: true, removed: false, error: 'Marcador não encontrado.' }
            }
            await saveBookmarks(
              normalizeBookmarks(bookmarks.filter((b) => b.id !== removed.id))
            )
            deps.emit('bible_bookmark_removed', {
              bookmarkId: removed.id,
              reference: `${removed.bookName} ${removed.chapter}:${removed.verse}`
            })
            return { ok: true, removed: true }
          })
        }

        case 'set_last_reading': {
          return await enqueueWrite(async () => {
            const ctx = await getContext()
            const previous = await loadReading()
            const reading = buildReading(ctx, args)
            await saveReading(reading)
            const changed =
              !previous || previous.bookId !== reading.bookId || previous.chapter !== reading.chapter
            if (changed) {
              deps.emit('bible_reading_progress', {
                book: reading.bookName,
                chapter: reading.chapter,
                testament: reading.testament,
                translation: ctx.id
              })
            }
            return { ok: true, reading }
          })
        }

        // Internal UI sync command (not a public model tool): merges the
        // reader bookmarks into worker storage.
        case 'import_bookmarks': {
          return await enqueueWrite(async () => {
            if (!args || typeof args !== 'object' || Array.isArray(args)) {
              return { ok: false, error: 'Argumentos de importação inválidos.' }
            }
            if (!Array.isArray(args.bookmarks)) {
              return { ok: false, error: 'bookmarks é obrigatório e deve ser uma lista.' }
            }

            let removedIds: string[] = []
            if (typeof args.removedIds !== 'undefined') {
              if (!Array.isArray(args.removedIds)) {
                return { ok: false, error: 'removedIds deve ser uma lista de textos.' }
              }
              if (args.removedIds.length > 5000) {
                return { ok: false, error: 'removedIds excede 5000 itens.' }
              }
              for (let index = 0; index < args.removedIds.length; index++) {
                const removedId = args.removedIds[index]
                if (
                  typeof removedId !== 'string' ||
                  !removedId.trim() ||
                  removedId.length > MAX_BOOKMARK_ID_LENGTH
                ) {
                  return {
                    ok: false,
                    error: `removedIds inválido no índice ${index}: texto não vazio de até ${MAX_BOOKMARK_ID_LENGTH} caracteres.`
                  }
                }
              }
              removedIds = args.removedIds
            }

            const incoming: BibleBookmark[] = []
            for (let index = 0; index < args.bookmarks.length; index++) {
              const validated = validateImportedBookmark(args.bookmarks[index], index)
              if (typeof validated === 'string') {
                return { ok: false, error: validated }
              }
              incoming.push(validated)
            }

            let current = await loadBookmarks()
            let removed = 0
            if (removedIds.length > 0) {
              const removedSet = new Set(removedIds)
              const remaining = current.filter(
                (bookmark) =>
                  !removedSet.has(bookmark.id) && !removedSet.has(bookmarkRef(bookmark))
              )
              removed = current.length - remaining.length
              current = remaining
            }

            const byKey = new Map<string, BibleBookmark>()
            for (const bookmark of current) byKey.set(bookmarkKey(bookmark), bookmark)
            // Deduplicate the incoming list first so `imported` counts
            // distinct references deterministically, regardless of order.
            let imported = 0
            for (const bookmark of normalizeBookmarks(incoming)) {
              const key = bookmarkKey(bookmark)
              const existing = byKey.get(key)
              if (!existing || bookmark.createdAt >= existing.createdAt) {
                byKey.set(key, bookmark)
                imported += 1
              }
            }

            if (byKey.size > MAX_BOOKMARKS) {
              return {
                ok: false,
                error: `Total de marcadores (${byKey.size}) excede o limite de ${MAX_BOOKMARKS}. Nada foi salvo.`
              }
            }
            const merged = normalizeBookmarks([...byKey.values()])
            await saveBookmarks(merged)
            return {
              ok: true,
              imported,
              removed,
              total: merged.length,
              bookmarks: merged
            }
          })
        }

        // Internal UI sync command (not a public model tool): reports the
        // daily verse shown on screen.
        case 'report_daily_verse': {
          const reference = args?.reference
          const text = args?.text
          if (typeof reference !== 'string' || !reference.trim()) {
            return { ok: false, error: 'reference deve ser texto não vazio.' }
          }
          if (typeof text !== 'string' || !text.trim()) {
            return { ok: false, error: 'text deve ser texto não vazio.' }
          }
          if (
            typeof args?.book !== 'undefined' &&
            (typeof args.book !== 'string' || !args.book.trim())
          ) {
            return { ok: false, error: 'book deve ser texto não vazio quando informado.' }
          }
          if (
            typeof args?.chapter !== 'undefined' &&
            (!isStrictInteger(args.chapter) || args.chapter < 1)
          ) {
            return { ok: false, error: 'chapter deve ser número inteiro maior ou igual a 1.' }
          }
          if (
            typeof args?.verse !== 'undefined' &&
            (!isStrictInteger(args.verse) || args.verse < 1)
          ) {
            return { ok: false, error: 'verse deve ser número inteiro maior ou igual a 1.' }
          }
          const ctx = await getContext()
          const parsed = parseVerseReference(reference.trim(), ctx.lookup)
          const book =
            typeof args?.book === 'string' ? args.book.trim() : parsed?.book?.name
          const chapter =
            typeof args?.chapter !== 'undefined'
              ? args.chapter
              : parsed?.chapter && parsed.chapter >= 1
                ? parsed.chapter
                : undefined
          const verse =
            typeof args?.verse !== 'undefined'
              ? args.verse
              : parsed?.verse && parsed.verse >= 1
                ? parsed.verse
                : undefined
          const eventData: Record<string, unknown> = {
            reference: reference.trim(),
            text: text.trim(),
            translation: ctx.id
          }
          if (book) eventData.book = book
          if (typeof chapter !== 'undefined') eventData.chapter = chapter
          if (typeof verse !== 'undefined') eventData.verse = verse
          deps.emit('bible_daily_verse', eventData)
          return { ok: true }
        }

        // Internal UI sync command (not a public model tool): reports the
        // translation currently selected in the reader.
        case 'set_active_language': {
          return await enqueueWrite(async () => {
            const languageId = args?.languageId
            if (typeof languageId !== 'string' || !deps.isValidLanguage(languageId)) {
              return { ok: false, error: `Idioma "${String(languageId ?? '')}" não suportado.` }
            }
            await deps.storage.set(ACTIVE_LANGUAGE_KEY, languageId)
            return { ok: true, languageId }
          })
        }

        default:
          return { ok: false, error: `Ferramenta desconhecida: ${toolName}` }
      }
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) }
    }
  }

  return { execute }
}
