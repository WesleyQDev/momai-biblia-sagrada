import { getCurrentLocale, getTranslation } from '../../services/i18n'
import { bibleData } from '../../services/bible-data'
import { bibleStorage } from '../../services/storage'

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

/** Localized string for the widget metadata (context menu / customizer). */
export function wt(key: string): string {
  return getTranslation(getCurrentLocale(), key)
}

export function wtCount(key: string, count: number): string {
  return getTranslation(getCurrentLocale(), key, { count })
}

export function openChapterInMomAI(bookId: number, chapter: number): void {
  const book = bibleData.getBookById(bookId)
  if (book) {
    bibleStorage.setLastReading({
      bookId,
      bookName: book.name,
      bookAbbrev: book.abbrev,
      testament: book.testament,
      chapter,
      verse: 1,
      updatedAt: Date.now()
    })
  }

  try {
    sessionStorage.setItem(
      'momai_biblia_pending_nav',
      JSON.stringify({ bookId, chapter, tab: 'reading' })
    )
  } catch {
    // sessionStorage unavailable: the DOM events below still trigger navigation.
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('momai_biblia_navigate', {
        detail: { bookId, chapter, tab: 'reading' }
      })
    )
    window.dispatchEvent(
      new CustomEvent('momai_navigate', {
        detail: { path: '/extensions/momai-biblia-sagrada', state: { bookId, chapter, tab: 'reading' } }
      })
    )
    window.dispatchEvent(
      new CustomEvent('momai_window_action', {
        detail: { action: 'restore' }
      })
    )
  }
}

export interface TrackerBookCounts {
  all: number
  at: number
  nt: number
  totalChapters: number
}

/**
 * Derives book/chapter totals from the active Bible dataset instead of
 * hardcoding the canon counts (66/39/27 books, 1189 chapters).
 */
export function getTrackerBookCounts(
  books: readonly { testament: string; totalChapters: number }[]
): TrackerBookCounts {
  let at = 0
  let nt = 0
  let totalChapters = 0
  for (const book of books) {
    if (book.testament === 'AT') at += 1
    else if (book.testament === 'NT') nt += 1
    totalChapters += book.totalChapters
  }
  return { all: books.length, at, nt, totalChapters }
}

export function getOverallPercent(read: number, totalChapters: number): number {
  if (!totalChapters || totalChapters <= 0) return 0
  return Math.min(100, Math.round((read / totalChapters) * 1000) / 10)
}
