import { describe, it, expect } from 'vitest'
import { createIpcBibliaStorage } from '../storage-ipc'

type StorageResponse = {
  type?: string
  requestId?: string
  result?: { ok?: boolean; value?: unknown; error?: string; errorCode?: string }
}

function collectionBridge(options: { timeoutMs?: number } = {}) {
  const sent: Array<{ type?: string; method?: string; args?: unknown[]; requestId?: string }> = []
  const holder: { current: ((msg: StorageResponse) => void) | null } = { current: null }
  const bridge = createIpcBibliaStorage({
    send: (msg: unknown) => {
      sent.push(msg as { type?: string; method?: string; args?: unknown[]; requestId?: string })
    },
    onResponse: (fn: (msg: StorageResponse) => void) => {
      holder.current = fn
    },
    storageDir: '/tmp/biblia-display-only',
    timeoutMs: options.timeoutMs
  })
  return { bridge, sent, holder }
}

describe('biblia worker storage uses host SQLite via IPC', () => {
  it('routes get/set through storage-request instead of local JSON files', async () => {
    const sent: Array<{ type?: string; method?: string; args?: unknown[]; requestId?: string }> = []
    const holder: { current: ((msg: { type?: string; requestId?: string; result?: { ok?: boolean; value?: unknown; error?: string; errorCode?: string } }) => void) | null } = {
      current: null
    }
    const bridge = createIpcBibliaStorage({
      send: (msg: unknown) => {
        sent.push(msg as { type?: string; method?: string; args?: unknown[]; requestId?: string })
      },
      onResponse: (fn: (msg: { type?: string; requestId?: string; result?: { ok?: boolean; value?: unknown; error?: string; errorCode?: string } }) => void) => {
        holder.current = fn
      },
      storageDir: '/tmp/biblia-display-only'
    })

    const pendingGet = bridge.storage.get('bookmarks')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ type: 'storage-request', method: 'storage.get' })
    expect(Array.isArray(sent[0].args)).toBe(true)
    expect(sent[0].args?.[0]).toBe('bookmarks')

    holder.current?.({
      type: 'storage-response',
      requestId: sent[0].requestId,
      result: { ok: true, value: [] }
    })
    await expect(pendingGet).resolves.toEqual([])

    sent.length = 0
    const pendingSet = bridge.storage.set('bookmarks', [])
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ type: 'storage-request', method: 'storage.set' })

    holder.current?.({
      type: 'storage-response',
      requestId: sent[0].requestId,
      result: { ok: true, value: undefined }
    })
    await expect(pendingSet).resolves.toBeUndefined()
  })

  it('rejects with the host errorCode when the response reports failure', async () => {
    const { bridge, sent, holder } = collectionBridge()

    const pendingGet = bridge.storage.get('bookmarks')
    const rejection = expect(pendingGet).rejects.toMatchObject({
      code: 'quota_exceeded',
      message: 'storage quota exceeded'
    })

    holder.current?.({
      type: 'storage-response',
      requestId: sent[0].requestId,
      result: { ok: false, error: 'storage quota exceeded', errorCode: 'quota_exceeded' }
    })

    await rejection
  })

  it('rejects with storage_timeout when no response arrives in time', async () => {
    const { bridge } = collectionBridge({ timeoutMs: 20 })

    await expect(bridge.storage.get('bookmarks')).rejects.toMatchObject({
      code: 'storage_timeout'
    })
    await expect(collectionBridge({ timeoutMs: 20 }).bridge.storage.get('bookmarks')).rejects.toThrow(
      'storage IPC timeout: storage.get'
    )
  })

  it('rejects with storage_unavailable when send is missing or not a function', async () => {
    const missingSend = createIpcBibliaStorage({
      onResponse: () => undefined
    })
    await expect(missingSend.storage.get('bookmarks')).rejects.toMatchObject({
      code: 'storage_unavailable'
    })

    const invalidSend = createIpcBibliaStorage({
      send: 'not-a-function' as unknown as (msg: unknown) => void,
      onResponse: () => undefined
    })
    await expect(invalidSend.storage.set('bookmarks', [])).rejects.toMatchObject({
      code: 'storage_unavailable'
    })
  })

  it('does not throw when onResponse is absent and times out instead', async () => {
    const sent: unknown[] = []
    const bridge = createIpcBibliaStorage({
      send: (msg: unknown) => {
        sent.push(msg)
      },
      timeoutMs: 20
    })

    expect(sent).toHaveLength(0)
    await expect(bridge.storage.get('bookmarks')).rejects.toMatchObject({
      code: 'storage_timeout'
    })
    expect(sent).toHaveLength(1)
  })
})
