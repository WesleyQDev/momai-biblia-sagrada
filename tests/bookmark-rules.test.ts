import { describe, it, expect } from 'vitest'
import {
  BOOKMARK_ITEM_SCHEMA,
  MAX_BOOKMARKS,
  MAX_BOOKMARK_ABBREV_LENGTH,
  MAX_BOOKMARK_ID_LENGTH,
  MAX_BOOKMARK_NAME_LENGTH,
  MAX_BOOKMARK_NOTE_LENGTH,
  MAX_BOOKMARK_TEXT_LENGTH,
  bookmarkKey,
  bookmarkRef,
  normalizeBookmarks,
  type BibleBookmark
} from '../src/types/bookmarks'

function bookmark(overrides: Partial<BibleBookmark> = {}): BibleBookmark {
  return {
    id: 'jo-3-16-1',
    bookId: 43,
    bookName: 'João',
    bookAbbrev: 'jo',
    testament: 'NT',
    chapter: 3,
    verse: 16,
    text: 'Porque Deus amou o mundo...',
    note: '',
    createdAt: 1,
    ...overrides
  }
}

describe('Regras puras de marcadores', () => {
  it('expõe os limites do contrato', () => {
    expect(MAX_BOOKMARKS).toBe(2000)
    expect(MAX_BOOKMARK_NOTE_LENGTH).toBe(500)
    expect(MAX_BOOKMARK_TEXT_LENGTH).toBe(5000)
    expect(MAX_BOOKMARK_ID_LENGTH).toBe(160)
    expect(MAX_BOOKMARK_NAME_LENGTH).toBe(120)
    expect(MAX_BOOKMARK_ABBREV_LENGTH).toBe(32)
  })

  it('descreve o schema completo do item', () => {
    expect(BOOKMARK_ITEM_SCHEMA.type).toBe('object')
    expect(BOOKMARK_ITEM_SCHEMA.additionalProperties).toBe(false)
    expect(BOOKMARK_ITEM_SCHEMA.required).toEqual([
      'id',
      'bookId',
      'bookName',
      'bookAbbrev',
      'testament',
      'chapter',
      'verse',
      'text',
      'createdAt'
    ])
    expect(BOOKMARK_ITEM_SCHEMA.properties.bookId).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 66
    })
    expect(BOOKMARK_ITEM_SCHEMA.properties.chapter).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 200
    })
    expect(BOOKMARK_ITEM_SCHEMA.properties.verse).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 200
    })
    expect(BOOKMARK_ITEM_SCHEMA.properties.testament.enum).toEqual(['AT', 'NT'])
    expect(BOOKMARK_ITEM_SCHEMA.properties.id).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: MAX_BOOKMARK_ID_LENGTH
    })
    expect(BOOKMARK_ITEM_SCHEMA.properties.note).toMatchObject({
      type: 'string',
      maxLength: MAX_BOOKMARK_NOTE_LENGTH
    })
    expect(BOOKMARK_ITEM_SCHEMA.properties.text).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: MAX_BOOKMARK_TEXT_LENGTH
    })
  })

  it('monta chave numérica e referência abreviada', () => {
    expect(bookmarkKey(bookmark())).toBe('43-3-16')
    expect(bookmarkRef(bookmark())).toBe('jo-3-16')
  })

  it('deduplica mantendo o mais recente e a entrada posterior no empate', () => {
    const older = bookmark({ id: 'older', createdAt: 10, text: 'antigo' })
    const newer = bookmark({ id: 'newer', createdAt: 20, text: 'novo' })
    expect(normalizeBookmarks([newer, older]).map((b) => b.id)).toEqual(['newer'])
    expect(normalizeBookmarks([older, newer]).map((b) => b.id)).toEqual(['newer'])

    const firstTie = bookmark({ id: 'tie-1', createdAt: 10, text: 'primeiro' })
    const secondTie = bookmark({ id: 'tie-2', createdAt: 10, text: 'segundo' })
    expect(normalizeBookmarks([firstTie, secondTie]).map((b) => b.id)).toEqual(['tie-2'])
  })

  it('ordena por createdAt desc com desempate determinístico por id', () => {
    const result = normalizeBookmarks([
      bookmark({ id: 'z-id', verse: 17, createdAt: 100 }),
      bookmark({ id: 'b-id', verse: 16, createdAt: 100 }),
      bookmark({ id: 'c-id', verse: 18, createdAt: 200 }),
      bookmark({ id: 'a-id', verse: 19, createdAt: 50 })
    ])
    expect(result.map((b) => b.id)).toEqual(['c-id', 'b-id', 'z-id', 'a-id'])
  })

  it('não trunca listas acima do limite', () => {
    const many = Array.from({ length: MAX_BOOKMARKS + 1 }, (_, index) =>
      bookmark({
        id: `bulk-${index}`,
        bookId: (index % 66) + 1,
        chapter: Math.floor(index / 66) + 1,
        verse: 1,
        createdAt: index
      })
    )
    expect(normalizeBookmarks(many)).toHaveLength(MAX_BOOKMARKS + 1)
  })
})
