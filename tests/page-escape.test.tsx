// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, fireEvent, act, cleanup } from '@testing-library/react'
import { BiblePage, shouldReturnHomeOnEscape } from '../src/page'

// No vitest globals in this project, so RTL auto-cleanup is off: unmount
// between tests or portaled overlays leak into the next case.
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

async function settle(ms = 140) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function buttonWithText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').includes(text)
  )
}

async function openReading(container: HTMLElement) {
  const button = buttonWithText(container, 'Novo testamento')
  expect(button).toBeTruthy()
  await act(async () => {
    fireEvent.click(button!)
  })
  await settle()
}

function isHome(container: HTMLElement): boolean {
  return Boolean(buttonWithText(container, 'Novo testamento'))
}

function isReading(container: HTMLElement): boolean {
  return Boolean(container.querySelector('[data-verse="1"]'))
}

describe('shouldReturnHomeOnEscape (unit)', () => {
  const base = {
    activeTab: 'reading' as const,
    isDrawerOpen: false,
    isHarpaDrawerOpen: false
  }

  it('allows Escape from a leaf target while reading', () => {
    const target = document.createElement('span')
    document.body.appendChild(target)
    expect(
      shouldReturnHomeOnEscape({ key: 'Escape', defaultPrevented: false, target }, base)
    ).toBe(true)
  })

  it('blocks Escape when a drawer is open', () => {
    const target = document.createElement('span')
    expect(
      shouldReturnHomeOnEscape({ key: 'Escape', target }, { ...base, isDrawerOpen: true })
    ).toBe(false)
    expect(
      shouldReturnHomeOnEscape({ key: 'Escape', target }, { ...base, isHarpaDrawerOpen: true })
    ).toBe(false)
  })

  it('blocks Escape when an upstream handler already prevented default', () => {
    expect(
      shouldReturnHomeOnEscape({ key: 'Escape', defaultPrevented: true }, base)
    ).toBe(false)
  })

  it('blocks Escape on home and for non-Escape keys', () => {
    expect(shouldReturnHomeOnEscape({ key: 'Escape' }, { ...base, activeTab: 'home' })).toBe(
      false
    )
    expect(shouldReturnHomeOnEscape({ key: 'Enter' }, base)).toBe(false)
  })

  it('blocks Escape from inputs, contenteditable and menus, and when a menu/dialog is open', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    expect(shouldReturnHomeOnEscape({ key: 'Escape', target: input }, base)).toBe(false)

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const inner = document.createElement('span')
    editable.appendChild(inner)
    document.body.appendChild(editable)
    expect(shouldReturnHomeOnEscape({ key: 'Escape', target: inner }, base)).toBe(false)

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    const item = document.createElement('button')
    menu.appendChild(item)
    document.body.appendChild(menu)
    expect(shouldReturnHomeOnEscape({ key: 'Escape', target: item }, base)).toBe(false)
    expect(
      shouldReturnHomeOnEscape(
        { key: 'Escape' },
        { ...base, hasOpenMenuOrDialog: true }
      )
    ).toBe(false)
  })
})

describe('Bible page Escape behaviour', () => {
  it('returns home from reading on Escape', async () => {
    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)
    expect(isReading(container)).toBe(true)

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    await settle(40)
    expect(isHome(container)).toBe(true)
  })

  it('does not go home when Escape is owned by an input', async () => {
    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)

    const input = document.createElement('input')
    document.body.appendChild(input)
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Escape' })
    })
    await settle(40)
    expect(isReading(container)).toBe(true)
    input.remove()
  })

  it('does not go home when an upstream handler prevented default', async () => {
    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)

    const preventer = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault()
    }
    window.addEventListener('keydown', preventer, true)
    try {
      await act(async () => {
        fireEvent.keyDown(window, { key: 'Escape' })
      })
      await settle(40)
      expect(isReading(container)).toBe(true)
    } finally {
      window.removeEventListener('keydown', preventer, true)
    }
  })

  it('does not go home while a menu is open in the document', async () => {
    const { container } = render(<BiblePage isActive locale="pt-BR" />)
    await settle()
    await openReading(container)

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.appendChild(menu)
    try {
      await act(async () => {
        fireEvent.keyDown(document.body, { key: 'Escape' })
      })
      await settle(40)
      expect(isReading(container)).toBe(true)
    } finally {
      menu.remove()
    }

    // Once the menu is gone, Escape owns the shortcut again.
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Escape' })
    })
    await settle(40)
    expect(isHome(container)).toBe(true)
  })
})
