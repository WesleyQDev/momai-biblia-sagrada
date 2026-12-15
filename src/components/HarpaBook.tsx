import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { harpaData } from '../services/harpa-data'
import { paginateHymns, type HarpaPage } from '../services/harpa-pagination'
import { computeFitScale, MAX_FIT_SCALE, MIN_FIT_SCALE, clampTextZoom } from '../services/fit-scale'
import { copyPageText } from '../services/page-text'
import { bibleStorage } from '../services/storage'
import { useBibleI18n } from '../services/i18n'
import { useHarpaLanguage } from '../services/useHarpaLanguage'
import ContextMenu from './ContextMenu'
import { ShareIcon } from './icons/ShareIcon'
import { shareHymn } from '../services/share-verse'
import { BookStage, BOOK_PAPER, isBookOverlayOpen, type BookPageRenderArgs } from './book/BookStage'
import { useBookPageCapacity } from './book/useBookPageCapacity'
import { LanguageMenu } from './LanguageMenu'
import type { HarpaHymn } from '../types/harpa'

interface HarpaBookProps {
  hymnNumber: number
  favoriteNumbers: Set<number>
  onNavigateHymn: (hymnNumber: number) => void
  onToggleFavorite: (hymn: HarpaHymn) => void
  onCopyHymn: (hymn: HarpaHymn) => void
  onShareHymn?: (hymn: HarpaHymn) => void
  onOpenDrawer: () => void
  onBackToHome: () => void
}

