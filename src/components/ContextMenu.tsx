import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getHostUi, resolveOverlayRoot } from './OverlayPortal'
import type { HostContextMenuItem } from './OverlayPortal'

export interface ContextMenuOption {
  id?: string
  label: string
  shortcut?: string
  emoji?: string
  icon?: React.ReactNode
  onClick: () => void
  danger?: boolean
  disabled?: boolean
}

export interface ContextMenuProps {
  x: number
  y: number
  items: ContextMenuOption[]
  onClose: () => void
  className?: string
  minWidth?: number
}

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

/**
 * Items the host menu can render faithfully: plain labels only. Items with a
 * React icon node or an emoji badge stay on the local menu, which renders
 * inside the host overlay root at root-relative coordinates.
 */
function canDelegateToHost(items: ContextMenuOption[]): boolean {
  return (
    items.length > 0 &&
    items.every((item) => item.icon == null && !item.emoji)
  )
}

function toHostItems(items: ContextMenuOption[]): HostContextMenuItem[] {
  return items.map((item) => ({
    id: item.id,
    label: item.label,
    shortcut: item.shortcut,
    danger: item.danger,
    disabled: item.disabled,
    onClick: () => item.onClick()
  }))
}

export default function ContextMenu({
  x,
  y,
  items,
  onClose,
  className = '',
  minWidth = 140
}: ContextMenuProps): React.ReactElement | null {
  const menuRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const delegatedRef = useRef(false)
  const [delegateFailed, setDelegateFailed] = useState(false)
  const [overlayRootEl] = useState<HTMLElement | null>(() => resolveOverlayRoot())
  const [hostUi] = useState(() => getHostUi())
  const [triggerElement] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  )

  const delegateToHost =
    !delegateFailed &&
    typeof hostUi?.showContextMenu === 'function' &&
    canDelegateToHost(items ?? [])

  // Host menu path (plain items only): hand the coordinates and mapped items
  // to the host, then clear our own state. The host menu owns its closing, so
  // calling onClose here keeps the caller's `isOpen` state in sync instead of
  // leaving a stale mounted-but-invisible menu behind.
  useEffect(() => {
    if (!delegateToHost || delegatedRef.current || !hostUi?.showContextMenu) return
    delegatedRef.current = true
    try {
      hostUi.showContextMenu({ x, y, items: toHostItems(items) })
    } catch {
      delegatedRef.current = false
      setDelegateFailed(true)
      return
    }
    onCloseRef.current()
    // Mount-only on purpose: the menu closes right after delegating.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delegateToHost])

  const computeRelativePos = (menuWidth: number, menuHeight: number) => {
    const padding = 8
    let originX = 0
    let originY = 0
    let boundsWidth = typeof window !== 'undefined' ? window.innerWidth : 0
    let boundsHeight = typeof window !== 'undefined' ? window.innerHeight : 0
    if (overlayRootEl) {
      const rect = overlayRootEl.getBoundingClientRect()
      originX = rect.left
      originY = rect.top
      boundsWidth = rect.width || overlayRootEl.clientWidth || boundsWidth
      boundsHeight = rect.height || overlayRootEl.clientHeight || boundsHeight
    }
    const maxLeft = Math.max(padding, boundsWidth - menuWidth - padding)
    const maxTop = Math.max(padding, boundsHeight - menuHeight - padding)
    return {
      left: Math.min(Math.max(x - originX, padding), maxLeft),
      top: Math.min(Math.max(y - originY, padding), maxTop)
    }
  }

  const [pos, setPos] = useState(() => computeRelativePos(0, 0))

  useLayoutEffect(() => {
    if (delegateToHost || !menuRef.current) return
    const rect = menuRef.current.getBoundingClientRect()
    setPos(computeRelativePos(rect.width, rect.height))
    // Recompute only when the anchor or menu size inputs change, not on pos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, items?.length, overlayRootEl, delegateToHost])

  // Focus the first enabled item whenever the menu (re)opens at a new spot.
  useEffect(() => {
    if (delegateToHost || !menuRef.current) return
    const first = menuRef.current.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not([disabled])'
    )
    first?.focus()
  }, [x, y, delegateToHost])

  // Outside listeners are registered immediately (no delayed-registration
  // race): the opening contextmenu/mousedown already happened before mount.
  // Capture phase matters for a second right-click: this handler runs before
  // the target's handler reopens the menu at the new coordinates, and the
  // reopening state update wins in the same batch.
  useEffect(() => {
    if (delegateToHost) return
    const close = () => onCloseRef.current()

    const handlePointerOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        close()
      }
    }

    const enabledItems = () =>
      Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          'button[role="menuitem"]:not([disabled])'
        ) ?? []
      )

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      if (!menuRef.current?.contains(document.activeElement)) return
      const enabled = enabledItems()
      if (enabled.length === 0) return
      const currentIndex = enabled.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const next =
          currentIndex === -1
            ? delta === 1
              ? enabled[0]
              : enabled[enabled.length - 1]
            : enabled[(currentIndex + delta + enabled.length) % enabled.length]
        next?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        enabled[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        enabled[enabled.length - 1]?.focus()
      }
    }

    document.addEventListener('mousedown', handlePointerOutside, true)
    document.addEventListener('contextmenu', handlePointerOutside, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerOutside, true)
      document.removeEventListener('contextmenu', handlePointerOutside, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [delegateToHost])

  // Return focus to whatever was focused before the menu opened.
  useEffect(() => {
    return () => {
      if (
        triggerElement &&
        triggerElement !== document.body &&
        triggerElement.isConnected
      ) {
        try {
          triggerElement.focus()
        } catch {
          // The trigger may have been removed by the caller meanwhile.
        }
      }
    }
  }, [triggerElement])

  if (!items || items.length === 0) return null
  if (delegateToHost) return null

  const firstEnabledIndex = items.findIndex((item) => !item.disabled)

  const content = (
    <div
      ref={menuRef}
      role="menu"
      aria-orientation="vertical"
      className={`${overlayRootEl ? 'absolute' : 'fixed'} z-50 pointer-events-auto bg-card/95 backdrop-blur-md border border-border/80 rounded-lg shadow-xl p-1 select-none animate-in fade-in zoom-in-95 duration-100 motion-reduce:animate-none ${className}`}
      style={{
        top: `${pos.top}px`,
        left: `${pos.left}px`,
        minWidth: `${minWidth}px`,
        WebkitAppRegion: 'no-drag'
      } as React.CSSProperties}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div className="flex flex-col gap-0.5">
        {items.map((item, idx) => {
          if (item.disabled) {
            return (
              <div
                key={item.id || idx}
                role="menuitem"
                aria-disabled="true"
                tabIndex={-1}
                className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-text-muted/40 cursor-not-allowed rounded-md select-none"
              >
                <span className="truncate">{item.label}</span>
                {item.icon ? (
                  <span className="shrink-0 text-text-muted/40 ml-2 flex items-center">
                    {item.icon}
                  </span>
                ) : item.shortcut || item.emoji ? (
                  <span className="text-[10px] text-text-muted/30 font-mono tracking-wider shrink-0 ml-2">
                    {item.emoji ?? item.shortcut}
                  </span>
                ) : null}
              </div>
            )
          }

          return (
            <button
              key={item.id || idx}
              type="button"
              role="menuitem"
              tabIndex={idx === firstEnabledIndex ? 0 : -1}
              onClick={() => {
                item.onClick()
                onClose()
              }}
              className={`flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-text hover:bg-input/80 hover:text-accent rounded-md transition-colors cursor-pointer text-left w-full group focus:outline-none focus:bg-input/80 focus:text-accent ${FOCUS_RING}`}
            >
              <span className="truncate">{item.label}</span>
              {item.icon ? (
                <span className="shrink-0 text-text-muted/60 group-hover:text-accent/80 transition-colors ml-2 flex items-center">
                  {item.icon}
                </span>
              ) : item.shortcut || item.emoji ? (
                <span className="text-[10px] text-text-muted/60 group-hover:text-accent/80 font-mono tracking-wider shrink-0 ml-2">
                  {item.emoji ?? item.shortcut}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )

  if (typeof document === 'undefined') return content
  return createPortal(content, overlayRootEl ?? document.body)
}
