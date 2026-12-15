// IPC storage bridge for the MomAI Biblia persistent worker.
//
// Bookmarks and reading progress must go through host-owned SQLite over IPC
// (isolated per dev mode) instead of JSON files inside the extension folder.

function codedError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string }
  err.code = code
  return err
}

export interface CreateIpcBibliaStorageOptions {
  send?: (msg: unknown) => void
  onResponse?: (fn: (msg: any) => void) => void
  storageDir?: string
  timeoutMs?: number
}

export function createIpcBibliaStorage({
  send,
  onResponse,
  storageDir,
  timeoutMs = 30000
}: CreateIpcBibliaStorageOptions = {}) {
  let seq = 0
  const pending = new Map()

  onResponse?.((msg) => {
    if (!msg || msg.type !== 'storage-response' || !msg.requestId) return
    const entry = pending.get(msg.requestId)
    if (!entry) return
    pending.delete(msg.requestId)
    clearTimeout(entry.timer)
    const result = msg.result || {}
    if (result.ok === false) {
      entry.reject(codedError(result.errorCode || 'storage_error', result.error || 'storage request failed'))
      return
    }
    entry.resolve(result.value)
  })

  function call(method: string, args: unknown[]) {
    return new Promise((resolve, reject) => {
      if (typeof send !== 'function') {
        reject(
          codedError(
            'storage_unavailable',
            'Host storage unavailable: storage IPC send channel is not available'
          )
        )
        return
      }
      const requestId = 'biblia-' + Date.now() + '.' + seq++
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(codedError('storage_timeout', 'storage IPC timeout: ' + method))
      }, timeoutMs)
      if (timer.unref) timer.unref()
      pending.set(requestId, { resolve, reject, timer })
      try {
        send({ type: 'storage-request', requestId, method, args, extensionId: 'momai-biblia-sagrada' })
      } catch (err) {
        pending.delete(requestId)
        clearTimeout(timer)
        reject(err)
      }
    })
  }

  function area(prefix: string, methods: string[]) {
    return Object.fromEntries(
      methods.map((name: string) => [name, (...args: unknown[]) => call(prefix + '.' + name, args)])
    )
  }

  const storageMethods = area('storage', ['get', 'set', 'getMany', 'setMany', 'delete', 'listKeys', 'migrate'])
  return {
    storage: {
      storageDir,
      get: storageMethods.get,
      set: async (key: string, value: unknown, opts?: unknown) => {
        await call('storage.set', opts === undefined ? [key, value] : [key, value, opts])
      },
      getMany: storageMethods.getMany,
      setMany: storageMethods.setMany,
      delete: async (key: string, opts?: unknown) => {
        await call('storage.delete', opts === undefined ? [key] : [key, opts])
      },
      listKeys: storageMethods.listKeys,
      migrate: storageMethods.migrate
    },
    collections: area('collections', ['insert', 'list', 'count', 'search', 'remove', 'clear', 'upsert', 'upsertMany']),
    sessionFiles: area('sessionFiles', ['write', 'read', 'list', 'remove'])
  }
}
