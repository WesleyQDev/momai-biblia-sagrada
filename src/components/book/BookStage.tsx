import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampTextZoom } from '../../services/fit-scale'

/** True when the user asked the OS/browser to minimize motion. */
export function prefersReducedMotionNow(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
  } catch {
    return false
  }
}

/**
 * True while a drawer/dialog/menu rendered by another layer is open.
 * Book keyboard handling must never flip pages underneath those overlays.
 */
export function isBookOverlayOpen(): boolean {
  if (typeof document === 'undefined') return false
  return !!document.querySelector(
    '[data-overlay-portal] [role="dialog"], [data-overlay-portal] [role="menu"], [aria-modal="true"], [role="dialog"], [role="menu"]'
  )
}

export const BOOK_PAPER = {
  background: '#fbf8ee',
  rule: '#e5dfd2',
  ink: '#000000'
} as const

export interface BookPageRenderArgs {
  index: number
  pageNumber: number
  interactive: boolean
}

export interface BookFlipHints {
  next: string
  nextOverflow: string
  nextEnd: string
  prev: string
  prevOverflow: string
  prevStart: string
}

interface BookStageProps {
  totalSpreads: number
  spread: number
  onSpreadChange: (spread: number) => void
  renderPage: (args: BookPageRenderArgs) => React.ReactNode
  homeLabel: string
  indexLabel: string
  toolbar?: React.ReactNode
  flipHints: BookFlipHints
  onBackToHome: () => void
  onOpenIndex: () => void
  onOverflowForward?: () => void
  onOverflowBackward?: () => void
  /** Reports the measured paper box so readers can paginate against it. */
  onPaperLayout?: (box: { width: number; height: number }) => void
  zoomScale?: number
  onZoomChange?: (updater: (prev: number) => number) => void
}

/**
 * Physical open-book stage shared by the Bible and the Harpa Cristã reader:
 * leather case, paper sheets, 3D leaf turning, drag/keyboard/corner controls.
 * Content rendering stays with each reader through renderPage.
 */
