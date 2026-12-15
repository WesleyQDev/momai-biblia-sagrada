// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import BibleTrackerWidget from '../src/widgets/tracker'
import { getOverallPercent, getTrackerBookCounts } from '../src/widgets/tracker/helpers'
import { bibleData } from '../src/services/bible-data'
import { bibleStorage } from '../src/services/storage'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
})

describe('tracker derived counts', () => {
  it('derives book and chapter totals from the dataset instead of hardcoded numbers', () => {
    const books = bibleData.getAllBooks()
    const counts = getTrackerBookCounts(books)

    expect(counts.all).toBe(books.length)
    expect(counts.at + counts.nt).toBe(counts.all)
    expect(counts.totalChapters).toBe(books.reduce((sum, b) => sum + b.totalChapters, 0))
    expect(counts.totalChapters).toBeGreaterThan(0)
    expect(getOverallPercent(counts.totalChapters, counts.totalChapters)).toBe(100)
    expect(getOverallPercent(0, counts.totalChapters)).toBe(0)
    expect(getOverallPercent(10, 0)).toBe(0)
  })

  it('shows dataset-derived counts in the book selector tabs', () => {
    const books = bibleData.getAllBooks()
    const counts = getTrackerBookCounts(books)
    render(<BibleTrackerWidget />)

    fireEvent.click(screen.getByTitle('Selecionar livro da Bíblia'))
    expect(screen.getByText(`Todos (${counts.all})`)).toBeTruthy()
    expect(screen.getByText(`Velho Testamento (${counts.at})`)).toBeTruthy()
    expect(screen.getByText(new RegExp(`Novo testamento \\(${counts.nt}\\)`, 'i'))).toBeTruthy()
  })
})

describe('tracker book list semantics', () => {
  it('does not claim listbox semantics for the dialog-style book selector', () => {
    render(<BibleTrackerWidget />)
    const bookBtn = screen.getByTitle('Selecionar livro da Bíblia') as HTMLButtonElement

    expect(bookBtn.getAttribute('aria-haspopup')).not.toBe('listbox')
    expect(bookBtn.getAttribute('aria-haspopup')).toBe('dialog')
    expect(bookBtn.getAttribute('aria-expanded')).toBe('false')
    const controlsId = bookBtn.getAttribute('aria-controls')
    expect(controlsId).toBeTruthy()

    fireEvent.click(bookBtn)
    expect(bookBtn.getAttribute('aria-expanded')).toBe('true')
    const dialog = screen.getByRole('dialog', { name: 'Selecionar Livro' })
    expect(dialog.id).toBe(controlsId)
    expect(dialog.querySelector('[role="listbox"]')).toBeNull()

    // Book entries are real buttons, and titles carry no hardcoded "cap" suffix.
    const genesisBtn = screen.getByText('Gênesis').closest('button') as HTMLButtonElement
    expect(genesisBtn).toBeTruthy()
    expect(genesisBtn.tagName).toBe('BUTTON')
    expect(genesisBtn.className).toContain('focus-visible:ring-2')
    expect(genesisBtn.title || '').not.toMatch(/\bcap\b/)
    const genesis = booksGenesis()
    expect(genesisBtn.title).toBe(`Gênesis (${genesis})`)
  })

  it('restores focus to the book button when the selector closes with Escape', () => {
    render(<BibleTrackerWidget />)
    const bookBtn = screen.getByTitle('Selecionar livro da Bíblia') as HTMLButtonElement
    bookBtn.focus()
    fireEvent.click(bookBtn)
    expect(screen.getByRole('dialog', { name: 'Selecionar Livro' })).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Selecionar Livro' })).toBeNull()
    expect(document.activeElement).toBe(bookBtn)
  })
})

function booksGenesis(): number {
  const genesis = bibleData.getAllBooks().find((b) => b.id === 1)
  return genesis ? genesis.totalChapters : 0
}

describe('tracker modal focus and cleanup', () => {
  it('moves focus into the confirm modal and restores it to the trigger on close', () => {
    render(<BibleTrackerWidget />)
    const markBtn = screen.getByText('Marcar como lido').closest('button') as HTMLButtonElement
    expect(markBtn).toBeTruthy()
    markBtn.focus()

    fireEvent.click(markBtn)
    const closeBtn = screen.getByRole('button', { name: 'Fechar' })
    expect(document.activeElement).toBe(closeBtn)

    fireEvent.click(screen.getByText('Cancelar'))
    expect(screen.queryByText(/Deseja marcar/)).toBeNull()
    expect(document.activeElement).toBe(markBtn)
    expect(bibleStorage.getDailyTracker().completedToday).toBe(0)
  })

  it('removes global listeners on unmount so late events are inert', () => {
    const { unmount } = render(<BibleTrackerWidget />)
    fireEvent.click(screen.getByTitle('Selecionar livro da Bíblia'))
    expect(screen.getByText(/Todos \(\d+\)/)).toBeTruthy()

    unmount()
    // Listeners are gone: dispatching Escape / storage events after unmount
    // must not throw or mutate storage.
    expect(() => {
      fireEvent.keyDown(window, { key: 'Escape' })
      window.dispatchEvent(new Event('storage'))
    }).not.toThrow()
    expect(bibleStorage.getDailyTracker().completedToday).toBe(0)
  })
})
