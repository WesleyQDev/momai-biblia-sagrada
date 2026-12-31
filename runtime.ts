// runtime.ts
// MomAI Bíblia Sagrada persistent background worker.
// Hosts the AI tools (search, reading, bookmarks) over the host-owned SQLite
// storage and emits extension events. Tool logic lives in lib/bible-tools.ts
// and is shared with the reader through src/services/bible-search-core.ts.
//
// Persistence contract: only host storage (worker storage handled by Node Core
// over IPC) is written. Bundled datasets are read-only assets of the extension.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ToolDefinition } from 'momai-sdk'
import { createIpcBibliaStorage } from './storage-ipc.ts'

export const tools: ToolDefinition[] = [
  {
    name: 'search_bible',
    permission: 'allow',
    description:
      'Pesquisa passagens, palavras-chave ou frases em toda a Bíblia Almeida ou em livro específico.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description:
            "Termo de busca, frase ou referência (ex: 'amor', 'Deus amou o mundo', 'João 3:16', 'Salmos 23')"
        },
        testament: {
          type: 'string',
          enum: ['AT', 'NT', 'ALL'],
          description: 'Filtrar por Antigo Testamento (AT), Novo Testamento (NT) ou Ambos (ALL)'
        },
        limit: {
          type: 'integer',
          description: 'Limite máximo de resultados (inteiro de 1 a 50; padrão: 10)'
        }
      }
    }
  },
  {
    name: 'get_verse',
    permission: 'allow',
    description: 'Recupera o texto exato e a referência de um versículo específico da Bíblia.',
    parameters: {
      type: 'object',
      required: ['book', 'chapter', 'verse'],
      properties: {
        book: {
          type: 'string',
          description:
            "Nome ou abreviação do livro (ex: 'João', 'jo', 'Gênesis', 'gn', 'Salmos', 'sl')"
        },
        chapter: { type: 'integer', description: 'Número do capítulo' },
        verse: { type: 'integer', description: 'Número do versículo' }
      }
    }
  },
  {
    name: 'get_chapter',
    permission: 'allow',
    description: 'Retorna todos os versículos de um determinado capítulo da Bíblia.',
    parameters: {
      type: 'object',
      required: ['book', 'chapter'],
      properties: {
        book: {
          type: 'string',
          description: "Nome ou abreviação do livro (ex: 'Romanos', 'rm', 'Salmos', 'sl')"
        },
        chapter: { type: 'integer', description: 'Número do capítulo' }
      }
    }
  },
  {
    name: 'get_random_verse',
    permission: 'allow',
    description:
      'Retorna um versículo aleatório completo e edificante para reflexão ou devocional diário.',
    parameters: {
      type: 'object',
      properties: {
        testament: {
          type: 'string',
          enum: ['AT', 'NT', 'ALL'],
          description: 'Filtrar por Antigo Testamento (AT), Novo Testamento (NT) ou Ambos (ALL)'
        }
      }
    }
  },
  {
    name: 'get_last_reading',
    permission: 'allow',
    description: 'Retorna onde o usuário parou sua última leitura na Bíblia.',
    parameters: { type: 'object', properties: {} }
  },
  {
    name: 'list_bookmarks',
    permission: 'allow',
    description: 'Lista todos os versículos marcados ou favoritados pelo usuário.',
    parameters: {
      type: 'object',
      properties: {
        book: { type: 'string', description: 'Filtrar por livro específico (opcional)' }
      }
    }
  },
  {
    name: 'add_bookmark',
    permission: 'allow',
    description: 'Adiciona um versículo aos marcadores do usuário com anotação opcional.',
    parameters: {
      type: 'object',
      required: ['book', 'chapter', 'verse'],
      properties: {
        book: { type: 'string', description: "Nome do livro (ex: 'João', 'Salmos')" },
        chapter: { type: 'integer', description: 'Número do capítulo' },
        verse: { type: 'integer', description: 'Número do versículo' },
        note: {
          type: 'string',
          description: 'Anotação ou reflexão pessoal sobre o versículo (opcional, até 500 caracteres)'
        }
      }
    }
  },
  {
    name: 'remove_bookmark',
    permission: 'allow',
    description: 'Remove um versículo dos marcadores pelo ID ou referência.',
    parameters: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'ID do marcador a ser removido' }
      }
    }
  },
  {
    name: 'set_last_reading',
    permission: 'allow',
    description: 'Registra onde o usuário parou de ler a Bíblia (livro, capítulo e versículo).',
    parameters: {
      type: 'object',
      required: ['bookId', 'chapter'],
      properties: {
        bookId: { type: 'integer', description: 'Id do livro (1 a 66)' },
        chapter: { type: 'integer', description: 'Número do capítulo' },
        verse: { type: 'integer', description: 'Número do versículo (opcional, dentro do capítulo)' }
      }
    }
  },
  {
    name: 'import_bookmarks',
    description: 'Internal UI command (import_bookmarks).',
    parameters: { type: 'object', properties: {} },
    permission: 'allow',
    uiOnly: true
  },
  {
    name: 'report_daily_verse',
    description: 'Internal UI command (report_daily_verse).',
    parameters: { type: 'object', properties: {} },
    permission: 'allow',
    uiOnly: true
  },
  {
    name: 'set_active_language',
    description: 'Internal UI command (set_active_language).',
    parameters: { type: 'object', properties: {} },
    permission: 'allow',
    uiOnly: true
  }
]

