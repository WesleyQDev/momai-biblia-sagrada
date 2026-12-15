import { describe, expect, it } from 'vitest'
import {
  clampSearchLimit,
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  searchReference
} from '../src/services/bible-search-core'
import type { ParsedReference, RawBibleBook } from '../src/types/bible'

describe('clampSearchLimit', () => {
  it('usa o limite padrao para valores ausentes', () => {
    expect(clampSearchLimit(undefined)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(null)).toBe(DEFAULT_SEARCH_LIMIT)
  })

  it('nao converte string em numero', () => {
    expect(clampSearchLimit('10')).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit('25')).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit('25')).not.toBe(25)
    expect(clampSearchLimit('')).toBe(DEFAULT_SEARCH_LIMIT)
  })

  it('usa o limite padrao para booleanos e objetos', () => {
    expect(clampSearchLimit(true)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(false)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit({})).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit({ limit: 5 })).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit([])).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit([5])).toBe(DEFAULT_SEARCH_LIMIT)
  })

  it('usa o limite padrao para NaN e valores nao finitos', () => {
    expect(clampSearchLimit(NaN)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(Number.POSITIVE_INFINITY)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(Number.NEGATIVE_INFINITY)).toBe(DEFAULT_SEARCH_LIMIT)
  })

  it('usa o limite padrao para zero e numeros negativos', () => {
    expect(clampSearchLimit(0)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(-1)).toBe(DEFAULT_SEARCH_LIMIT)
    expect(clampSearchLimit(-0.5)).toBe(DEFAULT_SEARCH_LIMIT)
  })

  it('aceita numeros inteiros validos', () => {
    expect(clampSearchLimit(1)).toBe(1)
    expect(clampSearchLimit(10)).toBe(10)
    expect(clampSearchLimit(50)).toBe(50)
  })

  it('aplica floor a numeros decimais validos', () => {
    expect(clampSearchLimit(7.9)).toBe(7)
    expect(clampSearchLimit(25.2)).toBe(25)
  })

  it('limita o valor ao maximo de 50', () => {
    expect(MAX_SEARCH_LIMIT).toBe(50)
    expect(DEFAULT_SEARCH_LIMIT).toBe(10)
    expect(clampSearchLimit(51)).toBe(MAX_SEARCH_LIMIT)
    expect(clampSearchLimit(1000)).toBe(MAX_SEARCH_LIMIT)
  })
})

describe('searchReference com limite', () => {
  const verses = Array.from({ length: 12 }, (_, index) => `versiculo ${index + 1}`)
  const book: RawBibleBook = {
    id: 1,
    name: 'Livro Teste',
    abbrev: 'Lt',
    testament: 'NT',
    totalChapters: 1,
    chapters: [verses]
  }
  const bookInfo = {
    id: book.id,
    name: book.name,
    abbrev: book.abbrev,
    testament: book.testament,
    totalChapters: book.totalChapters
  }
  const chapterReference: ParsedReference = {
    bookQuery: 'Livro Teste',
    book: bookInfo,
    chapter: 1
  }

  it('mantem o limite valido do chamador', () => {
    expect(searchReference([book], chapterReference, 3)).toHaveLength(3)
  })

  it('usa o limite padrao quando o limite nao e um numero finito valido', () => {
    expect(searchReference([book], chapterReference, NaN)).toHaveLength(10)
    expect(searchReference([book], chapterReference, Number.POSITIVE_INFINITY)).toHaveLength(10)
  })

  it('mantem o teto proprio do ramo somente livro', () => {
    const bookOnlyReference: ParsedReference = { bookQuery: 'Livro Teste', book: bookInfo }
    expect(searchReference([book], bookOnlyReference, 50)).toHaveLength(5)
  })
})
