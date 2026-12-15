import React, { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'

interface OverlayPortalProps {
  children: React.ReactNode
  /**
   * Legacy fallback only: while the host provides no overlay root (unit tests,
   * older hosts) the overlay stays fixed to the window, optionally starting
   * below the title bar.
   */
  legacyTopPx?: number
}

/** Minimal shape of the host `ui` module, read through a typed window cast. */
export interface HostUiModule {
  overlayRoot?: () => HTMLElement | null
  showContextMenu?: (options: HostShowContextMenuOptions) => void
}

export interface HostContextMenuItem {
  id?: string
  label?: string
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  onClick?: () => void
}

export interface HostShowContextMenuOptions {
  x: number
  y: number
  items?: HostContextMenuItem[]
}

type MomAISDKWindow = Window & { MomAISDK?: { ui?: HostUiModule } }

export function getHostUi(): HostUiModule | null {
  if (typeof window === 'undefined') return null
  try {
    return (window as MomAISDKWindow).MomAISDK?.ui ?? null
  } catch {
    return null
  }
}

/** Host overlay container (`sdk.ui.overlayRoot`), or null where none exists. */
export function resolveOverlayRoot(): HTMLElement | null {
  try {
    return getHostUi()?.overlayRoot?.() ?? null
  } catch {
    return null
  }
}

/**
 * Renders a full-area overlay inside the host-provided container
 * (sdk.ui.overlayRoot) so it can never cover the host chrome (sidebar, title
 * bar). Falls back to a window-fixed layer when the host exposes none.
 *
 * Children should position themselves with `absolute inset-0`.
 */
export function OverlayPortal({ children, legacyTopPx }: OverlayPortalProps): React.ReactElement {
  const [root, setRoot] = useState<HTMLElement | null>(() => resolveOverlayRoot())

  useEffect(() => {
    setRoot((prev) => {
      const next = resolveOverlayRoot()
      return next === prev ? prev : next
    })
  }, [])

  if (root) {
    return createPortal(
      <div className="absolute inset-0 pointer-events-auto" data-overlay-portal="">
        {children}
      </div>,
      root
    )
  }

  return (
    <div
      className="fixed inset-0 pointer-events-auto"
      style={legacyTopPx !== undefined ? { top: `${legacyTopPx}px` } : undefined}
    >
      {children}
    </div>
  )
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Dialog focus management for overlay drawers: moves focus into the container
 * when it becomes active, keeps Tab cycling inside it, and returns focus to
 * the previously focused element when it deactivates or unmounts.
 */
export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean
): void {
  const previouslyFocusedRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!active) return
    const container = containerRef.current
    if (!container) return

    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const focusableElements = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !(el instanceof HTMLButtonElement && el.disabled)
      )

    const initial = focusableElements()[0] ?? container
    initial.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const elements = focusableElements()
      if (elements.length === 0) {
        event.preventDefault()
        return
      }
      const first = elements[0]
      const last = elements[elements.length - 1]
      const activeElement = document.activeElement
      if (!container.contains(activeElement)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      const previouslyFocused = previouslyFocusedRef.current
      previouslyFocusedRef.current = null
      if (
        previouslyFocused &&
        previouslyFocused !== document.body &&
        previouslyFocused.isConnected
      ) {
        try {
          previouslyFocused.focus()
        } catch {
          // The trigger may have been removed by the caller meanwhile.
        }
      }
    }
  }, [active, containerRef])
}
