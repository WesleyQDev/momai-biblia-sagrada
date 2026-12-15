// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { VerseCard } from '../src/components/VerseCard'
import type { BibleVerse } from '../src/types/bible'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const mockVerse: BibleVerse = {
  id: 'gn-1-1',
  bookId: 1,
  bookName: 'Gênesis',
  bookAbbrev: 'gn',
  testament: 'AT',
  chapter: 1,
  verse: 1,
  text: 'No princípio, criou Deus os céus e a terra.'
}

function navigateButton(container: HTMLElement): HTMLElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').includes(mockVerse.text)
  )
  expect(btn, 'verse navigate button').toBeTruthy()
  return btn!
}

describe('VerseCard text selection vs navigation', () => {
  it('navigates on a clean single click without text selection', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    const btn = navigateButton(container)
    fireEvent.mouseDown(btn, { clientX: 100, clientY: 100 })
    fireEvent.click(btn, { clientX: 100, clientY: 100 })

    expect(onNavigate).toHaveBeenCalledWith(mockVerse)
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('does not navigate when text is selected in the window', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'No princípio',
      isCollapsed: false
    } as unknown as Selection)

    const btn = navigateButton(container)
    fireEvent.mouseDown(btn, { clientX: 100, clientY: 100 })
    fireEvent.click(btn, { clientX: 100, clientY: 100 })

    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('does not navigate when mouse was dragged during selection', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    const btn = navigateButton(container)
    fireEvent.mouseDown(btn, { clientX: 100, clientY: 100 })
    fireEvent.click(btn, { clientX: 250, clientY: 100 })

    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('triggers refresh button without navigating', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    const button = container.querySelector(
      'button[title="Sortear outro versículo"]'
    ) as HTMLButtonElement
    fireEvent.click(button)

    expect(onRefresh).toHaveBeenCalled()
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('renders a share button at the end of the random verse', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    // Navigate (verse text) + refresh + share: three sibling buttons.
    const buttons = container.querySelectorAll('button')
    expect(buttons).toHaveLength(3)
    const shareButton = container.querySelector(
      'button[aria-label="Compartilhar versículo"]'
    ) as HTMLButtonElement
    expect(shareButton).not.toBeNull()
  })

  it('calls onShare without navigating when the share button is clicked', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const onShare = vi.fn()
    const { container } = render(
      <VerseCard
        verse={mockVerse}
        onNavigate={onNavigate}
        onRefresh={onRefresh}
        onShare={onShare}
      />
    )

    const shareButton = container.querySelector(
      'button[aria-label="Compartilhar versículo"]'
    ) as HTMLButtonElement
    fireEvent.click(shareButton)

    expect(onShare).toHaveBeenCalledWith(mockVerse)
    expect(onNavigate).not.toHaveBeenCalled()
    expect(onRefresh).not.toHaveBeenCalled()
  })
})
