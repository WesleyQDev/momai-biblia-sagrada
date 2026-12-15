// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, act, cleanup, renderHook } from '@testing-library/react'
import { RealisticBook } from '../src/components/RealisticBook'
import { HarpaBook } from '../src/components/HarpaBook'
import { BookStage } from '../src/components/book/BookStage'
import { useBookPageCapacity } from '../src/components/book/useBookPageCapacity'
import { bibleData } from '../src/services/bible-data'
import { bibleStorage } from '../src/services/storage'

const originalMatchMedia = typeof window !== 'undefined' ? window.matchMedia : undefined

async function settle(ms = 120) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function stubRect(el: HTMLElement, left: number, top: number) {
  const rect = {
    x: left,
    y: top,
    width: 200,
    height: 20,
    top,
    bottom: top + 20,
    left,
    right: left + 200,
    toJSON: () => ({})
  } as DOMRect
  el.getBoundingClientRect = () => rect
}

function renderBible() {
  const book = bibleData.getBookById(43)!
  return render(
    <RealisticBook
      book={book}
      chapter={1}
      bookmarkedSet={new Set()}
      onToggleBookmark={() => {}}
      onCopyVerse={() => {}}
      onNavigateChapter={() => {}}
      onOpenDrawer={() => {}}
      onBackToHome={() => {}}
    />
  )
}

function renderHarpa(hymnNumber = 1) {
  return render(
    <HarpaBook
      hymnNumber={hymnNumber}
      favoriteNumbers={new Set()}
      onNavigateHymn={() => {}}
      onToggleFavorite={() => {}}
      onCopyHymn={() => {}}
      onOpenDrawer={() => {}}
      onBackToHome={() => {}}
    />
  )
}

function renderStage(overrides: Partial<React.ComponentProps<typeof BookStage>> = {}) {
  return render(
    <BookStage
      totalSpreads={2}
      spread={0}
      onSpreadChange={() => {}}
      renderPage={() => <div />}
      homeLabel="Home"
      indexLabel="Index"
      flipHints={{
        next: 'Next page',
        nextOverflow: 'Next overflow',
        nextEnd: 'End',
        prev: 'Previous page',
        prevOverflow: 'Previous overflow',
        prevStart: 'Start'
      }}
      onBackToHome={() => {}}
      onOpenIndex={() => {}}
      {...overrides}
    />
  )
}

function bookCase(container: HTMLElement): HTMLElement {
  const stage = container.querySelector('[style*="perspective"]')
  return stage?.firstElementChild as HTMLElement
}

beforeEach(() => {
  localStorage.clear()
  bibleStorage.setTextZoom(0.95)
})

afterEach(() => {
  cleanup()
  document.querySelectorAll('[data-book-a11y-test-dialog]').forEach((el) => el.remove())
  if (originalMatchMedia) window.matchMedia = originalMatchMedia
  else delete (window as { matchMedia?: unknown }).matchMedia
})