const runtimeDir =
  typeof import.meta?.url === 'string' && import.meta.url.startsWith('file:')
    ? path.dirname(fileURLToPath(import.meta.url))
    : __dirname

function safeSend(msg: any) {
  try {
    if (typeof process.send === 'function') {
      process.send(msg)
    }
  } catch (err: any) {
    console.warn('[runtime:momai-biblia-sagrada] IPC send error:', err?.message || err)
  }
}

process.on('uncaughtException', (err: any) => {
  console.error('[runtime:momai-biblia-sagrada] Uncaught exception:', err)
})
process.on('unhandledRejection', (reason: any) => {
  console.error('[runtime:momai-biblia-sagrada] Unhandled rejection:', reason)
})

// ---------------------------------------------------------------------------
// Host storage (SQLite via IPC). No JSON files are written by the extension.
// ---------------------------------------------------------------------------

let storageResponseListener: ((msg: any) => void) | null = null
let ipcStorage: any = null

function getIpcStorage(): any {
  if (ipcStorage) return ipcStorage
  ipcStorage = createIpcBibliaStorage({
    send: (msg: any) => safeSend(msg),
    onResponse: (fn: (msg: any) => void) => {
      storageResponseListener = fn
    },
    storageDir: 'momai-biblia-sagrada'
  })
  return ipcStorage
}

function useHostStorage(): boolean {
  return typeof process.send === 'function'
}

function storageUnavailableError(): Error & { code: string } {
  const err = new Error(
    'Host storage unavailable: IPC channel (process.send) is not available'
  ) as Error & { code: string }
  err.code = 'storage_unavailable'
  return err
}

const workerStorage = {
  async get(key: string) {
    if (!useHostStorage()) throw storageUnavailableError()
    return getIpcStorage().storage.get(key)
  },
  async set(key: string, value: unknown) {
    if (!useHostStorage()) throw storageUnavailableError()
    await getIpcStorage().storage.set(key, value)
  }
}

// ---------------------------------------------------------------------------
// Datasets: the worker follows the translation selected in the reader and
// reads the bundled JSON on demand, keeping only the loaded ones in memory.
// ---------------------------------------------------------------------------

let toolsPromise: Promise<{ execute: (toolName: string, args?: any) => Promise<any> }> | null = null

