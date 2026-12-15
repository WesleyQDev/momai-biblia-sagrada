import { executeBibleTool } from './worker-bridge'
import type { BibleVerse } from '../types/bible'

let lastReportedKey: string | null = null

function isValidVerse(verse: BibleVerse): boolean {
  if (!verse || typeof verse !== 'object') return false
  if (typeof verse.bookName !== 'string' || verse.bookName.trim().length === 0) return false
  if (typeof verse.text !== 'string' || verse.text.trim().length === 0) return false
  if (!Number.isInteger(verse.chapter) || verse.chapter <= 0) return false
  if (!Number.isInteger(verse.verse) || verse.verse <= 0) return false
  return true
}

function verseKey(verse: BibleVerse): string {
  const bookId = typeof verse.bookId === 'number' ? String(verse.bookId) : ''
  return `${bookId}|${verse.bookName}|${verse.chapter}|${verse.verse}|${verse.text}`
}

/**
 * Reports to the background worker that the devotional verse was shown in the
 * reader, so the "bible_daily_verse" automation event fires from the UI (and
 * not only when the AI calls get_random_verse).
 */
export function reportDailyVerseShown(verse: BibleVerse): void {
  if (!isValidVerse(verse)) return

  const key = verseKey(verse)
  if (key === lastReportedKey) return
  lastReportedKey = key

  void executeBibleTool('report_daily_verse', {
    reference: `${verse.bookName} ${verse.chapter}:${verse.verse}`,
    text: verse.text,
    book: verse.bookName,
    chapter: verse.chapter,
    verse: verse.verse
  })
}