describe('Bible and Harpa zoom: initialized from storage, persisted, drives capacity', () => {
  it('initializes the Bible zoom from bibleStorage.getTextZoom()', async () => {
    bibleStorage.setTextZoom(1.3)
    const { container } = renderBible()
    await settle()
    const pageContent = container.querySelector('[data-page-content]') as HTMLElement
    expect(pageContent).toBeTruthy()
    // 13px base verse font at 130% zoom.
    expect(parseFloat(pageContent.style.fontSize)).toBeCloseTo(16.9, 1)
  })

  it('persists Bible wheel zoom through bibleStorage.setTextZoom()', async () => {
    bibleStorage.setTextZoom(1.0)
    const { container } = renderBible()
    await settle()

    fireEvent.wheel(bookCase(container), { deltaY: -100 })
    expect(bibleStorage.getTextZoom()).toBeCloseTo(1.05)

    fireEvent.wheel(bookCase(container), { deltaY: 100 })
    expect(bibleStorage.getTextZoom()).toBeCloseTo(1.0)
  })

  it('initializes Harpa zoom from storage and fits the hymn at that zoom, persisting wheel changes', async () => {
    bibleStorage.setTextZoom(1.5)
    const { container } = renderHarpa(380)
    await settle()

    const content = container.querySelector('[data-harpa-content]') as HTMLElement
    expect(content).toBeTruthy()
    // jsdom has no stylesheet, so the computed base is its 16px default;
    // at 150% zoom the fit settles at 16 * 1.5 (zero heights fit at base).
    expect(parseFloat(content.style.fontSize)).toBeCloseTo(24, 0)

    fireEvent.wheel(bookCase(container), { deltaY: -100 })
    expect(bibleStorage.getTextZoom()).toBeCloseTo(1.55)
    expect(parseFloat(content.style.fontSize)).toBeCloseTo(24.8, 0)
  })

  it('feeds the real zoomScale into useBookPageCapacity so capacity shrinks when zooming in', async () => {
    const { result, rerender } = renderHook(
      ({ zoom }: { zoom: number }) => useBookPageCapacity(null, zoom),
      { initialProps: { zoom: 0.8 } }
    )
    await settle()
    const zoomedOut = result.current

    rerender({ zoom: 1.5 })
    await settle()
    expect(result.current).toBeLessThan(zoomedOut)
  })
})

describe('Keyboard access to verse/hymn actions', () => {
  it('makes verses focusable buttons that open the context menu on Enter, anchored to the verse rect', async () => {
    const { container } = renderBible()
    await settle()
    const verse = container.querySelector('[data-verse="1"]') as HTMLElement
    expect(verse).toBeTruthy()
    expect(verse.getAttribute('role')).toBe('button')
    expect(verse.tabIndex).toBe(0)
    expect(verse.getAttribute('aria-label')).toContain('1:1')
    expect(verse.className).toMatch(/focus-visible:ring/)

    stubRect(verse, 80, 100)
    fireEvent.keyDown(verse, { key: 'Enter' })

    const menu = document.querySelector('[role="menu"]') as HTMLElement
    expect(menu).toBeTruthy()
    expect(menu.textContent).toContain('Copiar')
    expect(menu.style.left).toBe('80px')
    expect(menu.style.top).toBe('122px')
  })

  it('opens the verse menu on Shift+F10 and Space, and still opens on right-click', async () => {
    const { container } = renderBible()
    await settle()
    const verse = container.querySelector('[data-verse="1"]') as HTMLElement
    stubRect(verse, 40, 60)

    fireEvent.keyDown(verse, { key: 'F10', shiftKey: true })
    expect(document.querySelector('[role="menu"]')).toBeTruthy()
    cleanup()

    const again = renderBible()
    await settle()
    const verse2 = again.container.querySelector('[data-verse="1"]') as HTMLElement
    stubRect(verse2, 40, 60)
    fireEvent.keyDown(verse2, { key: ' ' })
    expect(document.querySelector('[role="menu"]')).toBeTruthy()
    cleanup()

    const third = renderBible()
    await settle()
    const verse3 = third.container.querySelector('[data-verse="1"]') as HTMLElement
    fireEvent.contextMenu(verse3, { clientX: 50, clientY: 70 })
    const menu = document.querySelector('[role="menu"]') as HTMLElement
    expect(menu).toBeTruthy()
    expect(menu.style.left).toBe('50px')
  })

  it('makes hymn blocks focusable, opens their menu by keyboard, and keeps stanza numbers meaningful for readers', async () => {
    const { container } = renderHarpa(1)
    await settle()

    const content = container.querySelector('[data-harpa-content]') as HTMLElement
    expect(content).toBeTruthy()
    // No aria-label on plain (non-interactive) spans inside the hymn.
    const labelledSpans = Array.from(content.querySelectorAll('span')).filter((span) =>
      span.hasAttribute('aria-label')
    )
    expect(labelledSpans).toHaveLength(0)
    // The stanza number is exposed as real text ("Estrofe 1:") for readers.
    expect(content.textContent).toContain('Estrofe 1')

    const stanza = Array.from(
      content.querySelectorAll<HTMLElement>(':scope > div')
    ).find((el) => el.textContent?.includes('Deus prometeu com certeza'))
    expect(stanza).toBeTruthy()
    expect(stanza!.getAttribute('role')).toBe('button')
    expect(stanza!.tabIndex).toBe(0)
    expect(stanza!.className).toMatch(/focus-visible:ring/)

    stubRect(stanza!, 70, 90)
    fireEvent.keyDown(stanza!, { key: 'Enter' })
    const menu = document.querySelector('[role="menu"]') as HTMLElement
    expect(menu).toBeTruthy()
    expect(menu.textContent).toContain('Copiar')
    expect(menu.style.left).toBe('70px')
  })
})