function getTools() {
  if (!toolsPromise) {
    // Share concurrent calls while init is pending, but do not cache a
    // rejected promise forever: the next call after a failure retries init.
    toolsPromise = initTools().catch((err) => {
      toolsPromise = null
      throw err
    })
  }
  return toolsPromise
}

async function initTools() {
  const [{ createBibleTools, ACTIVE_LANGUAGE_KEY }, languages] = await Promise.all([
    import('./lib/bible-tools.ts'),
    import('./src/services/bible-languages.ts')
  ])

  const datasets = new Map<string, any[]>()
  let activeId: any = languages.DEFAULT_BIBLE_LANGUAGE_ID

  // Works both from the source root (runtime.ts) and from the packaged
  // dist/runtime.js bundle, where assets live one level up.
  function resolveAssetPath(...segments: string[]): string {
    const direct = path.join(runtimeDir, ...segments)
    if (fs.existsSync(direct)) return direct
    return path.join(runtimeDir, '..', ...segments)
  }

  function readDataset(id: string): any[] {
    const meta = languages.BIBLE_LANGUAGES.find((lang: any) => lang.id === id)
    if (!meta) throw new Error(`Unknown Bible language: ${String(id)}`)
    const cached = datasets.get(id)
    if (cached) return cached
    const datasetPath = resolveAssetPath('assets', 'bible', meta.file)
    const books = JSON.parse(fs.readFileSync(datasetPath, 'utf8'))
    if (!Array.isArray(books) || books.length !== 66) {
      throw new Error(`Invalid bundled Bible dataset for ${id}`)
    }
    datasets.set(id, books)
    return books
  }

  async function refreshActiveLanguage(): Promise<void> {
    try {
      const stored = await workerStorage.get(ACTIVE_LANGUAGE_KEY)
      if (languages.isBibleLanguageId(stored)) activeId = stored
    } catch (err: any) {
      // Keep the last known language when storage is unavailable.
      console.warn(
        '[runtime:momai-biblia-sagrada] Failed to refresh active language, keeping last known:',
        err?.message || err
      )
    }
  }

  async function readTranslation() {
    await refreshActiveLanguage()
    return languages.getBibleLanguage(activeId)
  }

  return createBibleTools({
    getBooks: async () => {
      await refreshActiveLanguage()
      return readDataset(activeId)
    },
    getTranslation: async () => {
      const meta = await readTranslation()
      return { id: meta.id, name: meta.translationName, short: meta.translationShort }
    },
    storage: workerStorage,
    emit: (eventType: string, data: Record<string, unknown>) => {
      safeSend({ type: 'event', eventType, data })
    },
    isValidLanguage: languages.isBibleLanguageId
  })
}

// Periodic heartbeat to the Node Core health monitor. Unref keeps the timer
// from holding the process on its own; the IPC channel keeps it alive.
const heartbeat = setInterval(() => {
  safeSend({ type: 'heartbeat', timestamp: Date.now() })
}, 30000)
if (typeof heartbeat.unref === 'function') heartbeat.unref()

// Immediately emit ready to the host manager
safeSend({ type: 'ready' })

process.on('message', async (msg: any) => {
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'storage-response') {
    try {
      storageResponseListener?.(msg)
    } catch (err: any) {
      console.error(
        '[runtime:momai-biblia-sagrada] storage-response handler error:',
        err?.message || err
      )
    }
    return
  }
  if (msg.type === 'execute') {
    const { requestId } = msg
    const source = msg.payload || msg
    const { toolName, args } = source || {}
    try {
      const loadedTools = await getTools()
      const result = await loadedTools.execute(toolName, args)
      safeSend({ type: 'response', requestId, result })
    } catch (err: any) {
      safeSend({
        type: 'response',
        requestId,
        result: { ok: false, error: err?.message || String(err) }
      })
    }
  } else if (msg.type === 'shutdown') {
    process.exit(0)
  }
})

process.on('disconnect', () => {
  process.exit(0)
})

export function execute(toolName: string, args?: any) {
  return getTools().then((tools) => tools.execute(toolName, args))
}
