import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createBibleTools, type BibleToolStorage } from '../lib/bible-tools'
import type { RawBibleBook } from '../src/types/bible'

const almeida = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../assets/bible/almeida.json'), 'utf8')
) as RawBibleBook[]

function memoryStorage(): BibleToolStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    async get(key) {
      return data.has(key) ? data.get(key) : null
    },
    async set(key, value) {
      data.set(key, value)
    }
  }
}

/** Minimal 66-book dataset so translation switching can be exercised. */
function fakeDataset(john316: string): RawBibleBook[] {
  return Array.from({ length: 66 }, (_, index) => ({
    id: index + 1,
    name: `Book ${index + 1}`,
    abbrev: `b${index + 1}`,
    testament: index + 1 <= 39 ? 'AT' : 'NT',
    totalChapters: 1,
    chapters: [[index + 1 === 43 ? john316 : `text ${index + 1}`]]
  }))
}

function makeTools(options: { books?: RawBibleBook[]; translationId?: string } = {}) {
  const storage = memoryStorage()
  const events: Array<{ type: string; data: Record<string, unknown> }> = []
  let translationId = options.translationId ?? 'pt-BR'
  let books = options.books ?? almeida
  const tools = createBibleTools({
    getBooks: async () => books,
    getTranslation: async () => ({
      id: translationId,
      name: translationId,
      short: translationId
    }),
    storage,
    emit: (type, data) => events.push({ type, data }),
    isValidLanguage: (id) => id === 'pt-BR' || id === 'en-US'
  })
  return {
    tools,
    storage,
    events,
    useTranslation: (id: string, dataset: RawBibleBook[]) => {
      translationId = id
      books = dataset
    }
  }
}