describe('BookStage corners, arrows and lifecycle', () => {
  it('renders page corners as real labelled buttons, disabled at the bounds', async () => {
    const onSpreadChange = vi.fn()
    const { container, unmount } = renderStage({ onSpreadChange })
    const next = container.querySelector('[data-flip-direction="next"]') as HTMLButtonElement
    const prev = container.querySelector('[data-flip-direction="prev"]') as HTMLButtonElement
    expect(next.tagName).toBe('BUTTON')
    expect(next.getAttribute('aria-label')).toBe('Next page')
    expect(next.disabled).toBe(false)
    expect(prev.tagName).toBe('BUTTON')
    expect(prev.disabled).toBe(true)

    fireEvent.click(next)
    await settle(500)
    expect(onSpreadChange).toHaveBeenCalledWith(1)
    unmount()

    const atEnd = renderStage({ spread: 1, onSpreadChange: vi.fn() })
    expect(
      (atEnd.container.querySelector('[data-flip-direction="next"]') as HTMLButtonElement).disabled
    ).toBe(true)
    expect(
      (atEnd.container.querySelector('[data-flip-direction="prev"]') as HTMLButtonElement).disabled
    ).toBe(false)
  })

  it('ignores arrow keys while a dialog is open, when defaultPrevented, and from inputs', async () => {
    const onSpreadChange = vi.fn()
    const { container } = renderStage({
      totalSpreads: 3,
      spread: 1,
      onSpreadChange,
      renderPage: () => <input aria-label="Search" />
    })
    await settle()

    const dialog = document.createElement('div')
    dialog.setAttribute('data-book-a11y-test-dialog', '')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.appendChild(dialog)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    dialog.remove()

    await act(async () => {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true
      })
      event.preventDefault()
      window.dispatchEvent(event)
    })

    const input = container.querySelector('input') as HTMLElement
    fireEvent.keyDown(input, { key: 'ArrowRight' })
    fireEvent.keyDown(window, { key: 'ArrowRight', ctrlKey: true })

    await settle(500)
    expect(onSpreadChange).not.toHaveBeenCalled()

    // Unguarded arrows still turn the page.
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    await settle(500)
    expect(onSpreadChange).toHaveBeenCalledWith(2)
  })

  it('cancels pending flip timers on unmount so no spread change fires afterwards', async () => {
    const onSpreadChange = vi.fn()
    const { container, unmount } = renderStage({ onSpreadChange })
    const next = container.querySelector('[data-flip-direction="next"]') as HTMLButtonElement
    fireEvent.click(next)
    unmount()
    await settle(500)
    expect(onSpreadChange).not.toHaveBeenCalled()
    // Dragging after unmount is a no-op, not a crash.
    expect(() => {
      fireEvent.mouseMove(window, { clientX: 10, clientY: 10 })
      fireEvent.mouseUp(window)
    }).not.toThrow()
  })

  it('turns instantly without animation timers when the user prefers reduced motion', async () => {
    window.matchMedia = ((query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(() => true)
      }) as unknown as MediaQueryList) as typeof window.matchMedia

    const onSpreadChange = vi.fn()
    const { container } = renderStage({ onSpreadChange })
    const next = container.querySelector('[data-flip-direction="next"]') as HTMLButtonElement
    fireEvent.click(next)
    expect(onSpreadChange).toHaveBeenCalledWith(1)
  })
})
