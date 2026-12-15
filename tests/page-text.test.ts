// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { getPageText, copyPageText } from '../src/services/page-text'

afterEach(() => {
  delete (window.navigator as unknown as { clipboard?: unknown }).clipboard
  delete (document as unknown as { execCommand?: unknown }).execCommand
})

describe('page text helpers', () => {
  it('normalizes the text content of a single page', () => {
    document.body.innerHTML = `
      <div data-page-content><span>alpha</span>
        <span>beta</span></div>
      <div><span>gamma</span></div>
    `
    const page = document.querySelector('[data-page-content]') as HTMLElement
    expect(getPageText(page)).toBe('alpha beta')
  })

  it('returns an empty string without an element', () => {
    expect(getPageText(null)).toBe('')
  })

  it('copies the whole page text through the clipboard', async () => {
    document.body.innerHTML = '<div data-page-content><span>alpha</span> <span>beta</span></div>'
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
    Object.defineProperty(window.navigator, 'clipboard', {
      value: clipboard,
      configurable: true
    })
    const page = document.querySelector('[data-page-content]') as HTMLElement
    await expect(copyPageText(page)).resolves.toBe(true)
    expect(clipboard.writeText).toHaveBeenCalledWith('alpha beta')
  })

  it('resolves false instead of swallowing a clipboard rejection', async () => {
    document.body.innerHTML = '<div data-page-content><span>alpha</span></div>'
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true
    })
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn().mockReturnValue(false),
      configurable: true
    })
    const page = document.querySelector('[data-page-content]') as HTMLElement
    await expect(copyPageText(page)).resolves.toBe(false)
  })

  it('does nothing when there is no text to copy', async () => {
    await expect(copyPageText(null)).resolves.toBe(false)
    document.body.innerHTML = '<div data-page-content>   </div>'
    const empty = document.querySelector('[data-page-content]') as HTMLElement
    await expect(copyPageText(empty)).resolves.toBe(false)
  })
})
