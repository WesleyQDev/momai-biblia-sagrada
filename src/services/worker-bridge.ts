const BIBLE_EXTENSION_ID = 'momai-biblia-sagrada'
const COMMAND_PATH = `/extensions/${BIBLE_EXTENSION_ID}/command`

interface WorkerCommandResult {
  ok?: boolean
  error?: string
  errorCode?: string
  [key: string]: unknown
}

interface BridgeEnvelope {
  ok?: unknown
  data?: unknown
  error?: string
  errorCode?: string
}

function warnToolFailure(toolName: string, error: unknown, errorCode?: string): void {
  const message = typeof error === 'string' && error.length > 0 ? error : 'unknown error'
  if (errorCode) {
    console.warn(`[biblia:worker] ${toolName} falhou:`, message, `errorCode: ${errorCode}`)
  } else if (typeof error === 'string' && error.length > 0) {
    console.warn(`[biblia:worker] ${toolName} falhou:`, message)
  } else {
    console.warn(`[biblia:worker] ${toolName} falhou:`, error ?? message)
  }
}

function unwrapBridgeResponse<T>(toolName: string, response: unknown): T | null {
  if (!response || typeof response !== 'object') return null

  const envelope = response as BridgeEnvelope
  let data: unknown = response

  if (typeof envelope.ok === 'boolean') {
    if (envelope.ok === false) {
      warnToolFailure(toolName, envelope.error, envelope.errorCode)
      return null
    }
    if ('data' in envelope) data = envelope.data
  }

  if (!data || typeof data !== 'object') return null

  const result = data as WorkerCommandResult
  if (result.ok === false) {
    warnToolFailure(toolName, result.error, result.errorCode)
    return null
  }
  return result as T
}

type SdkApi = { post?: (path: string, body?: unknown) => Promise<unknown> }
type PreloadApi = {
  executeExtensionCommand?: (extensionId: string, payload: unknown) => Promise<unknown>
}

function getWindow(): (Window & { MomAISDK?: { api?: SdkApi }; api?: PreloadApi }) | null {
  if (typeof window === 'undefined') return null
  return window as Window & { MomAISDK?: { api?: SdkApi }; api?: PreloadApi }
}

/**
 * True when the host exposes the UI -> worker command bridge. False in unit
 * tests, in the browser preview and in older hosts; callers then keep working
 * against the local cache only.
 */
export function hasWorkerBridge(): boolean {
  const win = getWindow()
  if (!win) return false
  return Boolean(win.MomAISDK?.api?.post || win.api?.executeExtensionCommand)
}

/**
 * Runs one of the extension's declared tools inside the persistent background
 * worker (the same process the AI uses), which owns the host SQLite storage.
 * Returns null on any failure so callers can fall back to their local cache.
 */
export async function executeBibleTool<T = WorkerCommandResult>(
  toolName: string,
  args: Record<string, unknown> = {},
  timeoutMs = 8000
): Promise<T | null> {
  const win = getWindow()
  if (!win) return null

  const body = { toolName, args, timeoutMs }
  const requestPromise = (async (): Promise<unknown> => {
    if (win.MomAISDK?.api?.post) {
      return win.MomAISDK.api.post(COMMAND_PATH, body)
    }
    if (win.api?.executeExtensionCommand) {
      return win.api.executeExtensionCommand(BIBLE_EXTENSION_ID, body)
    }
    return null
  })()
  // A late rejection after a timeout must not surface as unhandled.
  void requestPromise.catch(() => undefined)

  const effectiveTimeoutMs =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 0
      ? timeoutMs
      : 8000
  const timeoutError = new Error(
    `[biblia:worker] ${toolName} timeout após ${effectiveTimeoutMs}ms`
  ) as Error & { code: string }
  timeoutError.code = 'worker_timeout'

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(timeoutError), effectiveTimeoutMs)
  })

  try {
    const response = await Promise.race([requestPromise, timeoutPromise])
    return unwrapBridgeResponse<T>(toolName, response)
  } catch (err) {
    if (err === timeoutError) {
      console.warn(`[biblia:worker] ${toolName} timeout após ${effectiveTimeoutMs}ms`)
    } else {
      console.warn(`[biblia:worker] ${toolName} indisponível:`, err)
    }
    return null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
