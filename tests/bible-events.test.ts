import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BibleVerse } from '../src/types/bible'

vi.mock('../src/services/worker-bridge', () => ({
  executeBibleTool: vi.fn(async () => ({ ok: true }))
}))

const verse: BibleVerse = {
  id: '43-3-16',
  bookId: 43,
  bookName: 'João',
  bookAbbrev: 'jo',
  testament: 'NT',
  chapter: 3,
  verse: 16,
  text: 'Porque Deus amou o mundo de tal maneira que deu o seu Filho único'
}

async function loadReporter() {
  vi.resetModules()
  const bridge = await import('../src/services/worker-bridge')
  const events = await import('../src/services/bible-events')
  return {
    reportDailyVerseShown: events.reportDailyVerseShown,
    mockedExecute: vi.mocked(bridge.executeBibleTool)
  }
}

describe('reportDailyVerseShown', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reports the full payload for a valid verse', async () => {
    const { reportDailyVerseShown, mockedExecute } = await loadReporter()

    reportDailyVerseShown(verse)

    expect(mockedExecute).toHaveBeenCalledTimes(1)
    expect(mockedExecute).toHaveBeenCalledWith('report_daily_verse', {
      reference: 'João 3:16',
      text: verse.text,
      book: 'João',
      chapter: 3,
      verse: 16
    })
  })

  it('deduplicates identical consecutive verses and reports again when the verse changes', async () => {
    const { reportDailyVerseShown, mockedExecute } = await loadReporter()

    reportDailyVerseShown(verse)
    reportDailyVerseShown({ ...verse })
    reportDailyVerseShown(verse)
    expect(mockedExecute).toHaveBeenCalledTimes(1)

    const nextVerse: BibleVerse = { ...verse, id: '19-23-1', bookId: 19, bookName: 'Salmos', chapter: 23, verse: 1, text: 'O Senhor é o meu pastor' }
    reportDailyVerseShown(nextVerse)
    reportDailyVerseShown(nextVerse)

    expect(mockedExecute).toHaveBeenCalledTimes(2)
    expect(mockedExecute).toHaveBeenLastCalledWith('report_daily_verse', {
      reference: 'Salmos 23:1',
      text: 'O Senhor é o meu pastor',
      book: 'Salmos',
      chapter: 23,
      verse: 1
    })
  })

  it('ignores invalid verses without calling the worker', async () => {
    const { reportDailyVerseShown, mockedExecute } = await loadReporter()

    const invalidVerses: unknown[] = [
      null,
      undefined,
      {},
      { ...verse, bookName: '' },
      { ...verse, bookName: '   ' },
      { ...verse, text: '' },
      { ...verse, text: '   ' },
      { ...verse, chapter: 0 },
      { ...verse, chapter: -1 },
      { ...verse, chapter: 3.5 },
      { ...verse, verse: 0 },
      { ...verse, verse: -16 },
      { bookName: 'João', chapter: 3, verse: 16 },
      { text: 'texto', chapter: 3, verse: 16 }
    ]

    for (const invalid of invalidVerses) {
      reportDailyVerseShown(invalid as BibleVerse)
    }

    expect(mockedExecute).not.toHaveBeenCalled()
  })
})
