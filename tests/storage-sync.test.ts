// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../src/services/worker-bridge', () => ({
  hasWorkerBridge: () => true,
  executeBibleTool: vi.fn()
}))

import { bibleStorage } from '../src/services/storage'
import { executeBibleTool } from '../src/services/worker-bridge'
import { MAX_BOOKMARKS, bookmarkKey, bookmarkRef, normalizeBookmarks } from '../src/types/bookmarks'

const mockedTool = vi.mocked(executeBibleTool)

function bookmark(overrides: Record<string, unknown> = {}) {
  return {
    id: 'jo-3-16-1',
    bookId: 43,
    bookName: 'João',
    bookAbbrev: 'jo',
    testament: 'NT',
    chapter: 3,
    verse: 16,
    text: 'Porque Deus amou o mundo...',
    createdAt: 1,
    ...overrides
  }
}

function reading(updatedAt: number, chapter = 3) {
  return {
    bookId: 43,
    bookName: 'João',
    bookAbbrev: 'jo',
    testament: 'NT' as const,
    chapter,
    verse: 16,
    updatedAt
  }
}

function seedLocalBookmarks(bookmarks: ReturnType<typeof bookmark>[]) {
  localStorage.setItem('momai_biblia_v1_bookmarks', JSON.stringify(bookmarks))
}

