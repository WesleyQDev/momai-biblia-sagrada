// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'
import { useBibleLanguage } from '../src/services/useBibleLanguage'
import { bibleData } from '../src/services/bible-data'
import { harpaData } from '../src/services/harpa-data'
import { bibleStorage } from '../src/services/storage'
import {
  BIBLE_LANGUAGE_EVENT,
  type BibleLanguageId
} from '../src/services/bible-languages'

afterEach(async () => {
  cleanup()
  await harpaData.loadHarpaLanguage('pt-BR').catch(() => undefined)
  if (bibleData.getActiveLanguageId() !== 'pt-BR') {
    await bibleData.loadBibleLanguage('pt-BR')
  }
  bibleStorage.setBibleLanguageId('pt-BR')
})

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

describe('useBibleLanguage', () => {
  it('changeLanguage applies Bible and Harpa, persists and returns true', async () => {
    const { result, unmount } = renderHook(() => useBibleLanguage())
    await flush()

    let ok = false
    await act(async () => {
      ok = await result.current.changeLanguage('es')
    })

    expect(ok).toBe(true)
    expect(bibleData.getActiveLanguageId()).toBe('es')
    expect(harpaData.getActiveLanguageId()).toBe('es')
    expect(bibleStorage.getBibleLanguageId()).toBe('es')
    expect(result.current.languageId).toBe('es')
    unmount()
  })

  it('changeLanguage returns false for an unknown language and keeps the active state', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result, unmount } = renderHook(() => useBibleLanguage())
    await flush()
    expect(bibleData.getActiveLanguageId()).toBe('pt-BR')

    let ok = true
    await act(async () => {
      ok = await result.current.changeLanguage('xx' as BibleLanguageId)
    })

    expect(ok).toBe(false)
    expect(bibleData.getActiveLanguageId()).toBe('pt-BR')
    expect(harpaData.getActiveLanguageId()).toBe('pt-BR')
    expect(bibleStorage.getBibleLanguageId()).toBe('pt-BR')
    errorSpy.mockRestore()
    unmount()
  })

  it('announces a successful change over the DOM event', async () => {
    const { result, unmount } = renderHook(() => useBibleLanguage())
    await flush()

    const announced: unknown[] = []
    const listener = (e: Event) => announced.push((e as CustomEvent).detail)
    window.addEventListener(BIBLE_LANGUAGE_EVENT, listener)
    try {
      await act(async () => {
        await result.current.changeLanguage('fr')
      })
    } finally {
      window.removeEventListener(BIBLE_LANGUAGE_EVENT, listener)
    }

    expect(announced).toContain('fr')
    unmount()
  })

  it('does not load again when a second instance mounts on the already active language', async () => {
    const loadSpy = vi.spyOn(bibleData, 'loadBibleLanguage')
    const first = renderHook(() => useBibleLanguage())
    const second = renderHook(() => useBibleLanguage())
    await flush()

    expect(loadSpy).not.toHaveBeenCalled()
    loadSpy.mockRestore()
    first.unmount()
    second.unmount()
  })

  it('unregisters its language listener on unmount', async () => {
    const { unmount } = renderHook(() => useBibleLanguage())
    await flush()
    unmount()

    await act(async () => {
      window.dispatchEvent(new CustomEvent(BIBLE_LANGUAGE_EVENT, { detail: 'de' }))
    })
    await flush()

    expect(bibleData.getActiveLanguageId()).toBe('pt-BR')
  })
})
