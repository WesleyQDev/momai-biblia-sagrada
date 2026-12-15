// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, cleanup, screen, waitFor } from '@testing-library/react'
import { BookmarksView } from '../src/components/BookmarksView'
import { bibleStorage } from '../src/services/storage'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function seedBookmark() {
  const bookmark = bibleStorage.addBookmark({
    bookId: 43,
    bookName: 'João',
    bookAbbrev: 'jo',
    testament: 'NT',
    chapter: 3,
    verse: 16,
    text: 'Porque Deus amou o mundo de tal maneira.'
  })
  if (!bookmark) throw new Error('Failed to seed bookmark')
  return bookmark
}

function renderBookmarks() {
  const onNavigateToPassage = vi.fn()
  const onNavigateToHymn = vi.fn()
  const onRemoveHymnFavorite = vi.fn()
  const utils = render(
    <BookmarksView
      onNavigateToPassage={onNavigateToPassage}
      onStartReading={() => {}}
      favoriteHymns={[500]}
      onNavigateToHymn={onNavigateToHymn}
      onRemoveHymnFavorite={onRemoveHymnFavorite}
    />
  )
  return { ...utils, onNavigateToPassage, onNavigateToHymn, onRemoveHymnFavorite }
}

describe('Bookmarks accessibility', () => {
  it('opens a bookmark through a real button and removes it through a sibling button', () => {
    const bookmark = seedBookmark()
    const { container, onNavigateToPassage } = renderBookmarks()

    const navigateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.getAttribute('aria-label') || '').includes('João 3:16')
    ) as HTMLButtonElement
    expect(navigateBtn).toBeTruthy()
    expect(navigateBtn.tagName).toBe('BUTTON')
    expect(navigateBtn.type).toBe('button')
    expect(navigateBtn.tabIndex).toBe(0)
    expect(navigateBtn.className).toContain('focus-visible:ring-2')

    const removeBtn = container.querySelector('button[aria-label="Remover marcador"]') as HTMLButtonElement
    expect(removeBtn).toBeTruthy()
    // Remove is a sibling action, never nested inside the open button.
    expect(navigateBtn.contains(removeBtn)).toBe(false)
    expect(removeBtn.contains(navigateBtn)).toBe(false)

    fireEvent.click(navigateBtn)
    expect(onNavigateToPassage).toHaveBeenCalledTimes(1)
    expect(onNavigateToPassage).toHaveBeenCalledWith(43, 3, 16)
    expect(bibleStorage.getBookmarks().map((b) => b.id)).toContain(bookmark.id)
  })

  it('removing a bookmark calls storage removal without navigating', () => {
    seedBookmark()
    const { container, onNavigateToPassage } = renderBookmarks()

    const removeBtn = container.querySelector('button[aria-label="Remover marcador"]') as HTMLButtonElement
    expect(removeBtn).toBeTruthy()
    fireEvent.click(removeBtn)

    expect(bibleStorage.getBookmarks()).toHaveLength(0)
    expect(onNavigateToPassage).not.toHaveBeenCalled()
  })

  it('announces bookmark copy success and failure in an aria-live status', async () => {
    seedBookmark()
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('clipboard denied'))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    const execCommand = vi.fn(() => false)
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand
    })

    const { container } = renderBookmarks()
    const status = container.querySelector('[role="status"]') as HTMLElement
    expect(status.getAttribute('aria-live')).toBe('polite')

    const openMenuAndCopy = () => {
      const navigateBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        (b.getAttribute('aria-label') || '').includes('João 3:16')
      )
      expect(navigateBtn).toBeTruthy()
      fireEvent.contextMenu(navigateBtn!)
      fireEvent.click(screen.getByRole('menuitem', { name: /Copiar versículo/ }))
    }

    openMenuAndCopy()
    await waitFor(() => expect(status.textContent).toContain('Copiado!'))
    expect(writeText).toHaveBeenCalledWith(
      '"Porque Deus amou o mundo de tal maneira." (João 3:16)'
    )

    openMenuAndCopy()
    await waitFor(() => expect(status.textContent).toContain('Não foi possível copiar'))
    expect(execCommand).toHaveBeenCalledWith('copy')
  })

  it('opens a favorite hymn through a button and removes it through a labelled sibling button', () => {
    const { container, onNavigateToHymn, onRemoveHymnFavorite } = renderBookmarks()

    const hymnBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('Quero ver a Jesus Cristo')
    ) as HTMLButtonElement
    expect(hymnBtn).toBeTruthy()
    expect(hymnBtn.tagName).toBe('BUTTON')
    expect(hymnBtn.tabIndex).toBe(0)
    expect(hymnBtn.className).toContain('focus-visible:ring-2')

    const removeBtn = container.querySelector(
      'button[aria-label="Remover hino dos favoritos"]'
    ) as HTMLButtonElement
    expect(removeBtn).toBeTruthy()
    expect(hymnBtn.contains(removeBtn)).toBe(false)

    fireEvent.click(removeBtn)
    expect(onRemoveHymnFavorite).toHaveBeenCalledTimes(1)
    expect(onRemoveHymnFavorite).toHaveBeenCalledWith(500)
    expect(onNavigateToHymn).not.toHaveBeenCalled()

    fireEvent.click(hymnBtn)
    expect(onNavigateToHymn).toHaveBeenCalledTimes(1)
    expect(onNavigateToHymn).toHaveBeenCalledWith(500)
  })
})
