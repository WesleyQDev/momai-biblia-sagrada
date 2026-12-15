// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

const languageMocks = vi.hoisted(() => ({
  languageId: 'pt-BR' as const,
  changeLanguage: vi.fn()
}))

vi.mock('../src/services/useBibleLanguage', () => ({
  useBibleLanguage: () => ({
    languageId: languageMocks.languageId,
    datasetVersion: 0,
    changeLanguage: languageMocks.changeLanguage
  })
}))

import React from 'react'
import { render, fireEvent, act, screen, waitFor, cleanup } from '@testing-library/react'
import ContextMenu from '../src/components/ContextMenu'
import { BibleDrawer } from '../src/components/BibleDrawer'
import { HarpaDrawer } from '../src/components/HarpaDrawer'
import { LanguageMenu } from '../src/components/LanguageMenu'

const createdTriggers: HTMLElement[] = []
const createdRoots: HTMLElement[] = []

function makeTrigger(label = 'gatilho'): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  document.body.appendChild(button)
  createdTriggers.push(button)
  button.focus()
  return button
}

function installOverlayRoot(left = 100, top = 50, width = 800, height = 600): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  createdRoots.push(root)
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({})
  } as DOMRect)
  ;(window as unknown as { MomAISDK?: unknown }).MomAISDK = {
    ui: { overlayRoot: () => root }
  }
  return root
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  languageMocks.changeLanguage.mockReset()
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { MomAISDK?: unknown }).MomAISDK
  createdTriggers.forEach((el) => el.remove())
  createdTriggers.length = 0
  createdRoots.forEach((el) => el.remove())
  createdRoots.length = 0
  vi.restoreAllMocks()
})