function bookmarkFixture(overrides: Record<string, unknown> = {}) {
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

describe('Ferramentas do worker da Bíblia', () => {
  let ctx: ReturnType<typeof makeTools>

  beforeEach(() => {
    ctx = makeTools()
  })

  it('busca por referência exata e não devolve eco da consulta', async () => {
    const result = await ctx.tools.execute('search_bible', { query: 'João 3:16' })
    expect(result.ok).toBe(true)
    expect(result.total).toBe(1)
    const results = result.results as Array<Record<string, unknown>>
    expect(results[0].bookName).toBe('João')
    expect(results[0].chapter).toBe(3)
    expect(results[0].verse).toBe(16)
    expect(String(results[0].text)).toContain('Deus amou o mundo')
    expect(result).not.toHaveProperty('query')
    expect(result).not.toHaveProperty('directResponse')
    expect(result).not.toHaveProperty('instruction')
  })

  it('respeita limit válido e rejeita valores fora do contrato sem truncar', async () => {
    const ok = await ctx.tools.execute('search_bible', { query: 'amor', limit: 50 })
    expect(ok.ok).toBe(true)
    expect((ok.results as unknown[]).length).toBeLessThanOrEqual(50)

    for (const limit of [5000, 51, 0, -1, 1.5, '10', null]) {
      const result = await ctx.tools.execute('search_bible', { query: 'amor', limit })
      expect(result.ok, `limit=${String(limit)}`).toBe(false)
    }
  })

  it('rejeita testament inválido em search_bible e get_random_verse sem fallback', async () => {
    for (const testament of ['XX', 'at', 123, null]) {
      const search = await ctx.tools.execute('search_bible', { query: 'amor', testament })
      expect(search.ok, `testament=${String(testament)}`).toBe(false)

      const eventsBefore = ctx.events.length
      const random = await ctx.tools.execute('get_random_verse', { testament })
      expect(random.ok, `testament=${String(testament)}`).toBe(false)
      expect(ctx.events.length).toBe(eventsBefore)
    }

    const all = await ctx.tools.execute('search_bible', { query: 'amor', testament: 'ALL' })
    expect(all.ok).toBe(true)
  })

  it('obtém versículo e capítulo, rejeitando entradas inválidas', async () => {
    const verse = await ctx.tools.execute('get_verse', { book: 'jo', chapter: 3, verse: 16 })
    expect(verse.ok).toBe(true)
    expect(verse.reference).toBe('João 3:16')

    const chapter = await ctx.tools.execute('get_chapter', { book: 'Salmos', chapter: 23 })
    expect(chapter.ok).toBe(true)
    expect(chapter.totalVerses).toBe(6)

    const badBook = await ctx.tools.execute('get_verse', { book: 'Não Existe', chapter: 1, verse: 1 })
    expect(badBook.ok).toBe(false)

    const badChapter = await ctx.tools.execute('get_chapter', { book: 'Salmos', chapter: 999 })
    expect(badChapter.ok).toBe(false)

    const badType = await ctx.tools.execute('get_verse', { book: 'João', chapter: 'x', verse: 1 })
    expect(badType.ok).toBe(false)

    const numericString = await ctx.tools.execute('get_verse', {
      book: 'João',
      chapter: '3',
      verse: '16'
    })
    expect(numericString.ok).toBe(false)

    const floatChapter = await ctx.tools.execute('get_chapter', { book: 'Salmos', chapter: 23.5 })
    expect(floatChapter.ok).toBe(false)

    const nonStringBook = await ctx.tools.execute('get_verse', { book: 43, chapter: 3, verse: 16 })
    expect(nonStringBook.ok).toBe(false)
  })

  it('sorteia versículo e emite o evento do versículo do dia', async () => {
    const result = await ctx.tools.execute('get_random_verse', { testament: 'NT' })
    expect(result.ok).toBe(true)
    expect(ctx.events.some((event) => event.type === 'bible_daily_verse')).toBe(true)
    const daily = ctx.events.find((event) => event.type === 'bible_daily_verse')!
    expect(daily.data.reference).toContain(':')
    expect(typeof daily.data.text).toBe('string')
  })

  it('adiciona, lista e remove marcadores com feedback real', async () => {
    const added = await ctx.tools.execute('add_bookmark', { book: 'João', chapter: 3, verse: 16, note: 'fé' })
    expect(added.ok).toBe(true)
    expect(added.created).toBe(true)
    expect(ctx.events.some((event) => event.type === 'bible_bookmark_created')).toBe(true)

    const duplicate = await ctx.tools.execute('add_bookmark', { book: 'João', chapter: 3, verse: 16 })
    expect(duplicate.ok).toBe(true)
    expect(duplicate.created).toBe(false)

    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(1)

    const bookmark = (listed.bookmarks as Array<{ id: string }>)[0]
    const removed = await ctx.tools.execute('remove_bookmark', { id: bookmark.id })
    expect(removed.ok).toBe(true)
    expect(removed.removed).toBe(true)
    const removalEvent = ctx.events.find((event) => event.type === 'bible_bookmark_removed')!
    expect(removalEvent.data.reference).toBe('João 3:16')

    const again = await ctx.tools.execute('remove_bookmark', { id: bookmark.id })
    expect(again.ok).toBe(true)
    expect(again.removed).toBe(false)
    expect(ctx.events.filter((event) => event.type === 'bible_bookmark_removed').length).toBe(1)
  })

  it('remove marcador pela referência abreviada', async () => {
    await ctx.tools.execute('add_bookmark', { book: 'João', chapter: 3, verse: 16 })
    const removed = await ctx.tools.execute('remove_bookmark', { id: 'jo-3-16' })
    expect(removed.ok).toBe(true)
    expect(removed.removed).toBe(true)
    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(0)
  })

  it('rejeita note longa ou não textual e salva note válida sem truncar', async () => {
    const tooLong = await ctx.tools.execute('add_bookmark', {
      book: 'João',
      chapter: 3,
      verse: 16,
      note: 'x'.repeat(501)
    })
    expect(tooLong.ok).toBe(false)

    const wrongType = await ctx.tools.execute('add_bookmark', {
      book: 'João',
      chapter: 3,
      verse: 16,
      note: 123
    })
    expect(wrongType.ok).toBe(false)

    const listedAfterRejections = await ctx.tools.execute('list_bookmarks', {})
    expect(listedAfterRejections.total).toBe(0)

    const maxNote = 'x'.repeat(500)
    const accepted = await ctx.tools.execute('add_bookmark', {
      book: 'João',
      chapter: 3,
      verse: 16,
      note: maxNote
    })
    expect(accepted.ok).toBe(true)
    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect((listed.bookmarks as Array<{ note: string }>)[0].note).toBe(maxNote)
  })

  it('serializa adições concorrentes sem perder atualizações', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        ctx.tools.execute('add_bookmark', { book: 'João', chapter: 3, verse: index + 1 })
      )
    )
    expect(results.every((result) => result.ok === true)).toBe(true)
    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(20)
  })

  it('registra o ponto de leitura e só emite progresso quando capítulo/livro muda', async () => {
    const first = await ctx.tools.execute('set_last_reading', { bookId: 43, chapter: 3, verse: 16 })
    expect(first.ok).toBe(true)
    expect(ctx.events.filter((event) => event.type === 'bible_reading_progress').length).toBe(1)

    const same = await ctx.tools.execute('set_last_reading', { bookId: 43, chapter: 3, verse: 5 })
    expect(same.ok).toBe(true)
    expect(ctx.events.filter((event) => event.type === 'bible_reading_progress').length).toBe(1)

    const next = await ctx.tools.execute('set_last_reading', { bookId: 43, chapter: 4, verse: 1 })
    expect(next.ok).toBe(true)
    expect(ctx.events.filter((event) => event.type === 'bible_reading_progress').length).toBe(2)

    const invalid = await ctx.tools.execute('set_last_reading', { bookId: 99, chapter: 1 })
    expect(invalid.ok).toBe(false)
  })

  it('rejeita set_last_reading com tipos errados, aninhado ou versículo fora do capítulo', async () => {
    const accepted = await ctx.tools.execute('set_last_reading', {
      bookId: 43,
      chapter: 3,
      verse: 16
    })
    expect(accepted.ok).toBe(true)
    const eventsAfterAccept = ctx.events.filter(
      (event) => event.type === 'bible_reading_progress'
    ).length

    const rejectedArgs: Array<Record<string, unknown>> = [
      { reading: { bookId: 43, chapter: 3, verse: 16 } },
      { bookId: '43', chapter: 3, verse: 16 },
      { bookId: 43, chapter: '3', verse: 16 },
      { bookId: 43, chapter: 3, verse: '16' },
      { bookId: 43, chapter: 3, verse: 999 },
      { bookId: 43, chapter: 3, verse: 37 },
      { bookId: 43, chapter: 3, verse: 0 },
      { bookId: 43, chapter: 3, verse: -1 },
      { bookId: 43, chapter: 3, verse: 1.5 },
      { bookId: 0, chapter: 1 },
      { bookId: 67, chapter: 1 },
      { bookId: 43, chapter: 0 },
      { bookId: 43, chapter: 22 }
    ]
    for (const args of rejectedArgs) {
      const result = await ctx.tools.execute('set_last_reading', args)
      expect(result.ok, JSON.stringify(args)).toBe(false)
    }

    expect(
      ctx.events.filter((event) => event.type === 'bible_reading_progress').length
    ).toBe(eventsAfterAccept)

    const reading = (await ctx.tools.execute('get_last_reading', {})).reading as {
      bookId: number
      chapter: number
      verse: number
    }
    expect(reading).toMatchObject({ bookId: 43, chapter: 3, verse: 16 })

    const withoutVerse = await ctx.tools.execute('set_last_reading', { bookId: 43, chapter: 3 })
    expect(withoutVerse.ok).toBe(true)
    expect((withoutVerse.reading as { verse: number }).verse).toBe(1)
  })

  it('retorna último ponto vazio quando não há leitura registrada', async () => {
    const result = await ctx.tools.execute('get_last_reading', {})
    expect(result.ok).toBe(true)
    expect(result.reading).toBeNull()
    expect(result.hasReading).toBe(false)
  })

  it('importa marcadores mesclando pelo mesmo versículo e mantendo o mais recente', async () => {
    const base = {
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 3,
      verse: 16,
      text: 'Porque Deus amou o mundo...',
      note: ''
    }
    const result = await ctx.tools.execute('import_bookmarks', {
      bookmarks: [
        { ...base, id: 'a', createdAt: 1 },
        { ...base, id: 'b', createdAt: 2 }
      ]
    })
    expect(result.ok).toBe(true)
    expect(result.total).toBe(1)
    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect((listed.bookmarks as Array<{ id: string }>)[0].id).toBe('b')
  })

  it('aplica removedIds por id e por referência antes da mesclagem', async () => {
    const first = bookmarkFixture({ id: 'first-id', verse: 16, createdAt: 10 })
    const second = bookmarkFixture({
      id: 'second-id',
      verse: 17,
      text: 'Outro texto',
      createdAt: 20
    })
    const seeded = await ctx.tools.execute('import_bookmarks', {
      bookmarks: [first, second]
    })
    expect(seeded.ok).toBe(true)
    expect(seeded.total).toBe(2)

    const result = await ctx.tools.execute('import_bookmarks', {
      bookmarks: [],
      removedIds: ['first-id', 'jo-3-17']
    })
    expect(result.ok).toBe(true)
    expect(result.removed).toBe(2)
    expect(result.total).toBe(0)
    expect(result.bookmarks).toEqual([])

    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(0)
  })

  it('rejeita removedIds inválido sem alterar o storage', async () => {
    await ctx.tools.execute('import_bookmarks', { bookmarks: [bookmarkFixture()] })
    const snapshot = JSON.stringify(ctx.storage.data.get('bookmarks'))

    for (const removedIds of [[''], [123], 'first-id', ['x'.repeat(161)], null]) {
      const result = await ctx.tools.execute('import_bookmarks', {
        bookmarks: [],
        removedIds
      })
      expect(result.ok, JSON.stringify(removedIds)).toBe(false)
      expect(JSON.stringify(ctx.storage.data.get('bookmarks'))).toBe(snapshot)
    }
  })

  it('deduplica e ordena marcadores de forma determinística na importação', async () => {
    const result = await ctx.tools.execute('import_bookmarks', {
      bookmarks: [
        bookmarkFixture({ id: 'b-id', verse: 16, createdAt: 100, text: 'A recente' }),
        bookmarkFixture({ id: 'a-id', verse: 16, createdAt: 50, text: 'A antiga' }),
        bookmarkFixture({ id: 'z-id', verse: 17, createdAt: 100, text: 'B' }),
        bookmarkFixture({ id: 'c-id', verse: 18, createdAt: 200, text: 'C' }),
        bookmarkFixture({ id: 'd1', verse: 19, createdAt: 10, text: 'D primeira' }),
        bookmarkFixture({ id: 'd2', verse: 19, createdAt: 10, text: 'D depois' })
      ]
    })
    expect(result.ok).toBe(true)
    expect(result.total).toBe(4)
    const expectedIds = ['c-id', 'b-id', 'z-id', 'd2']
    expect((result.bookmarks as Array<{ id: string }>).map((b) => b.id)).toEqual(expectedIds)

    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect((listed.bookmarks as Array<{ id: string }>).map((b) => b.id)).toEqual(expectedIds)
    expect(
      (listed.bookmarks as Array<{ text: string }>).find((b) => b.text.startsWith('D'))?.text
    ).toBe('D depois')
  })

  it('normaliza note ausente para texto vazio na importação', async () => {
    const { note: _note, ...withoutNote } = bookmarkFixture()
    const result = await ctx.tools.execute('import_bookmarks', {
      bookmarks: [withoutNote]
    })
    expect(result.ok).toBe(true)
    expect((result.bookmarks as Array<{ note?: string }>)[0].note).toBe('')
  })

  it('rejeita a importação inteira quando qualquer item é inválido', async () => {
    await ctx.tools.execute('import_bookmarks', {
      bookmarks: [bookmarkFixture({ id: 'seed', createdAt: 5 })]
    })
    const snapshot = JSON.stringify(ctx.storage.data.get('bookmarks'))

    const invalidItems: Array<Record<string, unknown>> = [
      bookmarkFixture({ bookId: 0 }),
      bookmarkFixture({ bookId: 67 }),
      bookmarkFixture({ bookId: '43' }),
      bookmarkFixture({ chapter: 0 }),
      bookmarkFixture({ chapter: 201 }),
      bookmarkFixture({ verse: 0 }),
      bookmarkFixture({ verse: 201 }),
      bookmarkFixture({ testament: 'XX' }),
      bookmarkFixture({ note: 'x'.repeat(501) }),
      bookmarkFixture({ extra: 'campo' }),
      bookmarkFixture({ createdAt: -1 }),
      bookmarkFixture({ createdAt: 'agora' }),
      bookmarkFixture({ createdAt: Number.NaN }),
      bookmarkFixture({ id: '' }),
      bookmarkFixture({ text: '' }),
      bookmarkFixture({ bookName: 'x'.repeat(121) })
    ]
    const { text: _text, ...missingText } = bookmarkFixture()
    invalidItems.push(missingText)

    for (const invalid of invalidItems) {
      const result = await ctx.tools.execute('import_bookmarks', {
        bookmarks: [bookmarkFixture({ id: 'nova', verse: 20, createdAt: 999 }), invalid]
      })
      expect(result.ok, JSON.stringify(invalid)).toBe(false)
      expect(JSON.stringify(ctx.storage.data.get('bookmarks'))).toBe(snapshot)
    }

    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(1)
    expect((listed.bookmarks as Array<{ id: string }>)[0].id).toBe('seed')
  })

  it('rejeita importação acima de 2000 marcadores sem truncar nem salvar', async () => {
    const makeMany = (count: number) =>
      Array.from({ length: count }, (_, index) => {
        const bookId = (index % 66) + 1
        return bookmarkFixture({
          id: `bulk-${index}`,
          bookId,
          bookName: `Book ${bookId}`,
          bookAbbrev: `b${bookId}`,
          testament: bookId <= 39 ? 'AT' : 'NT',
          chapter: Math.floor(index / 66) + 1,
          verse: 1,
          text: 'Texto',
          createdAt: index + 1
        })
      })

    const tooMany = await ctx.tools.execute('import_bookmarks', {
      bookmarks: makeMany(2001)
    })
    expect(tooMany.ok).toBe(false)
    expect(ctx.storage.data.has('bookmarks')).toBe(false)

    const exactlyMax = await ctx.tools.execute('import_bookmarks', {
      bookmarks: makeMany(2000)
    })
    expect(exactlyMax.ok).toBe(true)
    expect(exactlyMax.total).toBe(2000)

    const addNew = await ctx.tools.execute('add_bookmark', {
      book: 'Gênesis',
      chapter: 1,
      verse: 2
    })
    expect(addNew.ok).toBe(false)

    const listed = await ctx.tools.execute('list_bookmarks', {})
    expect(listed.total).toBe(2000)

    const updateExisting = await ctx.tools.execute('add_bookmark', {
      book: 'Gênesis',
      chapter: 1,
      verse: 1,
      note: 'atualização permitida'
    })
    expect(updateExisting.ok).toBe(true)
    expect(updateExisting.created).toBe(false)

    const listedAgain = await ctx.tools.execute('list_bookmarks', {})
    expect(listedAgain.total).toBe(2000)
  })

  it('registra o versículo do dia apresentado na interface', async () => {
    const result = await ctx.tools.execute('report_daily_verse', {
      reference: 'João 3:16',
      text: 'Porque Deus amou o mundo...',
      book: 'João',
      chapter: 3,
      verse: 16
    })
    expect(result.ok).toBe(true)
    expect(ctx.events.at(-1)?.type).toBe('bible_daily_verse')

    const missing = await ctx.tools.execute('report_daily_verse', { reference: '', text: '' })
    expect(missing.ok).toBe(false)
  })

  it('report_daily_verse inclui translation e deriva campos da referência', async () => {
    await ctx.tools.execute('report_daily_verse', {
      reference: 'João 3:16',
      text: 'Porque Deus amou o mundo...'
    })
    const derived = ctx.events.at(-1)!
    expect(derived.data).toMatchObject({
      translation: 'pt-BR',
      book: 'João',
      chapter: 3,
      verse: 16
    })

    await ctx.tools.execute('report_daily_verse', {
      reference: 'Mensagem especial',
      text: 'Texto livre'
    })
    const free = ctx.events.at(-1)!
    expect(free.data.translation).toBe('pt-BR')
    expect(free.data).not.toHaveProperty('book')
    expect(free.data).not.toHaveProperty('chapter')
    expect(free.data).not.toHaveProperty('verse')
  })

  it('report_daily_verse rejeita tipos inválidos sem emitir evento', async () => {
    const rejectedArgs: Array<Record<string, unknown>> = [
      { reference: 123, text: 'Texto' },
      { reference: 'João 3:16', text: null },
      { reference: '   ', text: 'Texto' },
      { reference: 'João 3:16', text: '  ' },
      { reference: 'João 3:16', text: 'Texto', book: 123 },
      { reference: 'João 3:16', text: 'Texto', book: '' },
      { reference: 'João 3:16', text: 'Texto', chapter: '3' },
      { reference: 'João 3:16', text: 'Texto', chapter: 0 },
      { reference: 'João 3:16', text: 'Texto', verse: -1 },
      { reference: 'João 3:16', text: 'Texto', verse: 1.5 }
    ]
    for (const args of rejectedArgs) {
      const eventsBefore = ctx.events.length
      const result = await ctx.tools.execute('report_daily_verse', args)
      expect(result.ok, JSON.stringify(args)).toBe(false)
      expect(ctx.events.length).toBe(eventsBefore)
    }
  })

  it('persiste o idioma ativo e rejeita idioma desconhecido', async () => {
    const ok = await ctx.tools.execute('set_active_language', { languageId: 'en-US' })
    expect(ok.ok).toBe(true)
    expect(ctx.storage.data.get('active-language')).toBe('en-US')

    const bad = await ctx.tools.execute('set_active_language', { languageId: 'xx' })
    expect(bad.ok).toBe(false)
    expect(ctx.storage.data.get('active-language')).toBe('en-US')

    const wrongType = await ctx.tools.execute('set_active_language', { languageId: 123 })
    expect(wrongType.ok).toBe(false)
    expect(ctx.storage.data.get('active-language')).toBe('en-US')
  })

  it('segue a tradução ativa selecionada pelo leitor', async () => {
    ctx.useTranslation('en-US', fakeDataset('For God so loved the world'))
    const result = await ctx.tools.execute('get_verse', { book: 'Book 43', chapter: 1, verse: 1 })
    expect(result.ok).toBe(true)
    expect(result.text).toBe('For God so loved the world')
    expect(result.translation).toBe('en-US')
  })

  it('responde erro claro para ferramenta desconhecida', async () => {
    const result = await ctx.tools.execute('nope', {})
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('nope')
  })

  it('não despacha mais pela pseudo-ferramenta command', async () => {
    const result = await ctx.tools.execute('command', {
      toolName: 'get_verse',
      args: { book: 'João', chapter: 3, verse: 16 }
    })
    expect(result.ok).toBe(false)
    expect(String(result.error)).toContain('command')
    expect(result).not.toHaveProperty('verse')

    const eventCount = ctx.events.length
    const nested = await ctx.tools.execute('command', {
      tool: 'get_random_verse',
      args: {}
    })
    expect(nested.ok).toBe(false)
    expect(ctx.events.length).toBe(eventCount)
  })
})