export const HarpaBook: React.FC<HarpaBookProps> = ({
  hymnNumber,
  favoriteNumbers,
  onNavigateHymn,
  onToggleFavorite,
  onCopyHymn,
  onShareHymn,
  onOpenDrawer,
  onBackToHome
}) => {
  const { t } = useBibleI18n()
  const { datasetVersion } = useHarpaLanguage()

  const handleShareHymn = (hymn: HarpaHymn) => {
    if (onShareHymn) {
      onShareHymn(hymn)
      return
    }
    shareHymn(hymn, t('harpa.hymn_label'), t('harpa.chorus'))
  }
  const [zoomScale, setZoomScale] = useState(() => bibleStorage.getTextZoom())
  const zoomRef = useRef(zoomScale)
  const handleZoomChange = useCallback((updater: (prev: number) => number) => {
    const next = clampTextZoom(updater(zoomRef.current))
    if (next === zoomRef.current) return
    zoomRef.current = next
    setZoomScale(next)
    bibleStorage.setTextZoom(next)
  }, [])

  // Capacity follows the same zoom as the rendered fit below, so font fit,
  // page capacity and page rendering always agree (the paginator keeps one
  // hymn per page by construction, but receives the real budget).
  const [paperBox, setPaperBox] = useState<{ width: number; height: number } | null>(null)
  const paperLayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastPaperBoxRef = useRef<{ width: number; height: number } | null>(null)
  const handlePaperLayout = useCallback((box: { width: number; height: number }) => {
    const last = lastPaperBoxRef.current
    if (last && last.width === box.width && last.height === box.height) return
    if (!last) {
      lastPaperBoxRef.current = box
      setPaperBox(box)
      return
    }
    if (paperLayoutTimerRef.current) clearTimeout(paperLayoutTimerRef.current)
    paperLayoutTimerRef.current = setTimeout(() => {
      paperLayoutTimerRef.current = null
      lastPaperBoxRef.current = box
      setPaperBox((prev) =>
        prev && prev.width === box.width && prev.height === box.height ? prev : box
      )
    }, 140)
  }, [])
  useEffect(() => {
    return () => {
      if (paperLayoutTimerRef.current) clearTimeout(paperLayoutTimerRef.current)
    }
  }, [])
  const charsPerPage = useBookPageCapacity(paperBox, zoomScale)

  const pages = useMemo(() => {
    const raw = paginateHymns(harpaData.getAllHymns(), charsPerPage)
    if (raw.length === 0) return raw
    // Pad with a blank sheet so the doubled spread always closes perfectly
    if (raw.length % 2 !== 0) {
      const last = raw[raw.length - 1]
      raw.push({
        pageNumber: raw.length + 1,
        blocks: [],
        startHymn: last.endHymn,
        endHymn: last.endHymn
      })
    }
    return raw
  }, [datasetVersion, charsPerPage])

  const totalSpreads = Math.ceil(pages.length / 2)
  const [currentSpread, setCurrentSpread] = useState(0)
  const [contextHymn, setContextHymn] = useState<HarpaHymn | null>(null)
  const [contextPageElement, setContextPageElement] = useState<HTMLElement | null>(null)
  const [contextPageId, setContextPageId] = useState<number | null>(null)
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null)
  const [selectionPageId, setSelectionPageId] = useState<number | null>(null)

  const currentPosRef = useRef({ hymnNumber })
  const lastPropsTargetRef = useRef('')
  const pendingSpreadRef = useRef<number | null>(null)

  const findPageOfHymn = (number: number) =>
    pages.findIndex((page) => page.blocks.some((block) => block.hymnNumber === number))

  // 1. Navigation triggered from the home screen or the index drawer
  useEffect(() => {
    const key = String(hymnNumber)
    if (lastPropsTargetRef.current === key) return
    lastPropsTargetRef.current = key
    currentPosRef.current = { hymnNumber }

    const targetIdx = findPageOfHymn(hymnNumber)
    if (targetIdx >= 0) {
      const targetSpread = Math.floor(targetIdx / 2)
      pendingSpreadRef.current = targetSpread
      setCurrentSpread(targetSpread)
    }
    setContextHymn(null)
    setContextPageElement(null)
    setContextPageId(null)
    setContextMenuPos(null)
    setSelectionPageId(null)
  }, [hymnNumber, pages])

  // 2. Reposition on the same hymn after a window resize repaginates the book
  useEffect(() => {
    const target = currentPosRef.current.hymnNumber || hymnNumber
    const targetIdx = findPageOfHymn(target)
    if (targetIdx >= 0) {
      const targetSpread = Math.floor(targetIdx / 2)
      pendingSpreadRef.current = targetSpread
      setCurrentSpread(targetSpread)
    } else {
      setCurrentSpread((prev) => Math.min(Math.max(0, prev), Math.max(0, totalSpreads - 1)))
    }
  }, [pages, totalSpreads, hymnNumber])

  // 3. Keep the parent informed about the hymn currently open.
  // When the requested hymn is already visible on this spread, keep it
  // instead of drifting to the first hymn of the left page.
  // While a programmatic navigation is still flying to its target spread,
  // wait instead of reporting the intermediate pages.
  useEffect(() => {
    const pending = pendingSpreadRef.current
    if (pending !== null) {
      if (currentSpread !== pending) return
      pendingSpreadRef.current = null
    }

    const leftPage = pages[currentSpread * 2]
    const rightPage = pages[currentSpread * 2 + 1]
    const visible = new Set<number>()
    leftPage?.blocks.forEach((block) => visible.add(block.hymnNumber))
    rightPage?.blocks.forEach((block) => visible.add(block.hymnNumber))

    if (visible.has(hymnNumber)) {
      currentPosRef.current = { hymnNumber }
      lastPropsTargetRef.current = String(hymnNumber)
      return
    }

    const activeHymn =
      leftPage?.blocks[0]?.hymnNumber ?? rightPage?.blocks[0]?.hymnNumber ?? undefined
    if (!activeHymn) return

    currentPosRef.current = { hymnNumber: activeHymn }
    const key = String(activeHymn)
    if (lastPropsTargetRef.current !== key) {
      lastPropsTargetRef.current = key
      onNavigateHymn(activeHymn)
    }
  }, [currentSpread, pages, onNavigateHymn, hymnNumber])

  const closeContextMenu = () => {
    setContextMenuPos(null)
    setContextHymn(null)
    setContextPageElement(null)
    setContextPageId(null)
  }

  const openHymnMenu = useCallback(
    (hymn: HarpaHymn, pos: { x: number; y: number }, pageElement: HTMLElement | null) => {
      setContextHymn(hymn)
      setContextMenuPos(pos)
      setContextPageElement(pageElement)
      const pageId = Number(pageElement?.dataset.pageId)
      setContextPageId(Number.isInteger(pageId) && pageId > 0 ? pageId : null)
    },
    []
  )

  const handleHymnContextMenu = useCallback(
    (number: number, interactive: boolean, event: React.MouseEvent) => {
      if (!interactive || event.defaultPrevented) return
      const hymn = harpaData.getHymn(number)
      if (!hymn) return
      event.preventDefault()
      event.stopPropagation()
      const pageElement = (event.target as HTMLElement).closest(
        '[data-harpa-content]'
      ) as HTMLElement | null
      openHymnMenu(hymn, { x: event.clientX, y: event.clientY }, pageElement)
    },
    [openHymnMenu]
  )

  // Keyboard equivalent of the right-click menu, anchored to the focused
  // block rect (never the (0,0) corner), ignored while a drawer/menu is open.
  const handleHymnKeyboardMenu = useCallback(
    (number: number, interactive: boolean, element: HTMLElement) => {
      if (!interactive || isBookOverlayOpen()) return
      const hymn = harpaData.getHymn(number)
      if (!hymn) return
      const rect = element.getBoundingClientRect?.()
      const x = rect && rect.left > 0 ? rect.left : 8
      const y = rect && rect.bottom > 0 ? rect.bottom + 2 : rect && rect.top > 0 ? rect.top : 8
      const pageElement = element.closest('[data-harpa-content]') as HTMLElement | null
      openHymnMenu(hymn, { x, y }, pageElement)
    },
    [openHymnMenu]
  )

  // "Select all" paints the whole page with the same custom highlight used on
  // right-click: the native Electron/blue text selection is never involved.
  const handleSelectPage = () => {
    if (contextPageId != null) setSelectionPageId(contextPageId)
  }

  const renderPage = ({ index, pageNumber, interactive }: BookPageRenderArgs) => {
    const page = pages[index]
    if (!page || page.blocks.length === 0) return null

    return (
      <RenderHarpaPage
        page={page}
        pageNum={pageNumber}
        favoriteNumbers={favoriteNumbers}
        selectionPageId={selectionPageId}
        zoomScale={zoomScale}
        interactive={interactive}
        contextHymnNumber={contextHymn?.number ?? null}
        t={t}
        onHymnContextMenu={handleHymnContextMenu}
        onHymnKeyboardMenu={handleHymnKeyboardMenu}
      />
    )
  }

  const pageFullySelected = contextPageId != null && contextPageId === selectionPageId

  if (!harpaData.getHymn(hymnNumber)) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-text-muted">{t('harpa.not_found')}</p>
        <button
          type="button"
          onClick={onBackToHome}
          className="px-4 py-1.5 rounded-xl bg-input/50 hover:bg-input border border-border text-xs font-semibold text-text transition-all motion-reduce:transition-none motion-reduce:active:scale-100 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {t('header.home')}
        </button>
      </div>
    )
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <BookStage
        totalSpreads={totalSpreads}
        spread={currentSpread}
        onSpreadChange={setCurrentSpread}
        renderPage={renderPage}
        onPaperLayout={handlePaperLayout}
        zoomScale={zoomScale}
        onZoomChange={handleZoomChange}
        homeLabel={t('header.home')}
        indexLabel={t('header.index')}
        toolbar={
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-xl bg-input/40 border border-border text-[11px] font-medium text-text-muted">
              {t('harpa.subtitle')}
            </span>
            <LanguageMenu />
          </div>
        }
        flipHints={{
          next: t('harpa.click_flip_next'),
          nextOverflow: t('harpa.click_flip_end'),
          nextEnd: t('harpa.click_flip_end'),
          prev: t('harpa.click_flip_prev'),
          prevOverflow: t('harpa.click_flip_start'),
          prevStart: t('harpa.click_flip_start')
        }}
        onBackToHome={onBackToHome}
        onOpenIndex={onOpenDrawer}
      />

      {contextMenuPos && contextHymn && (
        <ContextMenu
          x={contextMenuPos.x}
          y={contextMenuPos.y}
          onClose={closeContextMenu}
          items={
            pageFullySelected
              ? [
                  {
                    id: 'copy',
                    label: t('harpa.copy'),
                    onClick: () => copyPageText(contextPageElement)
                  },
                  {
                    id: 'select-all',
                    label: t('harpa.select_all'),
                    onClick: handleSelectPage
                  }
                ]
              : [
                  {
                    id: 'copy',
                    label: t('harpa.copy'),
                    onClick: () => onCopyHymn(contextHymn)
                  },
                  {
                    id: 'bookmark',
                    label: favoriteNumbers.has(contextHymn.number)
                      ? t('harpa.unbookmark')
                      : t('harpa.bookmark'),
                    emoji: '⭐',
                    onClick: () => onToggleFavorite(contextHymn)
                  },
                  {
                    id: 'select-all',
                    label: t('harpa.select_all'),
                    onClick: handleSelectPage
                  },
                  {
                    id: 'share',
                    label: t('harpa.share'),
                    icon: <ShareIcon className="w-3.5 h-3.5" />,
                    onClick: () => handleShareHymn(contextHymn)
                  }
                ]
          }
        />
      )}
    </div>
  )
}

