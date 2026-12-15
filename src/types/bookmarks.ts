import type { Testament } from './bible'

export interface BibleBookmark {
  id: string
  bookId: number
  bookName: string
  bookAbbrev: string
  testament: Testament
  chapter: number
  verse: number
  text: string
  note?: string
  createdAt: number
}

/** Maximum number of distinct bookmark references kept in storage. */
export const MAX_BOOKMARKS = 2000

/** Maximum length of the optional user note on a bookmark. */
export const MAX_BOOKMARK_NOTE_LENGTH = 500

/** Maximum length of the bookmarked verse text. */
export const MAX_BOOKMARK_TEXT_LENGTH = 5000

/** Maximum length of a bookmark id. */
export const MAX_BOOKMARK_ID_LENGTH = 160

/** Maximum length of a book name stored on a bookmark. */
export const MAX_BOOKMARK_NAME_LENGTH = 120

/** Maximum length of a book abbreviation stored on a bookmark. */
export const MAX_BOOKMARK_ABBREV_LENGTH = 32

/** Upper bound accepted for a chapter number (Psalms has 150). */
export const MAX_BIBLE_CHAPTER = 200

/** Upper bound accepted for a verse number (Psalm 119 has 176). */
export const MAX_BIBLE_VERSE = 200

/**
 * JSON Schema for a single bookmark item.
 *
 * This is the shared contract for worker storage and for the
 * `import_bookmarks` sync command: every required field must be present,
 * unknown fields are rejected (`additionalProperties: false`), numbers are
 * bounded to the canonical Bible ranges (bookId 1..66, chapter/verse
 * 1..200), `testament` is only `AT` or `NT`, and strings are bounded by
 * the MAX_* constants above. `note` is the only optional property.
 */
export const BOOKMARK_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'bookId',
    'bookName',
    'bookAbbrev',
    'testament',
    'chapter',
    'verse',
    'text',
    'createdAt'
  ],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: MAX_BOOKMARK_ID_LENGTH },
    bookId: { type: 'integer', minimum: 1, maximum: 66 },
    bookName: { type: 'string', minLength: 1, maxLength: MAX_BOOKMARK_NAME_LENGTH },
    bookAbbrev: { type: 'string', minLength: 1, maxLength: MAX_BOOKMARK_ABBREV_LENGTH },
    testament: { type: 'string', enum: ['AT', 'NT'] },
    chapter: { type: 'integer', minimum: 1, maximum: MAX_BIBLE_CHAPTER },
    verse: { type: 'integer', minimum: 1, maximum: MAX_BIBLE_VERSE },
    text: { type: 'string', minLength: 1, maxLength: MAX_BOOKMARK_TEXT_LENGTH },
    note: { type: 'string', minLength: 0, maxLength: MAX_BOOKMARK_NOTE_LENGTH },
    createdAt: { type: 'number', minimum: 0 }
  }
} as const

/** Canonical identity of a bookmarked verse, by numeric book id. */
export function bookmarkKey(
  bookmark: Pick<BibleBookmark, 'bookId' | 'chapter' | 'verse'>
): string {
  return `${bookmark.bookId}-${bookmark.chapter}-${bookmark.verse}`
}

/** Human-readable reference of a bookmarked verse, by abbreviation. */
export function bookmarkRef(
  bookmark: Pick<BibleBookmark, 'bookAbbrev' | 'chapter' | 'verse'>
): string {
  return `${bookmark.bookAbbrev}-${bookmark.chapter}-${bookmark.verse}`
}

/**
 * Deduplicates bookmarks by verse reference and sorts them for storage.
 *
 * For duplicates of the same reference the entry with the greatest
 * `createdAt` wins; on a tie the later entry in the input wins. The result
 * is sorted by `createdAt` descending, with ties broken by ascending `id`
 * so the ordering is deterministic. The list is never truncated here:
 * callers must reject results above MAX_BOOKMARKS instead of slicing.
 */
export function normalizeBookmarks(bookmarks: BibleBookmark[]): BibleBookmark[] {
  const byKey = new Map<string, BibleBookmark>()
  for (const bookmark of bookmarks) {
    const key = bookmarkKey(bookmark)
    const existing = byKey.get(key)
    if (!existing || bookmark.createdAt >= existing.createdAt) {
      byKey.set(key, bookmark)
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt
    if (a.id < b.id) return -1
    if (a.id > b.id) return 1
    return 0
  })
}
