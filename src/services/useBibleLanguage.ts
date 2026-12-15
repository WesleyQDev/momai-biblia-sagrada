import { useCallback, useEffect, useState } from 'react'
import { bibleData } from './bible-data'
import { bibleStorage } from './storage'
import { loadHarpaLanguageDeferred } from './harpa-language'
import {
  BIBLE_LANGUAGE_EVENT,
  isBibleLanguageId,
  notifyBibleLanguageChanged,
  type BibleLanguageId
} from './bible-languages'

/**
 * Serializes every Bible+Harpa language switch in this bundle. The page and
 * each book can mount this hook at overlapping times, and the DOM event
 * below can reach several instances at once: without the queue they would
 * start parallel loads for the same target, and a queued switch re-checks
 * the active language so follow-up requests for an already applied target
 * skip the dataset load entirely.
 */
let languageSyncChain: Promise<void> = Promise.resolve()

function syncBibleAndHarpaLanguage(id: BibleLanguageId): Promise<void> {
  const task = languageSyncChain.then(async () => {
    if (bibleData.getActiveLanguageId() !== id) {
      await bibleData.loadBibleLanguage(id)
    }
    await loadHarpaLanguageDeferred(id)
  })
  // The chain itself never rejects, so one failed switch cannot stall the
  // next one; the caller still receives the original rejection via `task`.
  languageSyncChain = task.catch(() => undefined)
  return task
}

export function useBibleLanguage() {
  const [languageId, setLanguageId] = useState<BibleLanguageId>(() =>
    bibleData.getActiveLanguageId()
  )
  const [datasetVersion, setDatasetVersion] = useState<number>(() =>
    bibleData.getDatasetVersion()
  )

  useEffect(() => {
    const unsubscribe = bibleData.subscribe(() => {
      setLanguageId(bibleData.getActiveLanguageId())
      setDatasetVersion(bibleData.getDatasetVersion())
    })

    // The page, the widget and the drawers are separate bundles, so each one
    // has its own dataset module. The DOM event keeps every mounted instance
    // on the language the user picked.
    const handleLanguageEvent = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (!isBibleLanguageId(detail)) return
      void syncBibleAndHarpaLanguage(detail).catch((err) => {
        console.error('[biblia] Failed to follow Bible language change:', err)
      })
    }
    window.addEventListener(BIBLE_LANGUAGE_EVENT, handleLanguageEvent)

    const preferred = bibleStorage.getBibleLanguageId() ?? bibleData.getActiveLanguageId()
    const hadToMove = preferred !== bibleData.getActiveLanguageId()
    void syncBibleAndHarpaLanguage(preferred)
      .then(() => {
        // Only announce a restore that actually applied, and only when this
        // bundle had to move: already-active mounts just sync the Harpa.
        if (hadToMove && bibleData.getActiveLanguageId() === preferred) {
          notifyBibleLanguageChanged(preferred)
        }
      })
      .catch((err) => {
        console.error('[biblia] Failed to restore Bible language:', err)
      })

    return () => {
      unsubscribe()
      window.removeEventListener(BIBLE_LANGUAGE_EVENT, handleLanguageEvent)
    }
  }, [])

  const changeLanguage = useCallback(async (id: BibleLanguageId): Promise<boolean> => {
    const previousId = bibleData.getActiveLanguageId()
    if (
      id === previousId &&
      id === (bibleStorage.getBibleLanguageId() ?? previousId)
    )
      return true
    try {
      await syncBibleAndHarpaLanguage(id)
      bibleStorage.setBibleLanguageId(id)
    } catch (err) {
      console.error('[biblia] Failed to load Bible language:', err)
      // If the Bible dataset already switched but the Harpa (or the storage
      // write) failed, roll back so `false` never leaves a half-switched
      // reader behind the Languages menu's back.
      if (id !== previousId && bibleData.getActiveLanguageId() === id) {
        await syncBibleAndHarpaLanguage(previousId).catch((rollbackErr) => {
          console.error('[biblia] Failed to roll back Bible language:', rollbackErr)
        })
      }
      return false
    }
    try {
      notifyBibleLanguageChanged(id)
    } catch (err) {
      // The switch itself applied locally; a failed cross-bundle announce
      // must not turn a successful change into a reported failure.
      console.warn('[biblia] Failed to announce Bible language change:', err)
    }
    return true
  }, [])

  return { languageId, datasetVersion, changeLanguage }
}