// Locale hook lives only in the HarpaBook parent; pages receive `t` and
// plain values so each rendered leaf does not mount its own i18n listeners.
const RenderHarpaPage: React.FC<{
  page: HarpaPage
  pageNum: number
  favoriteNumbers: Set<number>
  selectionPageId: number | null
  zoomScale: number
  interactive: boolean
  contextHymnNumber: number | null
  t: (path: string, vars?: Record<string, string | number>) => string
  onHymnContextMenu: (hymnNumber: number, interactive: boolean, event: React.MouseEvent) => void
  onHymnKeyboardMenu: (hymnNumber: number, interactive: boolean, element: HTMLElement) => void
}> = React.memo(function RenderHarpaPage({
  page,
  pageNum,
  favoriteNumbers,
  selectionPageId,
  zoomScale,
  interactive,
  contextHymnNumber,
  t,
  onHymnContextMenu,
  onHymnKeyboardMenu
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  // Unzoomed base font per responsive bucket, measured once (the class
  // sizes are fixed by the sm breakpoint) instead of a getComputedStyle
  // read on every fit pass.
  const baseFontCacheRef = useRef(new Map<string, number>())

  const handleBlockKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    hymnNumber: number
  ) => {
    if (event.defaultPrevented || event.repeat) return
    const isContextKey =
      event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar' || isContextKey) {
      event.preventDefault()
      event.stopPropagation()
      onHymnKeyboardMenu(hymnNumber, interactive, event.currentTarget)
    }
  }

  const blockA11yProps = (hymnNumber: number) => ({
    role: interactive ? ('button' as const) : undefined,
    tabIndex: interactive ? 0 : -1,
    'aria-haspopup': interactive ? ('menu' as const) : undefined,
    'aria-expanded': interactive ? contextHymnNumber === hymnNumber : undefined,
    title: `${t('harpa.hymn_label')} ${hymnNumber}`,
    onContextMenu: (e: React.MouseEvent) => onHymnContextMenu(hymnNumber, interactive, e),
    onKeyDown: interactive
      ? (e: React.KeyboardEvent<HTMLElement>) => handleBlockKeyDown(e, hymnNumber)
      : undefined
  })

  // Fit the hymn to the paper height: shrink long hymns so nothing clips,
  // grow into spare height (maximized windows) up to a readability cap.
  // All initial reads (box height, cached base font) happen before the
  // first write; resize/observer bursts collapse to one rAF pass.
  useLayoutEffect(() => {
    const box = boxRef.current
    const content = contentRef.current
    if (!box || !content) return

    let cancelled = false
    let frame: number | null = null

    const update = () => {
      const availableHeight = box.clientHeight
      const bucket = window.innerWidth >= 640 ? 'wide' : 'narrow'
      let baseUnzoomed = baseFontCacheRef.current.get(bucket)
      if (baseUnzoomed == null) {
        content.style.fontSize = ''
        const parsed = parseFloat(window.getComputedStyle(content).fontSize)
        baseUnzoomed =
          Number.isFinite(parsed) && parsed > 0 ? parsed : bucket === 'wide' ? 13 : 12
        baseFontCacheRef.current.set(bucket, baseUnzoomed)
      }

      const base = baseUnzoomed * zoomScale
      const minPx = base * MIN_FIT_SCALE
      const maxPx = base * MAX_FIT_SCALE
      let size = base
      content.style.fontSize = `${size}px`

      for (let i = 0; i < 5; i++) {
        const scale = computeFitScale(content.scrollHeight, availableHeight)
        const next = Math.min(Math.max(size * scale, minPx), maxPx)
        if (Math.abs(next - size) < 0.5) break
        size = next
        content.style.fontSize = `${size}px`
      }
      if (content.style.fontSize !== `${size}px`) content.style.fontSize = `${size}px`
    }

    const schedule = () => {
      if (cancelled || frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        if (!cancelled) update()
      })
    }

    update()

    // Only the box is observed: font changes resize the content, which would
    // retrigger a resize loop if observed too.
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule)
      observer.observe(box)
    }
    window.addEventListener('resize', schedule)
    return () => {
      cancelled = true
      if (frame !== null) cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
      content.style.fontSize = ''
    }
  }, [page, zoomScale])

  const headerHymns =
    page.startHymn === page.endHymn ? String(page.startHymn) : `${page.startHymn}-${page.endHymn}`

  // "Select all" paints every block of this page with the same custom
  // highlight used on right-click; the native text selection is never used.
  const isPageSelected = selectionPageId === pageNum
  const pageSelectedAttr = isPageSelected ? 'true' : undefined

  return (
    <div
      className="flex-1 flex flex-col justify-start h-full overflow-hidden font-serif select-none"
      style={{ color: BOOK_PAPER.ink }}
    >
      {/* Running header */}
      <div
        className="flex items-center justify-between pb-1 mb-2 border-b text-[11px] font-bold uppercase tracking-wider select-none"
        style={{ color: BOOK_PAPER.ink, borderColor: BOOK_PAPER.rule }}
      >
        <span>{pageNum % 2 !== 0 ? pageNum : ''}</span>
        <span className="tracking-widest">
          {t('harpa.title')} {headerHymns}
        </span>
        <span>{pageNum % 2 === 0 ? pageNum : ''}</span>
      </div>

      <div
        ref={boxRef}
        data-scroll-container=""
        style={{
          overflowY: 'auto',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          color: BOOK_PAPER.ink
        }}
        className="flex-1 min-h-0 overflow-hidden [&::-webkit-scrollbar]:hidden flex flex-col justify-start select-none"
      >
        <div
          ref={contentRef}
          data-harpa-content=""
          data-page-id={pageNum}
          className="columns-1 sm:columns-2 gap-5 text-[12px] sm:text-[13px] leading-[1.62] text-justify select-none"
          style={{
            fontFamily: "'Georgia', 'Times New Roman', serif",
            hyphens: 'auto',
            color: BOOK_PAPER.ink
          }}
        >
          {page.blocks.map((block, idx) => {
            if (block.type === 'hymn_head') {
              return (
                <div
                  key={`head-${block.hymnNumber}-${idx}`}
                  {...blockA11yProps(block.hymnNumber)}
                  aria-label={
                    interactive
                      ? `${t('harpa.hymn_label')} ${block.hymnNumber}: ${block.title}`
                      : undefined
                  }
                  data-page-selected={pageSelectedAttr}
                  className={`break-inside-avoid mb-2 mt-3 first:mt-0 text-center rounded transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                    isPageSelected ? 'bg-accent/10' : 'hover:bg-accent/10'
                  }`}
                  style={{ color: BOOK_PAPER.ink }}
                >
                  <div className="text-[9px] font-sans font-bold tracking-[0.28em] uppercase">
                    {t('harpa.hymn_label')}
                  </div>
                  <div className="text-3xl font-serif font-black leading-none mt-0.5">
                    {block.hymnNumber}
                  </div>
                  <div className="text-sm font-serif font-bold mt-1 flex items-center justify-center gap-1.5">
                    {favoriteNumbers.has(block.hymnNumber) && (
                      <span aria-hidden="true" className="inline-block w-1.5 h-1.5 rounded-full bg-amber-600" />
                    )}
                    <span>{block.title}</span>
                  </div>
                  {!harpaData.isHymnTranslated(block.hymnNumber) && (
                    <div className="text-[9px] font-sans uppercase tracking-wider opacity-60 mt-0.5">
                      {t('harpa.original_badge')}
                    </div>
                  )}
                  <div className="w-10 h-[1px] mx-auto mt-1.5" style={{ background: BOOK_PAPER.rule }} />
                </div>
              )
            }

            if (block.type === 'stanza') {
              return (
                <div
                  key={`stanza-${block.hymnNumber}-${block.index}-${idx}`}
                  {...blockA11yProps(block.hymnNumber)}
                  data-page-selected={pageSelectedAttr}
                  className={`break-inside-avoid mb-2 pl-5 rounded transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                    isPageSelected ? 'bg-accent/10' : 'hover:bg-accent/10'
                  }`}
                  style={{ color: BOOK_PAPER.ink }}
                >
                  <span className="font-sans font-bold text-[10px] mr-1.5 align-top">
                    <span className="sr-only">
                      {t('harpa.stanza')} {block.index + 1}:{' '}
                    </span>
                    <span aria-hidden="true">{block.index + 1}</span>
                  </span>{' '}
                  <span style={{ whiteSpace: 'pre-line' }}>{block.lines.join('\n')}</span>
                </div>
              )
            }

            return (
              <div
                key={`chorus-${block.hymnNumber}-${idx}`}
                {...blockA11yProps(block.hymnNumber)}
                data-page-selected={pageSelectedAttr}
                className={`break-inside-avoid mb-2 pl-8 italic rounded transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                  isPageSelected ? 'bg-accent/10' : 'hover:bg-accent/10'
                }`}
                style={{ color: BOOK_PAPER.ink }}
              >
                <span className="font-sans font-bold text-[10px] not-italic mr-1.5 align-top uppercase">
                  {t('harpa.chorus')}
                </span>{' '}
                <span style={{ whiteSpace: 'pre-line' }}>{block.lines.join('\n')}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
})
