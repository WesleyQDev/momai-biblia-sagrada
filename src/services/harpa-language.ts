import type { BibleLanguageId } from './bible-languages'

type HarpaLanguageLoader = (id: BibleLanguageId) => Promise<void>

let registeredLoader: HarpaLanguageLoader | null = null
let inFlight: { id: BibleLanguageId; promise: Promise<void> } | null = null

/**
 * Called by harpa-data when it loads. Letting callers apply a language
 * synchronously once the hymnal is present keeps the reader/labels instant,
 * while the first use in a bundle without the Harpa still lazily imports it.
 * The registration lives for the whole bundle lifetime (the harpa-data
 * module itself is never unloaded), so there is nothing to unregister.
 */
export function registerHarpaLanguageLoader(loader: HarpaLanguageLoader): void {
  registeredLoader = loader
}

export function loadHarpaLanguageDeferred(id: BibleLanguageId): Promise<void> {
  // Several hooks can ask for the same language in the same tick (page,
  // book and menu mounting together). Share one load instead of starting
  // parallel imports/overlay loads for the same target.
  if (inFlight?.id === id) return inFlight.promise

  const promise = (async (): Promise<void> => {
    if (registeredLoader) return registeredLoader(id)
    const mod = await import('./harpa-data')
    registeredLoader = mod.harpaData.loadHarpaLanguage.bind(mod.harpaData)
    return registeredLoader(id)
  })()

  inFlight = { id, promise }
  const clearIfCurrent = () => {
    if (inFlight?.promise === promise) inFlight = null
  }
  // Attached before callers await, so a retry after failure always starts
  // a fresh load.
  promise.then(clearIfCurrent, clearIfCurrent)
  return promise
}
