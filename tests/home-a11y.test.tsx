// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import { HomeView } from '../src/components/HomeView'
import { VerseCard } from '../src/components/VerseCard'
import type { ReadingProgress } from '../src/types/reading'
import type { BibleVerse } from '../src/types/bible'

const lastReading: ReadingProgress = {
  bookId: 43,
  bookName: 'João',
  bookAbbrev: 'jo',
  testament: 'NT',
  chapter: 1,
  verse: 1,
  updatedAt: Date.now()
}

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

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function renderHome(onNavigateToHymn = vi.fn(), onNavigateToPassage = vi.fn()) {
  const utils = render(
    <HomeView
      onNavigateToPassage={onNavigateToPassage}
      onOpenBookmarks={() => {}}
      onOpenHarpa={() => {}}
      onNavigateToHymn={onNavigateToHymn}
      lastReading={lastReading}
    />
  )
  return { ...utils, onNavigateToHymn, onNavigateToPassage }
}

describe('Home search accessibility', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('exposes a labelled search trigger, dialog and input', () => {
    const { container } = renderHome()
    const trigger = container.querySelector('button[aria-label="Buscar na Bíblia e Harpa"]') as HTMLButtonElement
    expect(trigger).toBeTruthy()
    expect(trigger.className).toContain('focus-visible:ring-2')

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Buscar na Bíblia e Harpa' })).toBeTruthy()
    const input = screen.getByLabelText('Buscar na Bíblia e Harpa', { selector: 'input' }) as HTMLInputElement
    expect(input).toBeTruthy()
    expect(input.id).toBeTruthy()
  })

  it('renders search results as real buttons that activate exactly once', () => {
    const { container, onNavigateToHymn } = renderHome()
    const trigger = container.querySelector('button[aria-label="Buscar na Bíblia e Harpa"]') as HTMLButtonElement
    fireEvent.click(trigger)

    const input = screen.getByPlaceholderText(/Ex: João 3:16, Hino 545/i)
    fireEvent.change(input, { target: { value: '545' } })
    act(() => {
      vi.advanceTimersByTime(300)
    })

    const result = screen.getByText(/Porque Ele Vive/i).closest('button') as HTMLButtonElement
    expect(result).toBeTruthy()
    expect(result.tagName).toBe('BUTTON')
    expect(result.type).toBe('button')
    expect(result.tabIndex).toBe(0)
    expect(result.className).toContain('focus-visible:ring-2')
    // No nested interactive elements inside the result button.
    expect(result.querySelector('button')).toBeNull()

    fireEvent.click(result)
    expect(onNavigateToHymn).toHaveBeenCalledTimes(1)
    expect(onNavigateToHymn).toHaveBeenCalledWith(545)
  })

  it('restores focus to the trigger when the search dialog closes with Escape', () => {
    const { container } = renderHome()
    const trigger = container.querySelector('button[aria-label="Buscar na Bíblia e Harpa"]') as HTMLButtonElement
    fireEvent.click(trigger)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    const input = screen.getByPlaceholderText(/Ex: João 3:16, Hino 545/i) as HTMLElement
    expect(document.activeElement).toBe(input)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByPlaceholderText(/Ex: João 3:16, Hino 545/i)).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('cancels the pending focus timer on unmount instead of focusing after unmount', () => {
    const { container, unmount } = renderHome()
    const trigger = container.querySelector('button[aria-label="Buscar na Bíblia e Harpa"]') as HTMLButtonElement
    fireEvent.click(trigger)

    const input = screen.getByPlaceholderText(/Ex: João 3:16, Hino 545/i) as HTMLInputElement
    const focusSpy = vi.spyOn(input, 'focus')
    unmount()
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(focusSpy).not.toHaveBeenCalled()
  })
})

describe('VerseCard accessibility', () => {
  it('uses a real button for navigation with sibling refresh/share buttons', () => {
    const onNavigate = vi.fn()
    const onRefresh = vi.fn()
    const { container } = render(
      <VerseCard verse={mockVerse} onNavigate={onNavigate} onRefresh={onRefresh} />
    )

    const navigateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes(mockVerse.text)
    ) as HTMLButtonElement
    expect(navigateBtn).toBeTruthy()
    expect(navigateBtn.tagName).toBe('BUTTON')
    expect(navigateBtn.type).toBe('button')
    expect(navigateBtn.tabIndex).toBe(0)
    expect(navigateBtn.className).toContain('focus-visible:ring-2')
    // Refresh/share are siblings, never nested inside the navigate button.
    expect(navigateBtn.querySelector('button')).toBeNull()

    const refreshBtn = container.querySelector('button[aria-label="Sortear outro versículo"]') as HTMLButtonElement
    const shareBtn = container.querySelector('button[aria-label="Compartilhar versículo"]') as HTMLButtonElement
    expect(refreshBtn).toBeTruthy()
    expect(shareBtn).toBeTruthy()
    expect(navigateBtn.contains(refreshBtn)).toBe(false)
    expect(navigateBtn.contains(shareBtn)).toBe(false)
    expect(refreshBtn.className).toContain('focus-visible:ring-2')
    expect(shareBtn.className).toContain('focus-visible:ring-2')

    // Native button: Enter/Space dispatch a click from the browser, and
    // there is no extra key handler that would double-trigger navigation.
    fireEvent.keyDown(navigateBtn, { key: 'Enter' })
    expect(onNavigate).not.toHaveBeenCalled()

    fireEvent.click(navigateBtn)
    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith(mockVerse)
  })
})