function dirtyKeys(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem('momai_biblia_v1_worker_dirty') || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function pendingRemovals(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem('momai_biblia_v1_bookmark_removals') || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function manyBookmarks(count: number) {
  return Array.from({ length: count }, (_, i) =>
    bookmark({
      id: `b-${String(i).padStart(4, '0')}`,
      chapter: Math.floor(i / 176) + 1,
      verse: (i % 176) + 1,
      createdAt: count - i,
      text: `texto ${i}`
    })
  )
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flushPushes() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

// Stateful fake of the worker side of the contract: import_bookmarks applies
// removedIds (by id or ref), merges by bookmarkKey keeping the greatest
// createdAt (later entry wins ties) via normalizeBookmarks, and rejects
// totals above MAX_BOOKMARKS.
function createStatefulWorker(initialBookmarks: any[] = [], initialReading: any = null) {
  const state: { bookmarks: any[]; reading: any } = {
    bookmarks: [...initialBookmarks],
    reading: initialReading
  }
  async function handler(tool: string, args: Record<string, any> = {}): Promise<any> {
    if (tool === 'import_bookmarks') {
      const incoming = (args.bookmarks ?? []) as any[]
      if (incoming.length > MAX_BOOKMARKS) return { ok: false, error: 'too many bookmarks' }
      const removedIds = new Set<string>((args.removedIds ?? []) as string[])
      const kept = state.bookmarks.filter(
        (b) => !removedIds.has(b.id) && !removedIds.has(bookmarkRef(b)) && !removedIds.has(bookmarkKey(b))
      )
      const removed = state.bookmarks.length - kept.length
      const merged = normalizeBookmarks([...kept, ...incoming] as never)
      if (merged.length > MAX_BOOKMARKS) return { ok: false, error: 'too many bookmarks' }
      state.bookmarks = merged as any[]
      return { ok: true, imported: incoming.length, removed, total: merged.length, bookmarks: merged }
    }
    if (tool === 'list_bookmarks') {
      return { ok: true, total: state.bookmarks.length, bookmarks: state.bookmarks }
    }
    if (tool === 'get_last_reading') {
      return { ok: true, reading: state.reading, hasReading: Boolean(state.reading) }
    }
    if (tool === 'set_last_reading') {
      state.reading = {
        ...(state.reading ?? reading(0)),
        bookId: args.bookId,
        chapter: args.chapter,
        verse: args.verse ?? 1
      }
      return { ok: true, reading: state.reading }
    }
    return { ok: true }
  }
  return { state, handler }
}

describe('Sincronização da tela com o worker', () => {
  beforeEach(() => {
    localStorage.clear()
    mockedTool.mockReset()
  })

  it('espelha um marcador novo no worker ao adicionar', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)
    bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 3,
      verse: 16,
      text: 'Porque Deus amou o mundo...'
    })

    await vi.waitFor(() => {
      expect(mockedTool).toHaveBeenCalledWith(
        'import_bookmarks',
        expect.objectContaining({ bookmarks: expect.any(Array) })
      )
    })
    const call = mockedTool.mock.calls.find(([tool]) => tool === 'import_bookmarks')!
    expect((call[1] as { bookmarks: unknown[] }).bookmarks).toHaveLength(1)
  })

  it('adota os marcadores do worker na hidratação', async () => {
    seedLocalBookmarks([bookmark({ id: 'local', verse: 15 })])
    const remote = [bookmark({ id: 'remote' })]
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 1, bookmarks: remote } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.bookmarks?.[0]?.id).toBe('remote')
    expect(bibleStorage.getBookmarks()[0]?.id).toBe('remote')
  })

  it('migra marcadores antigos uma única vez quando o worker está vazio', async () => {
    seedLocalBookmarks([bookmark()])
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    await bibleStorage.hydrateFromWorker(true)
    expect(mockedTool).toHaveBeenCalledWith(
      'import_bookmarks',
      expect.objectContaining({ bookmarks: expect.any(Array) })
    )
    expect(localStorage.getItem('momai_biblia_v1_worker_migrated')).toBe('1')
    // Local bookmarks survive the migration
    expect(bibleStorage.getBookmarks()).toHaveLength(1)
  })

  it('adota a leitura mais recente do worker', async () => {
    localStorage.setItem('momai_biblia_v1_last_reading', JSON.stringify(reading(10, 1)))
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') {
        return { ok: true, reading: reading(99, 8), hasReading: true } as never
      }
      return { ok: true } as never
    })

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.lastReading?.chapter).toBe(8)
    expect(bibleStorage.getLastReading().chapter).toBe(8)
  })

  it('envia a leitura local pendente em vez de sobrescrevê-la', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)
    bibleStorage.setLastReading(reading(500, 12))

    await vi.waitFor(() => {
      expect(mockedTool).toHaveBeenCalledWith(
        'set_last_reading',
        expect.objectContaining({ bookId: 43, chapter: 12 })
      )
    })
  })

  it('informa o idioma ativo ao worker ao trocar a tradução', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)
    bibleStorage.setBibleLanguageId('en-US')

    await vi.waitFor(() => {
      expect(mockedTool).toHaveBeenCalledWith('set_active_language', { languageId: 'en-US' })
    })
  })

  it('notifica os ouvintes quando dados novos chegam do worker', async () => {
    seedLocalBookmarks([bookmark({ id: 'local', verse: 15 })])
    const listener = vi.fn()
    bibleStorage.onHydrated(listener)
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') {
        return { ok: true, total: 1, bookmarks: [bookmark({ id: 'remote' })] } as never
      }
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    await bibleStorage.hydrateFromWorker(true)
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ bookmarks: expect.any(Array) }))
  })

  it('propaga remoção por id ao worker e o marcador não ressuscita na hidratação', async () => {
    const dropped = bookmark({ id: 'drop', createdAt: 1 })
    const kept = bookmark({ id: 'keep', verse: 15, createdAt: 2 })
    const worker = createStatefulWorker([dropped, kept])
    mockedTool.mockImplementation(worker.handler as never)
    seedLocalBookmarks([dropped, kept])

    expect(bibleStorage.removeBookmark('drop')).toBe(true)

    await vi.waitFor(() => {
      expect(worker.state.bookmarks.map((b) => b.id)).toEqual(['keep'])
      expect(pendingRemovals()).toEqual([])
    })
    const call = mockedTool.mock.calls.find(([tool]) => tool === 'import_bookmarks')!
    const args = call[1] as { bookmarks: any[]; removedIds: string[] }
    expect(args.bookmarks.map((b) => b.id)).toEqual(['keep'])
    expect(args.removedIds).toEqual(expect.arrayContaining(['drop', bookmarkRef(dropped)]))

    await bibleStorage.hydrateFromWorker(true)
    expect(bibleStorage.getBookmarks().map((b) => b.id)).toEqual(['keep'])
    expect(worker.state.bookmarks.map((b) => b.id)).toEqual(['keep'])
  })

  it('propaga remoção por referência ao worker', async () => {
    const dropped = bookmark({ id: 'drop-by-ref', createdAt: 1 })
    const worker = createStatefulWorker([dropped])
    mockedTool.mockImplementation(worker.handler as never)
    seedLocalBookmarks([dropped])

    expect(bibleStorage.removeBookmark(bookmarkRef(dropped))).toBe(true)

    await vi.waitFor(() => {
      expect(worker.state.bookmarks).toEqual([])
      expect(pendingRemovals()).toEqual([])
    })
    const call = mockedTool.mock.calls.find(([tool]) => tool === 'import_bookmarks')!
    const args = call[1] as { bookmarks: any[]; removedIds: string[] }
    expect(args.removedIds).toEqual(expect.arrayContaining(['drop-by-ref', bookmarkRef(dropped)]))

    await bibleStorage.hydrateFromWorker(true)
    expect(bibleStorage.getBookmarks()).toEqual([])
  })

  it('detecta mudança de note com mesmos ids e ordem e atualiza o cache local', async () => {
    seedLocalBookmarks([bookmark({ id: 'same', note: 'nota antiga' })])
    const remote = [bookmark({ id: 'same', note: 'nota nova' })]
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 1, bookmarks: remote } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.bookmarks?.[0]?.note).toBe('nota nova')
    expect(bibleStorage.getBookmarks()[0]?.note).toBe('nota nova')
  })

  it('normaliza duplicados e ordem do remoto na hidratação (createdAt desc, id asc)', async () => {
    const remoteRaw = [
      bookmark({ id: 'dup-old', createdAt: 1 }),
      bookmark({ id: 'other', verse: 17, createdAt: 5 }),
      bookmark({ id: 'dup-new', createdAt: 5 }),
      bookmark({ id: 'aaa', verse: 18, createdAt: 5 })
    ]
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: remoteRaw.length, bookmarks: remoteRaw } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    await bibleStorage.hydrateFromWorker(true)
    expect(bibleStorage.getBookmarks()).toEqual(normalizeBookmarks(remoteRaw as never))
    expect(bibleStorage.getBookmarks().map((b) => b.id)).toEqual(['aaa', 'dup-new', 'other'])
  })

  it('serializa pushes: mutação durante o push gera segundo push com o snapshot atual', async () => {
    seedLocalBookmarks([bookmark({ id: 'a', verse: 16, createdAt: 1 })])
    const first = deferred()
    const second = deferred()
    const importArgs: any[] = []
    let importCalls = 0
    mockedTool.mockImplementation(async (tool, args) => {
      if (tool === 'import_bookmarks') {
        importCalls += 1
        importArgs.push(args)
        if (importCalls === 1) await first.promise
        if (importCalls === 2) await second.promise
        return { ok: true, bookmarks: (args as any).bookmarks } as never
      }
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 3,
      verse: 17,
      text: 'versículo 17'
    })
    await vi.waitFor(() => expect(importCalls).toBe(1))

    bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 3,
      verse: 18,
      text: 'versículo 18'
    })
    // Still serialized on the first push, and dirty was not cleared early.
    expect(importCalls).toBe(1)
    expect(dirtyKeys()).toContain('bookmarks')

    first.resolve(undefined)
    await vi.waitFor(() => expect(importCalls).toBe(2))
    // The stale first success must not have cleared dirty: the trailing push
    // is still pending and carries the updated snapshot.
    expect(dirtyKeys()).toContain('bookmarks')
    expect((importArgs[1].bookmarks as any[]).map((b) => b.verse)).toEqual(
      expect.arrayContaining([16, 17, 18])
    )

    second.resolve(undefined)
    await vi.waitFor(() => expect(dirtyKeys()).not.toContain('bookmarks'))
    expect(bibleStorage.getBookmarks().map((b) => b.verse)).toEqual(
      expect.arrayContaining([16, 17, 18])
    )
  })

  it('push falho mantém dirty e tombstones e a hidratação não sobrescreve o cache local', async () => {
    const dropped = bookmark({ id: 'drop', createdAt: 1 })
    const kept = bookmark({ id: 'keep', verse: 15, createdAt: 2 })
    const worker = createStatefulWorker([dropped, kept])
    mockedTool.mockImplementation(async (tool, args) => {
      if (tool === 'import_bookmarks') return null as never
      return worker.handler(tool, args as any)
    })
    seedLocalBookmarks([dropped, kept])

    expect(bibleStorage.removeBookmark('drop')).toBe(true)
    await flushPushes()

    expect(dirtyKeys()).toContain('bookmarks')
    expect(pendingRemovals()).toEqual(expect.arrayContaining(['drop', bookmarkRef(dropped)]))
    expect(worker.state.bookmarks.map((b) => b.id)).toEqual(expect.arrayContaining(['drop', 'keep']))

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.bookmarks).toBeUndefined()
    expect(bibleStorage.getBookmarks().map((b) => b.id)).toEqual(['keep'])
    expect(dirtyKeys()).toContain('bookmarks')
    expect(pendingRemovals()).toEqual(expect.arrayContaining(['drop', bookmarkRef(dropped)]))
    expect(localStorage.getItem('momai_biblia_v1_worker_migrated')).not.toBe('1')
  })

  it('migração só marca worker_migrated quando o push tem sucesso', async () => {
    seedLocalBookmarks([bookmark()])
    let importAttempts = 0
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      if (tool === 'import_bookmarks') {
        importAttempts += 1
        return { ok: false, error: 'boom' } as never
      }
      return { ok: true } as never
    })

    await bibleStorage.hydrateFromWorker(true)
    expect(importAttempts).toBe(1)
    expect(localStorage.getItem('momai_biblia_v1_worker_migrated')).not.toBe('1')
    expect(bibleStorage.getBookmarks()).toHaveLength(1)
  })

  it('leitura padrão tem updatedAt 0 e a hidratação adota leitura remota antiga sem leitura local', async () => {
    expect(bibleStorage.getLastReading()).toMatchObject({ bookId: 43, chapter: 1, verse: 1 })
    expect(bibleStorage.getLastReading().updatedAt).toBe(0)

    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') {
        return { ok: true, reading: reading(5, 2), hasReading: true } as never
      }
      return { ok: true } as never
    })

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.lastReading?.chapter).toBe(2)
    expect(bibleStorage.getLastReading().chapter).toBe(2)
    expect(bibleStorage.getLastReading().updatedAt).toBe(5)
  })

  it('leitura dirty não é sobrescrita pela hidratação quando o push falha', async () => {
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') {
        return { ok: true, reading: reading(999, 8), hasReading: true } as never
      }
      if (tool === 'set_last_reading') return null as never
      return { ok: true } as never
    })

    bibleStorage.setLastReading(reading(500, 12))
    await flushPushes()
    expect(dirtyKeys()).toContain('reading')

    const payload = await bibleStorage.hydrateFromWorker(true)
    expect(payload?.lastReading).toBeUndefined()
    expect(bibleStorage.getLastReading().chapter).toBe(12)
    expect(dirtyKeys()).toContain('reading')
  })

  it('pushReading sem leitura armazenada limpa dirty sem enviar o padrão sintético', async () => {
    localStorage.setItem('momai_biblia_v1_worker_dirty', JSON.stringify(['reading']))
    mockedTool.mockImplementation(async (tool) => {
      if (tool === 'list_bookmarks') return { ok: true, total: 0, bookmarks: [] } as never
      if (tool === 'get_last_reading') return { ok: true, reading: null, hasReading: false } as never
      return { ok: true } as never
    })

    await bibleStorage.hydrateFromWorker(true)
    expect(mockedTool).not.toHaveBeenCalledWith('set_last_reading', expect.anything())
    expect(dirtyKeys()).not.toContain('reading')
  })

  it('addBookmark de referência nova no teto de 2000 retorna null, mas atualizar existente é permitido', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)
    seedLocalBookmarks(manyBookmarks(MAX_BOOKMARKS))
    expect(bibleStorage.getBookmarks()).toHaveLength(MAX_BOOKMARKS)

    const added = bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 150,
      verse: 1,
      text: 'referência nova'
    })
    expect(added).toBeNull()
    expect(bibleStorage.getBookmarks()).toHaveLength(MAX_BOOKMARKS)

    const updated = bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 1,
      verse: 1,
      text: 'texto atualizado'
    })
    expect(updated).not.toBeNull()
    expect(bibleStorage.getBookmarks()).toHaveLength(MAX_BOOKMARKS)
    expect(bibleStorage.getBookmarks().find((b) => b.chapter === 1 && b.verse === 1)?.text).toBe(
      'texto atualizado'
    )
    await flushPushes()
  })

  it('rejeita note inválida ou maior que o limite sem salvar nem truncar', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)

    expect(
      bibleStorage.addBookmark({
        bookId: 43,
        bookName: 'João',
        bookAbbrev: 'jo',
        testament: 'NT',
        chapter: 3,
        verse: 16,
        text: 'texto',
        note: 'x'.repeat(501)
      })
    ).toBeNull()
    expect(
      bibleStorage.addBookmark({
        bookId: 43,
        bookName: 'João',
        bookAbbrev: 'jo',
        testament: 'NT',
        chapter: 3,
        verse: 16,
        text: 'texto',
        note: 123 as unknown as string
      })
    ).toBeNull()
    expect(bibleStorage.getBookmarks()).toHaveLength(0)

    const accepted = bibleStorage.addBookmark({
      bookId: 43,
      bookName: 'João',
      bookAbbrev: 'jo',
      testament: 'NT',
      chapter: 3,
      verse: 16,
      text: 'texto',
      note: 'x'.repeat(500)
    })
    expect(accepted).not.toBeNull()
    expect(bibleStorage.getBookmarks()[0]?.note).toHaveLength(500)
    await flushPushes()
  })

  it('setBookmarks acima de 2000 não trunca silenciosamente', async () => {
    mockedTool.mockResolvedValue({ ok: true } as never)
    seedLocalBookmarks([bookmark({ id: 'keep-me' })])

    const result = bibleStorage.setBookmarks(manyBookmarks(MAX_BOOKMARKS + 1) as never)
    expect(result).toBe(false)
    expect(bibleStorage.getBookmarks()).toHaveLength(1)
    expect(bibleStorage.getBookmarks()[0]?.id).toBe('keep-me')
    await flushPushes()
  })
})
