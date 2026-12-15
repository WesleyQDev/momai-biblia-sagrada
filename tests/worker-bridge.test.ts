import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executeBibleTool, hasWorkerBridge } from '../src/services/worker-bridge'

type WindowWithBridge = Window & {
  MomAISDK?: { api?: { post?: (...args: unknown[]) => Promise<unknown> } }
  api?: { executeExtensionCommand?: (...args: unknown[]) => Promise<unknown> }
}

function bridgeWindow(): WindowWithBridge {
  return window as unknown as WindowWithBridge
}

function clearBridge(): void {
  delete bridgeWindow().MomAISDK
  delete bridgeWindow().api
}

describe('worker-bridge executeBibleTool', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    clearBridge()
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    clearBridge()
  })

  it('unwraps api.post envelope { ok: true, data: workerResult }', async () => {
    const workerResult = { ok: true, reference: 'João 3:16', text: 'Porque Deus amou o mundo' }
    const post = vi.fn(async () => ({ ok: true, data: workerResult }))
    bridgeWindow().MomAISDK = { api: { post } }

    expect(hasWorkerBridge()).toBe(true)
    await expect(executeBibleTool('get_verse', { book: 'João', chapter: 3, verse: 16 })).resolves.toEqual(
      workerResult
    )
    expect(post).toHaveBeenCalledWith('/extensions/momai-biblia-sagrada/command', {
      toolName: 'get_verse',
      args: { book: 'João', chapter: 3, verse: 16 },
      timeoutMs: 8000
    })
  })

  it('accepts api.post returning the raw workerResult', async () => {
    const workerResult = { ok: true, reference: 'Salmos 23:1', text: 'O Senhor é o meu pastor' }
    bridgeWindow().MomAISDK = { api: { post: vi.fn(async () => workerResult) } }

    await expect(executeBibleTool('get_random_verse', {})).resolves.toEqual(workerResult)
  })

  it('unwraps fallback preload executeExtensionCommand envelope', async () => {
    const workerResult = { ok: true, verses: [{ verse: 1, text: 'No princípio' }] }
    const executeExtensionCommand = vi.fn(async () => ({ ok: true, data: workerResult }))
    bridgeWindow().api = { executeExtensionCommand }

    expect(hasWorkerBridge()).toBe(true)
    await expect(
      executeBibleTool('get_chapter', { book: 'Gênesis', chapter: 1 }, 1234)
    ).resolves.toEqual(workerResult)
    expect(executeExtensionCommand).toHaveBeenCalledWith('momai-biblia-sagrada', {
      toolName: 'get_chapter',
      args: { book: 'Gênesis', chapter: 1 },
      timeoutMs: 1234
    })
  })

  it('returns null and logs when the envelope is ok:false', async () => {
    bridgeWindow().MomAISDK = {
      api: {
        post: vi.fn(async () => ({ ok: false, error: 'tool failed', errorCode: 'tool_failed' }))
      }
    }

    await expect(executeBibleTool('get_verse', { book: 'João' })).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalled()
    const logged = warnSpy.mock.calls.flat().join(' ')
    expect(logged).toContain('tool failed')
    expect(logged).toContain('tool_failed')
  })

  it('returns null and logs when the workerResult is ok:false', async () => {
    bridgeWindow().MomAISDK = {
      api: {
        post: vi.fn(async () => ({ ok: true, data: { ok: false, error: 'worker boom' } }))
      }
    }

    await expect(executeBibleTool('search_bible', { query: 'amor' })).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalled()
    expect(warnSpy.mock.calls.flat().join(' ')).toContain('worker boom')
  })

  it('returns null and logs on rejection', async () => {
    bridgeWindow().api = {
      executeExtensionCommand: vi.fn(async () => {
        throw new Error('preload down')
      })
    }

    await expect(executeBibleTool('get_last_reading', {})).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalled()
  })

  it('returns null on timeout with fake timers', async () => {
    vi.useFakeTimers()
    bridgeWindow().MomAISDK = {
      api: { post: vi.fn(() => new Promise<unknown>(() => undefined)) }
    }

    const pending = executeBibleTool('get_verse', { book: 'João', chapter: 3, verse: 16 }, 1000)
    await vi.advanceTimersByTimeAsync(1000)

    await expect(pending).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalled()
    expect(warnSpy.mock.calls.flat().join(' ')).toContain('timeout')
  })

  it('returns null when there is no bridge', async () => {
    expect(hasWorkerBridge()).toBe(false)
    await expect(executeBibleTool('get_random_verse', {})).resolves.toBeNull()
  })
})