describe('BibleDrawer dialog, theme tokens and focus', () => {
  function tree(isOpen: boolean, currentBookId = 43) {
    return (
      <>
        <button type="button">Abrir índice</button>
        <BibleDrawer
          isOpen={isOpen}
          onClose={onClose}
          currentBookId={currentBookId}
          currentChapter={1}
          onSelectPassage={onSelectPassage}
        />
      </>
    )
  }

  const onClose = vi.fn()
  const onSelectPassage = vi.fn()

  it('uses dialog semantics, semantic tokens, focus trap and layered Escape', async () => {
    onClose.mockClear()
    const { rerender } = render(tree(false))
    const trigger = screen.getByRole('button', { name: 'Abrir índice' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    rerender(tree(true))
    const dialog = await screen.findByRole('dialog', { name: 'Livros da Bíblia' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-labelledby')).toBe('bible-drawer-title')
    expect(dialog.contains(document.activeElement)).toBe(true)

    // Dark-theme regression: no hardcoded ink color on the card surface.
    expect(dialog.innerHTML).not.toContain('#1c1917')
    const heading = document.getElementById('bible-drawer-title')!
    expect(heading.className).toContain('text-text')

    const backdrop = dialog.parentElement!.querySelector('[aria-hidden="true"]') as HTMLElement
    expect(backdrop).toBeTruthy()

    const newTestament = screen.getByRole('button', { name: /Novo Testamento/ })
    expect(newTestament.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /Antigo Testamento/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Gênesis' }))
    const chapterDialog = await screen.findByRole('dialog', { name: 'Gênesis' })
    expect(chapterDialog.innerHTML).not.toContain('#1c1917')
    expect(chapterDialog.contains(document.activeElement)).toBe(true)
    const currentChapterButton = Array.from(chapterDialog.querySelectorAll('button')).find(
      (b) => b.textContent === '1'
    )!
    expect(currentChapterButton.className).toContain('text-text')

    // First Escape goes back to the book list and never reaches page handlers.
    const pageEscape = vi.fn()
    window.addEventListener('keydown', pageEscape)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(pageEscape).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(await screen.findByRole('dialog', { name: 'Livros da Bíblia' })).toBeTruthy()
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)

    // Second Escape closes the drawer, still without page fallthrough.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    window.removeEventListener('keydown', pageEscape)
    expect(pageEscape).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(2)

    rerender(tree(false))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })

  it('resets selectedBook and activeTestament on reopen, synced to currentBookId', async () => {
    onClose.mockClear()
    const { rerender } = render(tree(false, 43))
    rerender(tree(true, 43))
    await screen.findByRole('dialog', { name: 'Livros da Bíblia' })

    fireEvent.click(screen.getByRole('button', { name: /Antigo Testamento/ }))
    expect(screen.getByRole('button', { name: /Antigo Testamento/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Gênesis' }))
    await screen.findByRole('dialog', { name: 'Gênesis' })

    rerender(tree(false, 43))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // Reopen while reading Genesis: back to the list, on the OT tab.
    rerender(tree(true, 1))
    await screen.findByRole('dialog', { name: 'Livros da Bíblia' })
    expect(screen.getByRole('button', { name: /Antigo Testamento/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Novo Testamento/ }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Gênesis' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Selecione o capítulo:' })).toBeNull()
  })
})

describe('HarpaDrawer dialog semantics', () => {
  const onClose = vi.fn()
  const onSelectHymn = vi.fn()

  function tree(isOpen: boolean) {
    return (
      <>
        <button type="button">Abrir harpa</button>
        <HarpaDrawer
          isOpen={isOpen}
          onClose={onClose}
          currentHymn={1}
          favoriteNumbers={new Set([1])}
          onSelectHymn={onSelectHymn}
        />
      </>
    )
  }

  it('labels search and icon buttons, exposes pressed filters and traps focus', async () => {
    onClose.mockClear()
    const { rerender } = render(tree(false))
    const trigger = screen.getByRole('button', { name: 'Abrir harpa' })
    trigger.focus()

    rerender(tree(true))
    const dialog = await screen.findByRole('dialog', { name: 'Índice da Harpa Cristã' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.innerHTML).not.toContain('#d97706')
    expect(dialog.innerHTML).toContain('bg-warning')

    const searchInput = screen.getByLabelText(/Ex: 545/)
    expect(document.activeElement).toBe(searchInput)

    const favorites = screen.getByRole('button', { name: 'Favoritos' })
    expect(favorites.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(favorites)
    expect(favorites.getAttribute('aria-pressed')).toBe('true')
    const current = dialog.querySelector('button[aria-current="true"]')
    expect(current?.textContent).toContain('1')

    fireEvent.click(screen.getByRole('button', { name: 'Todos os hinos' }))
    await act(async () => {
      fireEvent.change(searchInput, { target: { value: '545' } })
    })
    expect(dialog.textContent).toContain('545')
    const clearButton = searchInput.parentElement!.querySelector('button') as HTMLButtonElement
    expect(clearButton).toBeTruthy()
    expect(clearButton.getAttribute('aria-label')).toBeTruthy()
    fireEvent.click(clearButton)
    expect((searchInput as HTMLInputElement).value).toBe('')

    const pageEscape = vi.fn()
    window.addEventListener('keydown', pageEscape)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    window.removeEventListener('keydown', pageEscape)
    expect(pageEscape).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(tree(false))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })
})

describe('ContextMenu inside the host overlay root', () => {
  it('positions relative to the overlay root and clamps to its bounds', async () => {
    const root = installOverlayRoot(100, 50, 800, 600)
    const onClose = vi.fn()
    const items = [
      { label: 'Copiar', emoji: '⭐', onClick: vi.fn() },
      { label: 'Compartilhar', icon: <span>share</span>, onClick: vi.fn() }
    ]
    const { rerender } = render(
      <ContextMenu x={200} y={150} items={items} onClose={onClose} />
    )

    const menu = (await waitFor(() =>
      document.querySelector('[role="menu"]')
    )) as HTMLElement
    expect(menu).toBeTruthy()
    expect(root.contains(menu)).toBe(true)
    expect(menu.parentElement).toBe(root)
    expect(menu.className).toContain('absolute')
    expect(menu.className).not.toContain('fixed')
    expect(menu.style.left).toBe('100px')
    expect(menu.style.top).toBe('100px')

    rerender(<ContextMenu x={10000} y={10000} items={items} onClose={onClose} />)
    await waitFor(() => expect(menu.style.left).toBe('792px'))
    expect(menu.style.top).toBe('592px')
  })

  it('delegates plain items to sdk.ui.showContextMenu and syncs onClose', async () => {
    const showContextMenu = vi.fn()
    ;(window as unknown as { MomAISDK?: unknown }).MomAISDK = {
      ui: { overlayRoot: () => null, showContextMenu }
    }
    const onClose = vi.fn()
    const copy = vi.fn()
    render(
      <ContextMenu
        x={120}
        y={80}
        onClose={onClose}
        items={[
          { label: 'Copiar', shortcut: 'Ctrl+C', onClick: copy },
          { label: 'Remover', danger: true, disabled: true, onClick: vi.fn() }
        ]}
      />
    )

    await waitFor(() => expect(showContextMenu).toHaveBeenCalledTimes(1))
    const options = showContextMenu.mock.calls[0][0]
    expect(options.x).toBe(120)
    expect(options.y).toBe(80)
    expect(options.items).toHaveLength(2)
    expect(options.items[0]).toMatchObject({ label: 'Copiar', shortcut: 'Ctrl+C' })
    expect(options.items[1]).toMatchObject({ label: 'Remover', danger: true, disabled: true })
    expect(options.items[0].icon).toBeUndefined()
    options.items[0].onClick()
    expect(copy).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('supports arrow/Home/End navigation, skips disabled and returns focus', async () => {
    const trigger = makeTrigger()
    const onClose = vi.fn()
    const items = [
      { label: 'Alpha', onClick: vi.fn() },
      { label: 'Beta', disabled: true, onClick: vi.fn() },
      { label: 'Gamma', onClick: vi.fn() },
      { label: 'Delta', onClick: vi.fn() }
    ]
    const { unmount } = render(<ContextMenu x={10} y={10} items={items} onClose={onClose} />)

    const disabledItem = screen.getByText('Beta').closest('[role="menuitem"]')!
    expect(disabledItem.getAttribute('aria-disabled')).toBe('true')

    const focusedText = () => document.activeElement?.textContent ?? ''
    await waitFor(() => expect(focusedText()).toContain('Alpha'))

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(focusedText()).toContain('Gamma')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(focusedText()).toContain('Delta')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(focusedText()).toContain('Alpha')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(focusedText()).toContain('Delta')
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(focusedText()).toContain('Alpha')
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(focusedText()).toContain('Delta')

    const pageEscape = vi.fn()
    window.addEventListener('keydown', pageEscape)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    window.removeEventListener('keydown', pageEscape)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(pageEscape).not.toHaveBeenCalled()

    unmount()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on outside press and Tab; item click runs onClick before onClose', () => {
    const order: string[] = []
    const onClose = vi.fn(() => order.push('close'))
    const onGamma = vi.fn(() => order.push('click'))
    render(
      <ContextMenu
        x={10}
        y={10}
        onClose={onClose}
        items={[
          { label: 'Alpha', onClick: vi.fn() },
          { label: 'Gamma', onClick: onGamma }
        ]}
      />
    )

    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)

    order.length = 0
    fireEvent.click(screen.getByText('Gamma'))
    expect(onGamma).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['click', 'close'])

    order.length = 0
    const item = screen.getByText('Alpha').closest('button')!
    item.focus()
    fireEvent.keyDown(item, { key: 'Tab' })
    expect(order).toEqual(['close'])
  })
})

describe('LanguageMenu loading, error and keyboard support', () => {
  it('opens focused on the current language and navigates with arrows', async () => {
    render(<LanguageMenu />)
    const trigger = screen.getByRole('button', { name: 'Idiomas' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(trigger)
    const menu = await screen.findByRole('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement?.textContent).toContain('Português')

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('English')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toContain('Español')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement?.textContent).toContain('English')
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement?.textContent).toContain('Italiano')
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement?.textContent).toContain('Português')

    const pageEscape = vi.fn()
    window.addEventListener('keydown', pageEscape)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    window.removeEventListener('keydown', pageEscape)
    expect(pageEscape).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(menu).toBeTruthy()
    expect(document.activeElement).toBe(trigger)
  })

  it('shows loading state while changing and an error when the load fails', async () => {
    const pending = deferred<boolean>()
    languageMocks.changeLanguage.mockImplementationOnce(() => pending.promise)
    render(<LanguageMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Idiomas' }))
    await screen.findByRole('menu')

    fireEvent.click(screen.getByText('English'))
    expect(await screen.findByText(/Carregando tradução/)).toBeTruthy()
    const menu = screen.getByRole('menu')
    expect(menu.getAttribute('aria-busy')).toBe('true')
    const englishButton = screen.getByText('English').closest('button')! as HTMLButtonElement
    expect(englishButton.disabled).toBe(true)

    await act(async () => {
      pending.resolve(false)
    })

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText(/Não foi possível carregar/).textContent).toContain(
      'Não foi possível carregar'
    )
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(englishButton.disabled).toBe(false)
    expect(document.activeElement).toBe(englishButton)
  })

  it('shows the error state when changeLanguage rejects', async () => {
    languageMocks.changeLanguage.mockRejectedValueOnce(new Error('load failed'))
    render(<LanguageMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Idiomas' }))
    await screen.findByRole('menu')

    fireEvent.click(screen.getByText('Deutsch'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('closes on success and returns focus to the trigger', async () => {
    languageMocks.changeLanguage.mockResolvedValueOnce(true)
    render(<LanguageMenu />)
    const trigger = screen.getByRole('button', { name: 'Idiomas' })
    fireEvent.click(trigger)
    await screen.findByRole('menu')

    fireEvent.click(screen.getByText('Español'))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(languageMocks.changeLanguage).toHaveBeenCalledWith('es')
    expect(document.activeElement).toBe(trigger)
  })
})
