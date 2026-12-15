// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, act, within, cleanup } from '@testing-library/react'
import { BiblePage } from '../src/page'

// No vitest globals in this project, so RTL auto-cleanup is off: unmount
// between tests or portaled context menus leak into the next case.
afterEach(() => {
  cleanup()
  delete (window.navigator as unknown as { clipboard?: unknown }).clipboard
  delete (document as unknown as { execCommand?: unknown }).execCommand
  document.body.innerHTML = ''
})

async function settle(ms = 140) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function mockClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText },
    configurable: true
  })
}

function clickButtonWithText(container: HTMLElement, text: string) {
  const button = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').includes(text)
  )
  expect(button, `button containing "${text}"`).toBeTruthy()
  return button!
}

async function openReading(container: HTMLElement) {
  await act(async () => {
    fireEvent.click(clickButtonWithText(container, 'Novo testamento'))
  })
  await settle()
}

async function copyFirstVerse(container: HTMLElement) {
  const verse = container.querySelector('[data-verse="1"]') as HTMLElement
  expect(verse).toBeTruthy()
  await act(async () => {
    fireEvent.contextMenu(verse, { clientX: 200, clientY: 150 })
  })
  const menu = document.querySelector('[role="menu"]') as HTMLElement
  expect(menu).toBeTruthy()
  await act(async () => {
    fireEvent.click(within(menu).getByText('Copiar'))
  })
  await settle(40)
}

describe('Bible page copy feedback', () => {
  it('announces a successful verse copy in an aria-live status and copies the share text', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)

    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)
    await copyFirstVerse(container)

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0][0] as string
    expect(copied).toContain('"')
    expect(copied).toContain('1:1 - Almeida)')

    const feedback = container.querySelector('[data-copy-feedback]')
    expect(feedback).toBeTruthy()
    expect(feedback!.getAttribute('data-copy-feedback')).toBe('success')
    expect(feedback!.getAttribute('role')).toBe('status')
    expect(feedback!.getAttribute('aria-live')).toBe('polite')
    expect(feedback!.textContent).toBe('Copiado!')
  })

  it('announces a localized error when the clipboard rejects and the fallback fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'))
    mockClipboard(writeText)
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn().mockReturnValue(false),
      configurable: true
    })

    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)
    await copyFirstVerse(container)

    expect(writeText).toHaveBeenCalledTimes(1)
    const feedback = container.querySelector('[data-copy-feedback]')
    expect(feedback).toBeTruthy()
    expect(feedback!.getAttribute('data-copy-feedback')).toBe('error')
    expect(feedback!.textContent).toBe('Não foi possível copiar. Tente novamente.')
    expect(feedback!.textContent).not.toBe('Copiado!')
  })

  it('announces a successful hymn copy with the hymn share text', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    mockClipboard(writeText)

    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await act(async () => {
      fireEvent.click(clickButtonWithText(container, 'Harpa Cristã'))
    })
    await settle()

    const stanza = Array.from(container.querySelectorAll('div.break-inside-avoid')).find((el) =>
      el.textContent?.includes('Deus prometeu com certeza')
    ) as HTMLElement | undefined
    expect(stanza).toBeTruthy()
    await act(async () => {
      fireEvent.contextMenu(stanza!, { clientX: 200, clientY: 150 })
    })
    const menu = document.querySelector('[role="menu"]') as HTMLElement
    expect(menu).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(menu).getByText('Copiar'))
    })
    await settle(40)

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0][0] as string
    expect(copied).toContain('Hino 1 - Chuvas de Graça')
    expect(copied).toContain('1. Deus prometeu com certeza')
    expect(copied).toContain('Coro:')

    const feedback = container.querySelector('[data-copy-feedback]')
    expect(feedback).toBeTruthy()
    expect(feedback!.getAttribute('role')).toBe('status')
    expect(feedback!.textContent).toBe('Copiado!')
  })
})