export const BookStage: React.FC<BookStageProps> = ({
  totalSpreads,
  spread,
  onSpreadChange,
  renderPage,
  homeLabel,
  indexLabel,
  toolbar,
  flipHints,
  onBackToHome,
  onOpenIndex,
  onOverflowForward,
  onOverflowBackward,
  onPaperLayout,
  zoomScale,
  onZoomChange
}) => {
  const [turningState, setTurningState] = useState<{
    isTurning: boolean
    direction: 'forward' | 'backward'
    rotation: number
  }>({
    isTurning: false,
    direction: 'forward',
    rotation: 0
  })
  const [isCornerHovered, setIsCornerHovered] = useState<'left' | 'right' | null>(null)
  const [showZoomBadge, setShowZoomBadge] = useState(false)
  const zoomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isFirstRenderRef = useRef(true)

  const onZoomChangeRef = useRef(onZoomChange)
  onZoomChangeRef.current = onZoomChange

  // Every animation timer/frame goes through these registries so unmount
  // can cancel them all: no setState (or spread change) after unmount.
  const timeoutsRef = useRef(new Set<ReturnType<typeof setTimeout>>())
  const framesRef = useRef(new Set<number>())
  const mountedRef = useRef(true)
  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timeoutsRef.current.delete(id)
      if (mountedRef.current) fn()
    }, ms)
    timeoutsRef.current.add(id)
    return id
  }, [])
  const scheduleFrame = useCallback((fn: () => void) => {
    const id = requestAnimationFrame(() => {
      framesRef.current.delete(id)
      if (mountedRef.current) fn()
    })
    framesRef.current.add(id)
    return id
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      timeoutsRef.current.forEach((id) => clearTimeout(id))
      timeoutsRef.current.clear()
      framesRef.current.forEach((id) => cancelAnimationFrame(id))
      framesRef.current.clear()
    }
  }, [])

  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotionNow)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches)
    setReducedMotion(query.matches)
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    }
    query.addListener?.(onChange)
    return () => query.removeListener?.(onChange)
  }, [])

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false
      return
    }
    setShowZoomBadge(true)
    if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current)
    zoomTimerRef.current = setTimeout(() => {
      setShowZoomBadge(false)
    }, 1200)
    return () => {
      if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current)
    }
  }, [zoomScale])

  useEffect(() => {
    const bookEl = caseRef.current
    if (!bookEl) return

    const handleWheel = (e: WheelEvent) => {
      if (!onZoomChangeRef.current) return
      if (e.defaultPrevented || e.deltaY === 0) return
      // Never zoom (or swallow the scroll) while an overlay/menu owns the event.
      const target = e.target as HTMLElement | null
      if (target?.closest?.('[data-overlay-portal], [role="dialog"], [role="menu"]')) return
      if (isBookOverlayOpen()) return
      e.preventDefault()
      e.stopPropagation()

      if (e.deltaY < 0) {
        // Scroll up -> Zoom in
        onZoomChangeRef.current((prev) => clampTextZoom(prev + 0.05))
      } else {
        // Scroll down -> Zoom out
        onZoomChangeRef.current((prev) => clampTextZoom(prev - 0.05))
      }
    }

    bookEl.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      bookEl.removeEventListener('wheel', handleWheel)
    }
  }, [])

  const isDraggingRef = useRef(false)
  const hasDraggedRef = useRef(false)
  const isAnimatingRef = useRef(false)
  const currentRotationRef = useRef(0)
  const turningDirectionRef = useRef<'forward' | 'backward'>('forward')
  const startXRef = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const caseRef = useRef<HTMLDivElement>(null)
  const bookRef = useRef<HTMLDivElement>(null)

  // Paper height follows the real stage box (never the viewport): in windowed
  // mode 100vh overshoots the flex container and clips the bottom leather edge.
  const [paperHeight, setPaperHeight] = useState(860)
  const onPaperLayoutRef = useRef(onPaperLayout)
  onPaperLayoutRef.current = onPaperLayout

  useLayoutEffect(() => {
    const stage = stageRef.current
    const bookCase = caseRef.current
    if (!stage || !bookCase) return

    // Batch every read first, then write state/callbacks once: no style
    // reads after writes within the same measurement.
    const update = () => {
      const caseStyle = getComputedStyle(bookCase)
      const chrome =
        (parseFloat(caseStyle.paddingTop) || 0) +
        (parseFloat(caseStyle.paddingBottom) || 0) +
        (parseFloat(caseStyle.borderTopWidth) || 0) +
        (parseFloat(caseStyle.borderBottomWidth) || 0)
      const stageHeight = stage.clientHeight
      const paperWidth = bookRef.current?.clientWidth ?? 0

      const available = stageHeight - chrome
      const nextHeight = available > 0 ? Math.min(860, Math.floor(available)) : paperHeight
      if (available > 0) {
        setPaperHeight((prev) => (prev === nextHeight ? prev : nextHeight))
      }

      // Report the real sheet so the reader paginates against it: the sheet
      // width is what decides how many characters fit per line in windowed mode.
      if (paperWidth > 0 && onPaperLayoutRef.current) {
        onPaperLayoutRef.current({ width: paperWidth, height: nextHeight })
      }
    }

    update()

    // Resize bursts (window drags) collapse to one measurement per frame.
    let frame: number | null = null
    let cancelled = false
    const schedule = () => {
      if (cancelled || frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        if (!cancelled) update()
      })
    }

    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule)
      observer.observe(stage)
    }
    window.addEventListener('resize', schedule)
    return () => {
      cancelled = true
      if (frame !== null) cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [])

  // flipNext/flipPrev run inside 360ms animations; refs keep the latest spread
  // and callbacks reachable without restarting the timers.
  const spreadRef = useRef(spread)
  spreadRef.current = spread
  const totalSpreadsRef = useRef(totalSpreads)
  totalSpreadsRef.current = totalSpreads
  const overflowForwardRef = useRef(onOverflowForward)
  overflowForwardRef.current = onOverflowForward
  const overflowBackwardRef = useRef(onOverflowBackward)
  overflowBackwardRef.current = onOverflowBackward
  // Blocks keyboard/click turns while a drag holds the leaf mid-air
  const isTurningRef = useRef(false)
  isTurningRef.current = turningState.isTurning

  const flipNext = useCallback(() => {
    if (isTurningRef.current || isAnimatingRef.current) return
    if (spreadRef.current >= totalSpreadsRef.current - 1) {
      // At the physical end the corner can still overflow to the next book.
      overflowForwardRef.current?.()
      return
    }

    if (prefersReducedMotionNow()) {
      onSpreadChange(Math.min(totalSpreadsRef.current - 1, spreadRef.current + 1))
      return
    }

    isAnimatingRef.current = true
    setTurningState({ isTurning: true, direction: 'forward', rotation: 0 })

    scheduleFrame(() => {
      setTurningState({ isTurning: true, direction: 'forward', rotation: -180 })
    })

    scheduleTimeout(() => {
      onSpreadChange(Math.min(totalSpreadsRef.current - 1, spreadRef.current + 1))
      setTurningState({ isTurning: false, direction: 'forward', rotation: 0 })
      isAnimatingRef.current = false
    }, 360)
  }, [onSpreadChange, scheduleFrame, scheduleTimeout])

  const flipPrev = useCallback(() => {
    if (isTurningRef.current || isAnimatingRef.current) return
    if (spreadRef.current <= 0) {
      overflowBackwardRef.current?.()
      return
    }

    if (prefersReducedMotionNow()) {
      onSpreadChange(Math.max(0, spreadRef.current - 1))
      return
    }

    isAnimatingRef.current = true
    setTurningState({ isTurning: true, direction: 'backward', rotation: -180 })

    scheduleFrame(() => {
      setTurningState({ isTurning: true, direction: 'backward', rotation: 0 })
    })

    scheduleTimeout(() => {
      onSpreadChange(Math.max(0, spreadRef.current - 1))
      setTurningState({ isTurning: false, direction: 'backward', rotation: 0 })
      isAnimatingRef.current = false
    }, 360)
  }, [onSpreadChange, scheduleFrame, scheduleTimeout])

  const getClientPos = (e: MouseEvent | TouchEvent) => {
    if ('touches' in e && e.touches.length > 0) {
      return { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }
    const me = e as MouseEvent
    return { x: me.clientX, y: me.clientY }
  }

  // Window-level listeners of the active drag, kept in a ref so a gesture
  // that never received its end event (released outside the window, blur)
  // can always be detached before the next one starts.
  const dragListenersRef = useRef<{
    move: (e: MouseEvent | TouchEvent) => void
    end: () => void
    cancelPending?: () => void
  } | null>(null)

  const detachDragListeners = () => {
    const listeners = dragListenersRef.current
    if (!listeners) return
    listeners.cancelPending?.()
    window.removeEventListener('mousemove', listeners.move)
    window.removeEventListener('touchmove', listeners.move)
    window.removeEventListener('mouseup', listeners.end)
    window.removeEventListener('touchend', listeners.end)
    window.removeEventListener('blur', listeners.end)
    document.removeEventListener('mouseleave', listeners.end)
    dragListenersRef.current = null
  }

  // Safety net: never leave window listeners behind on unmount
  useEffect(() => detachDragListeners, [])

  const handleStart = (e: React.MouseEvent | React.TouchEvent) => {
    const nativeEvent = e.nativeEvent
    // Only the primary button drags pages; right-click opens context menus
    if (!('touches' in nativeEvent) && (nativeEvent as MouseEvent).button !== 0) return

    // A previous gesture lost its end event: clear the stuck state so the new
    // drag is not swallowed by a leaf left hanging mid-air.
    const staleGesture = isDraggingRef.current && !dragListenersRef.current
    if (staleGesture) {
      isDraggingRef.current = false
      isAnimatingRef.current = false
      setTurningState({ isTurning: false, direction: 'forward', rotation: 0 })
    } else if (turningState.isTurning || isAnimatingRef.current) {
      return
    }

    const startPos = getClientPos(nativeEvent)
    if (!bookRef.current) return

    const rect = bookRef.current.getBoundingClientRect()
    const midPoint = rect.left + rect.width / 2

    let direction: 'forward' | 'backward' = 'forward'
    if (startPos.x > midPoint && spreadRef.current < totalSpreadsRef.current - 1) {
      direction = 'forward'
    } else if (startPos.x <= midPoint && spreadRef.current > 0) {
      direction = 'backward'
    } else {
      direction = 'forward'
    }

    const target = nativeEvent.target as HTMLElement | null
    let scrollContainer = target?.closest?.('[data-scroll-container]') as HTMLElement | null
    if (!scrollContainer && bookRef.current) {
      const bookRect = bookRef.current.getBoundingClientRect()
      const isLeft = startPos.x < bookRect.left + bookRect.width / 2
      const containers = bookRef.current.querySelectorAll<HTMLElement>('[data-scroll-container]')
      if (containers.length > 0) {
        scrollContainer = isLeft ? containers[0] : (containers[1] || containers[0])
      }
    }
    const startScrollTop = scrollContainer ? scrollContainer.scrollTop : 0
    let gestureType: 'undecided' | 'page_turn' | 'vertical_scroll' = 'undecided'

    isDraggingRef.current = true
    hasDraggedRef.current = false
    turningDirectionRef.current = direction
    startXRef.current = startPos.x
    currentRotationRef.current = direction === 'forward' ? 0 : -180

    // Pointer moves are coalesced to one processing pass per animation
    // frame: bursts only keep the latest position. The gesture end flushes
    // that latest position synchronously so a quick flick still lands.
    let pendingPos: { x: number; y: number } | null = null
    let moveFrame: number | null = null

    const processMove = (curPos: { x: number; y: number }) => {
      if (!isDraggingRef.current) return
      const deltaX = curPos.x - startPos.x
      const deltaY = curPos.y - startPos.y

      if (gestureType === 'undecided') {
        if (Math.abs(deltaY) > 5 && Math.abs(deltaY) > Math.abs(deltaX)) {
          gestureType = 'vertical_scroll'
          hasDraggedRef.current = true
        } else if (Math.abs(deltaX) > 8 && Math.abs(deltaX) >= Math.abs(deltaY)) {
          if (
            (startPos.x > midPoint && spreadRef.current < totalSpreadsRef.current - 1) ||
            (startPos.x <= midPoint && spreadRef.current > 0)
          ) {
            gestureType = 'page_turn'
            hasDraggedRef.current = true
          }
        }
      }

      if (gestureType === 'vertical_scroll') {
        if (scrollContainer) {
          scrollContainer.scrollTop = startScrollTop - deltaY
        }
        return
      }

      if (gestureType === 'page_turn') {
        const progress = Math.max(-1, Math.min(1, deltaX / 280))
        const rot =
          direction === 'forward'
            ? Math.max(-180, Math.min(0, progress * 180))
            : Math.max(-180, Math.min(0, -180 + progress * 180))

        currentRotationRef.current = rot
        setTurningState({ isTurning: true, direction, rotation: rot })
      }
    }

    const cancelPendingFrame = () => {
      if (moveFrame !== null) {
        cancelAnimationFrame(moveFrame)
        moveFrame = null
      }
      pendingPos = null
    }

    const flushPendingMove = () => {
      if (moveFrame !== null) {
        cancelAnimationFrame(moveFrame)
        moveFrame = null
      }
      if (pendingPos) {
        const pos = pendingPos
        pendingPos = null
        processMove(pos)
      }
    }

    const handleMove = (moveEvent: MouseEvent | TouchEvent) => {
      if (!isDraggingRef.current) return
      pendingPos = getClientPos(moveEvent)
      if (moveFrame !== null) return
      moveFrame = requestAnimationFrame(() => {
        moveFrame = null
        if (!isDraggingRef.current || !pendingPos) return
        const pos = pendingPos
        pendingPos = null
        processMove(pos)
      })
    }

    const handleEnd = () => {
      if (!isDraggingRef.current) return
      flushPendingMove()
      isDraggingRef.current = false

      detachDragListeners()

      if (!hasDraggedRef.current || gestureType === 'vertical_scroll') return

      const reduced = prefersReducedMotionNow()
      const settle = (fn: () => void) => {
        if (reduced) fn()
        else scheduleTimeout(fn, 460)
      }

      isAnimatingRef.current = true
      const dir = turningDirectionRef.current
      const finalRot = currentRotationRef.current

      if (dir === 'forward') {
        if (finalRot < -45) {
          setTurningState({ isTurning: true, direction: 'forward', rotation: -180 })
          settle(() => {
            if (spreadRef.current < totalSpreadsRef.current - 1) {
              onSpreadChange(Math.min(totalSpreadsRef.current - 1, spreadRef.current + 1))
            } else {
              overflowForwardRef.current?.()
            }
            setTurningState({ isTurning: false, direction: 'forward', rotation: 0 })
            isAnimatingRef.current = false
          })
        } else {
          setTurningState({ isTurning: true, direction: 'forward', rotation: 0 })
          settle(() => {
            setTurningState({ isTurning: false, direction: 'forward', rotation: 0 })
            isAnimatingRef.current = false
          })
        }
      } else if (finalRot > -135) {
        setTurningState({ isTurning: true, direction: 'backward', rotation: 0 })
        settle(() => {
          if (spreadRef.current > 0) {
            onSpreadChange(Math.max(0, spreadRef.current - 1))
          } else {
            overflowBackwardRef.current?.()
          }
          setTurningState({ isTurning: false, direction: 'backward', rotation: 0 })
          isAnimatingRef.current = false
        })
      } else {
        setTurningState({ isTurning: true, direction: 'backward', rotation: -180 })
        settle(() => {
          setTurningState({ isTurning: false, direction: 'backward', rotation: 0 })
          isAnimatingRef.current = false
        })
      }
    }

    dragListenersRef.current = { move: handleMove, end: handleEnd, cancelPending: cancelPendingFrame }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('touchmove', handleMove, { passive: true })
    window.addEventListener('mouseup', handleEnd)
    window.addEventListener('touchend', handleEnd)
    window.addEventListener('blur', handleEnd)
    document.addEventListener('mouseleave', handleEnd)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target?.isContentEditable ||
        target?.closest?.(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="spinbutton"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="listbox"], [role="scrollbar"]'
        )
      ) {
        return
      }
      if (isBookOverlayOpen()) return
      if (e.key === 'ArrowRight') flipNext()
      else if (e.key === 'ArrowLeft') flipPrev()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [flipNext, flipPrev])

  const totalPages = totalSpreads * 2
  const isTurning = turningState.isTurning
  const isForward = turningState.direction === 'forward'

  const pageAt = (index: number, interactive: boolean): React.ReactNode => {
    if (index < 0 || index >= totalPages) return null
    return renderPage({ index, pageNumber: index + 1, interactive })
  }

  // Peeking mechanism: while turning forward the right underlay already shows
  // the incoming right page, and vice versa.
  const leftUnderlayIndex = isTurning && !isForward ? (spread - 1) * 2 : spread * 2
  const rightUnderlayIndex = isTurning && isForward ? (spread + 1) * 2 + 1 : spread * 2 + 1
  const rightLeafIndex = isForward ? spread * 2 + 1 : (spread - 1) * 2 + 1
  const leftLeafIndex = isForward ? (spread + 1) * 2 : spread * 2

  const nextHint =
    spread < totalSpreads - 1
      ? flipHints.next
      : onOverflowForward
        ? flipHints.nextOverflow
        : flipHints.nextEnd

  const prevHint =
    spread > 0 ? flipHints.prev : onOverflowBackward ? flipHints.prevOverflow : flipHints.prevStart

  const canFlipNext = spread < totalSpreads - 1 || !!onOverflowForward
  const canFlipPrev = spread > 0 || !!onOverflowBackward

  return (
    <div className="flex-1 min-h-0 overflow-hidden flex flex-col justify-between py-2 px-2 sm:px-4 select-none relative">
      {/* Top bar: home, reader controls and index */}
      <div className="w-full max-w-6xl mx-auto px-2 h-9 shrink-0 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToHome}
          className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-input/50 hover:bg-input border border-border text-xs font-semibold text-text transition-all motion-reduce:transition-none motion-reduce:active:scale-100 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          <span>{homeLabel}</span>
        </button>

        <div className="flex items-center gap-2">
          {showZoomBadge && zoomScale && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-input/80 border border-border text-[11px] font-bold text-text shadow-sm animate-fade-in motion-reduce:animate-none"
            >
              <svg aria-hidden="true" className="w-3 h-3 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7" />
              </svg>
              <span>{Math.round(zoomScale * 100)}%</span>
            </div>
          )}

          {toolbar}

          <button
            type="button"
            onClick={onOpenIndex}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-input/50 hover:bg-input border border-border text-xs font-semibold text-text transition-all motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h7" />
            </svg>
            <span>{indexLabel}</span>
          </button>
        </div>
      </div>

      {/* 3D book stage, vertically centered */}
      <div
        ref={stageRef}
        style={{
          perspective: '2200px',
          perspectiveOrigin: '50% 50%'
        }}
        className="flex-1 min-h-0 w-full max-w-6xl mx-auto flex items-center justify-center my-auto"
      >
        <div
          ref={caseRef}
          className="relative rounded-[20px] sm:rounded-[26px] py-1.5 sm:py-2 px-2 sm:px-3 shadow-2xl border-4 border-[#1f2937]/90 w-full max-h-full"
          style={{
            background: 'linear-gradient(145deg, #111827 0%, #1f2937 40%, #030712 100%)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.85), inset 0 2px 4px rgba(255,255,255,0.1)'
          }}
        >
          {/* Simulated zipper stitching */}
          <div className="absolute inset-1 sm:inset-1.5 rounded-[16px] sm:rounded-[22px] pointer-events-none border border-dashed border-[#4b5563]/60 opacity-60" />

          <div
            ref={bookRef}
            onMouseDown={handleStart}
            onTouchStart={handleStart}
            style={{
              transformStyle: 'preserve-3d',
              height: paperHeight,
              background: BOOK_PAPER.background,
              boxShadow: `
                -4px 0 0 0 #f3eee1,
                -5px 0 1px 0 rgba(0,0,0,0.15),
                -8px 0 0 0 #eae3d2,
                -9px 0 1px 0 rgba(0,0,0,0.15),
                -12px 0 0 0 #dfd6c1,
                -13px 0 2px 0 rgba(0,0,0,0.25),
                4px 0 0 0 #f3eee1,
                5px 0 1px 0 rgba(0,0,0,0.15),
                8px 0 0 0 #eae3d2,
                9px 0 1px 0 rgba(0,0,0,0.15),
                12px 0 0 0 #dfd6c1,
                13px 0 2px 0 rgba(0,0,0,0.25)
              `
            }}
            className="relative flex rounded-[12px] sm:rounded-[16px] overflow-hidden cursor-grab active:cursor-grabbing border border-[#e5e0d0]"
          >
            {/* Soft center spine */}
            <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-[#e2dcce] z-30 pointer-events-none" />

            {/* Left page underlay */}
            <div
              style={{
                width: '50%',
                boxShadow: 'inset -8px 0 12px -6px rgba(0,0,0,0.05)'
              }}
              className="h-full pt-2.5 sm:pt-3.5 pb-2 px-5 sm:px-7 md:pr-8 flex flex-col justify-between bg-[#fbf8ee] overflow-hidden"
            >
              {pageAt(leftUnderlayIndex, true)}
            </div>

            {/* Right page underlay */}
            <div
              style={{
                width: '50%',
                boxShadow: 'inset 8px 0 12px -6px rgba(0,0,0,0.05)'
              }}
              className="h-full pt-2.5 sm:pt-3.5 pb-2 px-5 sm:px-7 md:pl-8 flex flex-col justify-between bg-[#fbf8ee] overflow-hidden"
            >
              {pageAt(rightUnderlayIndex, true) || <div className="h-full select-none" />}
            </div>

            {/* 3D animated leaf while turning or dragging */}
            {isTurning && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: '50%',
                  width: '50%',
                  height: '100%',
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                  transform: `rotateY(${turningState.rotation}deg)`,
                  zIndex: 40,
                  transition:
                    isDraggingRef.current || reducedMotion
                      ? 'none'
                      : 'transform 0.36s cubic-bezier(0.25, 1, 0.5, 1)'
                }}
                className="pointer-events-none"
              >
                <div
                  style={{
                    position: 'absolute',
                    width: '100%',
                    height: '100%',
                    backfaceVisibility: 'hidden',
                    transform: 'rotateY(0deg)',
                    background: BOOK_PAPER.background,
                    boxShadow: 'inset 8px 0 12px -6px rgba(0,0,0,0.05)'
                  }}
                  className="pt-2.5 sm:pt-3.5 pb-2 px-5 sm:px-7 md:pl-8 flex flex-col justify-between overflow-hidden pointer-events-auto select-none"
                >
                  {pageAt(rightLeafIndex, false)}
                </div>

                <div
                  style={{
                    position: 'absolute',
                    width: '100%',
                    height: '100%',
                    backfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                    background: BOOK_PAPER.background,
                    boxShadow: 'inset -8px 0 12px -6px rgba(0,0,0,0.05)'
                  }}
                  className="pt-2.5 sm:pt-3.5 pb-2 px-5 sm:px-7 md:pr-8 flex flex-col justify-between overflow-hidden pointer-events-auto select-none"
                >
                  {pageAt(leftLeafIndex, false)}
                </div>
              </div>
            )}

            {/* Bottom-right corner: turn forward */}
            {!isTurning && (
              <button
                type="button"
                data-flip-direction="next"
                aria-label={nextHint}
                title={nextHint}
                disabled={!canFlipNext}
                onMouseEnter={() => setIsCornerHovered('right')}
                onMouseLeave={() => setIsCornerHovered(null)}
                onMouseDown={(e) => {
                  e.stopPropagation()
                }}
                onTouchStart={(e) => {
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (!isAnimatingRef.current) flipNext()
                }}
                className="group absolute right-0 bottom-0 w-16 h-16 z-50 cursor-pointer disabled:cursor-default flex items-end justify-end p-1 pointer-events-auto select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
              >
                <div
                  aria-hidden="true"
                  className={`w-9 h-9 transition-all duration-300 motion-reduce:transition-none motion-reduce:transform-none origin-bottom-right ${
                    isCornerHovered === 'right'
                      ? 'scale-125 -translate-x-1.5 -translate-y-1.5 opacity-95'
                      : 'opacity-35 hover:opacity-85'
                  }`}
                  style={{
                    background: 'linear-gradient(135deg, transparent 48%, #e2dcce 50%, #fbf8ee 70%, #d8d1be 100%)',
                    filter: isCornerHovered === 'right' ? 'drop-shadow(-3px -3px 5px rgba(0,0,0,0.25))' : 'none',
                    clipPath: 'polygon(100% 0, 0 100%, 100% 100%)'
                  }}
                />
              </button>
            )}

            {/* Bottom-left corner: turn backward */}
            {!isTurning && (
              <button
                type="button"
                data-flip-direction="prev"
                aria-label={prevHint}
                title={prevHint}
                disabled={!canFlipPrev}
                onMouseEnter={() => setIsCornerHovered('left')}
                onMouseLeave={() => setIsCornerHovered(null)}
                onMouseDown={(e) => {
                  e.stopPropagation()
                }}
                onTouchStart={(e) => {
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (!isAnimatingRef.current) flipPrev()
                }}
                className="group absolute left-0 bottom-0 w-16 h-16 z-50 cursor-pointer disabled:cursor-default flex items-end justify-start p-1 pointer-events-auto select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
              >
                <div
                  aria-hidden="true"
                  className={`w-9 h-9 transition-all duration-300 motion-reduce:transition-none motion-reduce:transform-none origin-bottom-left ${
                    isCornerHovered === 'left'
                      ? 'scale-125 translate-x-1.5 -translate-y-1.5 opacity-95'
                      : 'opacity-35 hover:opacity-85'
                  }`}
                  style={{
                    background: 'linear-gradient(225deg, transparent 48%, #e2dcce 50%, #fbf8ee 70%, #d8d1be 100%)',
                    filter: isCornerHovered === 'left' ? 'drop-shadow(3px -3px 5px rgba(0,0,0,0.25))' : 'none',
                    clipPath: 'polygon(0 0, 100% 100%, 0 100%)'
                  }}
                />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
