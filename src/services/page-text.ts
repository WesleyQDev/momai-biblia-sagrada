import { copyTextToClipboard } from './share-verse'

/**
 * Copy helpers for a whole page: "select all" marks the page with the custom
 * highlight and the menu's copy action copies this exact page text, so the
 * user never depends on the native (Electron) text selection.
 */
export function getPageText(element: HTMLElement | null): string {
  if (!element) return ''
  return (element.textContent || '').replace(/\s+/g, ' ').trim()
}

/**
 * Copies the whole page text. Resolves to true only when the clipboard (or
 * the textarea fallback) actually accepted the text, and to false when
 * there is no text, the clipboard API is unavailable, or it rejects.
 */
export async function copyPageText(element: HTMLElement | null): Promise<boolean> {
  const text = getPageText(element)
  if (!text) return false
  return copyTextToClipboard(text)
}
