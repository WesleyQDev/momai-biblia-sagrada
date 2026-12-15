import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bibleStorage } from '../services/storage'
import { harpaData } from '../services/harpa-data'
import { copyTextToClipboard } from '../services/share-verse'
import { useBibleI18n } from '../services/i18n'
import { useHarpaLanguage } from '../services/useHarpaLanguage'
import ContextMenu from './ContextMenu'
import type { BibleBookmark } from '../types/bookmarks'
import type { Testament } from '../types/bible'
import type { HarpaHymn } from '../types/harpa'

interface BookmarksViewProps {
  onNavigateToPassage: (bookId: number, chapter: number, verse: number) => void
  onStartReading: () => void
  favoriteHymns: number[]
  onNavigateToHymn: (hymnNumber: number) => void
  onRemoveHymnFavorite: (hymnNumber: number) => void
}

type BookmarkFilter = Testament | 'ALL' | 'HARPA'

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

const TrashIcon = () => (
  <svg
    aria-hidden="true"
    focusable="false"
    className="w-4 h-4"
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    strokeWidth="2"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
    />
  </svg>
)

interface BookmarkCardProps {
  bookmark: BibleBookmark
  formattedDate: string
  testamentLabel: string
  openLabel: string
  removeLabel: string
  bookLabel: string
  onOpen: (bookmark: BibleBookmark) => void
  onRemove: (id: string) => void
  onContextMenu: (bookmark: BibleBookmark, x: number, y: number) => void
}

// The open action is a real button; the remove button is its sibling, never
// nested inside it, so keyboard users get one tab stop per action and
// Enter/Space activate exactly once.
const BookmarkCard = memo(function BookmarkCard({
  bookmark,
  formattedDate,
  testamentLabel,
  openLabel,
  removeLabel,
  bookLabel,
  onOpen,
  onRemove,
  onContextMenu
}: BookmarkCardProps) {
  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onContextMenu(bookmark, e.clientX, e.clientY)
      }}
      className="group p-5 rounded-2xl border border-border bg-card hover:border-accent/40 shadow-glass-sm transition-all motion-reduce:transition-none duration-300 flex flex-col space-y-3"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-text">{bookLabel}</span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-input/60 text-text-muted border border-border">
            {testamentLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-muted">{formattedDate}</span>
          <button
            type="button"
            onClick={() => onRemove(bookmark.id)}
            title={removeLabel}
            aria-label={removeLabel}
            className={`p-1 rounded-lg text-text-muted hover:text-text hover:bg-input transition-colors motion-reduce:transition-none cursor-pointer ${FOCUS_RING}`}
          >
            <TrashIcon />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpen(bookmark)}
        aria-label={`${bookLabel}: ${openLabel}`}
        className={`w-full text-left cursor-pointer rounded-xl flex flex-col space-y-3 ${FOCUS_RING}`}
      >
        <span className="block text-sm font-serif italic text-text leading-relaxed transition-colors motion-reduce:transition-none">
          "{bookmark.text}"
        </span>

        <span className="flex items-center text-xs font-semibold text-text-muted group-hover:text-accent transition-colors motion-reduce:transition-none pt-1">
          <span>{openLabel}</span>
          <svg
            aria-hidden="true"
            focusable="false"
            className="w-3.5 h-3.5 ml-1 group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0 transition-transform motion-reduce:transition-none"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth="2"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </span>
      </button>
    </div>
  )
})

interface HymnFavoriteRowProps {
  hymn: HarpaHymn
  hymnLabel: string
  removeLabel: string
  onNavigate: (hymnNumber: number) => void
  onRemove: (hymnNumber: number) => void
}

const HymnFavoriteRow = memo(function HymnFavoriteRow({
  hymn,
  hymnLabel,
  removeLabel,
  onNavigate,
  onRemove
}: HymnFavoriteRowProps) {
  return (
    <div className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-card hover:border-accent/40 shadow-glass-sm transition-all motion-reduce:transition-none duration-300">
      <button
        type="button"
        onClick={() => onNavigate(hymn.number)}
        className={`flex flex-1 items-center gap-2 min-w-0 text-left cursor-pointer rounded-lg ${FOCUS_RING}`}
      >
        <span className="text-sm font-bold text-text shrink-0">
          {hymnLabel} {hymn.number}
        </span>
        <span className="text-sm text-text-muted truncate">{hymn.title}</span>
      </button>

      <button
        type="button"
        onClick={() => onRemove(hymn.number)}
        title={removeLabel}
        aria-label={removeLabel}
        className={`p-1 shrink-0 rounded-lg text-text-muted hover:text-text hover:bg-input transition-colors motion-reduce:transition-none cursor-pointer ${FOCUS_RING}`}
      >
        <TrashIcon />
      </button>
    </div>
  )
})

export const BookmarksView: React.FC<BookmarksViewProps> = ({
  onNavigateToPassage,
  onStartReading,
  favoriteHymns,
  onNavigateToHymn,
  onRemoveHymnFavorite
}) => {
  const { locale, t, getBookName } = useBibleI18n()
  useHarpaLanguage()
  const [bookmarks, setBookmarks] = useState<BibleBookmark[]>([])
  const [filter, setFilter] = useState<BookmarkFilter>('ALL')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; bookmark: BibleBookmark } | null>(null)
  const [copyFeedback, setCopyFeedback] = useState<'copied' | 'error' | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    const refresh = () => setBookmarks(bibleStorage.getBookmarks())
    refresh()
    return bibleStorage.onHydrated(refresh)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const showCopyFeedback = useCallback((result: 'copied' | 'error') => {
    if (!mountedRef.current) return
    setCopyFeedback(result)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setCopyFeedback(null)
    }, 2500)
  }, [])

  const handleCopy = useCallback(
    (b: BibleBookmark) => {
      const text = `"${b.text}" (${getBookName(b.bookId, b.bookName)} ${b.chapter}:${b.verse})`
      setContextMenu(null)
      void copyTextToClipboard(text).then((ok) => {
        showCopyFeedback(ok ? 'copied' : 'error')
      })
    },
    [getBookName, showCopyFeedback]
  )

  const handleOpen = useCallback(
    (b: BibleBookmark) => {
      onNavigateToPassage(b.bookId, b.chapter, b.verse)
      setContextMenu(null)
    },
    [onNavigateToPassage]
  )

  const handleRemove = useCallback((id: string) => {
    bibleStorage.removeBookmark(id)
    setBookmarks(bibleStorage.getBookmarks())
    setContextMenu(null)
  }, [])

  const handleContextMenu = useCallback((bookmark: BibleBookmark, x: number, y: number) => {
    setContextMenu({ x, y, bookmark })
  }, [])

  const filtered = useMemo(
    () =>
      bookmarks.filter((b) => {
        if (filter === 'HARPA') return false
        if (filter !== 'ALL' && b.testament !== filter) return false
        return true
      }),
    [bookmarks, filter]
  )

  const showVerseList = filter !== 'HARPA'
  const showHymns = filter === 'ALL' || filter === 'HARPA'

  const favoriteHymnList = useMemo(
    () =>
      [...favoriteHymns]
        .sort((a, b) => a - b)
        .map((number) => harpaData.getHymn(number))
        .filter((hymn): hymn is HarpaHymn => Boolean(hymn)),
    [favoriteHymns]
  )

  const filterOptions = useMemo(
    () =>
      [
        { id: 'ALL', label: t('bookmarks.filter_all') },
        { id: 'AT', label: t('bookmarks.filter_ot') },
        { id: 'NT', label: t('bookmarks.filter_nt') },
        { id: 'HARPA', label: t('bookmarks.filter_harpa') }
      ] as const,
    [t]
  )

  return (
    <div className="w-full space-y-6 animate-fade-in motion-reduce:animate-none pb-16 text-text">
      {/* Header and Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-serif font-bold text-text">{t('bookmarks.title')}</h2>
            <span aria-hidden="true" className="text-2xl leading-none select-none">
              ⭐
            </span>
          </div>
          <p className="text-xs text-text-muted">
            {bookmarks.length === 1
              ? t('bookmarks.subtitle_one')
              : t('bookmarks.subtitle_other', { count: bookmarks.length })}
          </p>
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto">
          {/* Testament and Harpa Filters */}
          <div
            role="group"
            aria-label={t('bookmarks.title')}
            className="flex items-center gap-2 p-1 rounded-xl bg-input/40 border border-border text-xs"
          >
            {filterOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all motion-reduce:transition-none cursor-pointer ${FOCUS_RING} ${
                  filter === option.id
                    ? 'bg-card text-text shadow-sm border border-border'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" className="min-h-[1.25rem] text-xs font-medium text-text">
        {copyFeedback
          ? t(copyFeedback === 'copied' ? 'reading.copied' : 'reading.copy_error')
          : ''}
      </div>

      {/* Bookmarks List */}
      {showVerseList &&
        (filtered.length === 0 ? (
          <div className="p-12 text-center rounded-2xl border border-dashed border-border bg-card/40 flex flex-col items-center justify-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-input/50 flex items-center justify-center text-text-muted">
              <svg
                aria-hidden="true"
                focusable="false"
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth="2"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
              </svg>
            </div>
            <h3 className="text-sm font-bold text-text">{t('bookmarks.empty_title')}</h3>
            <p className="text-xs text-text-muted max-w-sm">
              {filter !== 'ALL'
                ? t('bookmarks.empty_filtered')
                : t('bookmarks.empty_desc')}
            </p>
            <button
              type="button"
              onClick={onStartReading}
              className={`mt-2 px-4 py-2 rounded-xl bg-input hover:bg-input/80 border border-border text-xs font-semibold text-text transition-colors motion-reduce:transition-none cursor-pointer ${FOCUS_RING}`}
            >
              {t('bookmarks.go_reading')}
            </button>
          </div>
        ) : (
        <ul className="space-y-3 list-none p-0 m-0">
          {filtered.map((b) => (
            <li key={b.id}>
              <BookmarkCard
                bookmark={b}
                formattedDate={new Date(b.createdAt).toLocaleDateString(locale)}
                testamentLabel={b.testament === 'AT' ? t('bookmarks.filter_ot') : t('bookmarks.filter_nt')}
                openLabel={t('bookmarks.open_context')}
                removeLabel={t('bookmarks.remove')}
                bookLabel={`${getBookName(b.bookId, b.bookName)} ${b.chapter}:${b.verse}`}
                onOpen={handleOpen}
                onRemove={handleRemove}
                onContextMenu={handleContextMenu}
              />
            </li>
          ))}
        </ul>
        ))}

      {/* Harpa Cristã favorite hymns */}
      {showHymns && (
        <section className="space-y-3 pt-6 border-t border-border">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-serif font-bold text-text">{t('bookmarks.hymns_title')}</h3>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-input/60 text-text-muted border border-border">
            {favoriteHymnList.length}
          </span>
        </div>

        {favoriteHymnList.length === 0 ? (
          <p className="text-xs text-text-muted">{t('bookmarks.hymns_empty')}</p>
        ) : (
          <ul className="space-y-2 list-none p-0 m-0">
            {favoriteHymnList.map((hymn) => (
              <li key={hymn.number}>
                <HymnFavoriteRow
                  hymn={hymn}
                  hymnLabel={t('harpa.hymn_label')}
                  removeLabel={t('bookmarks.remove_hymn')}
                  onNavigate={onNavigateToHymn}
                  onRemove={onRemoveHymnFavorite}
                />
              </li>
            ))}
          </ul>
        )}
        </section>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          items={[
            {
              id: 'open',
              label: t('bookmarks.open_context'),
              onClick: () => handleOpen(contextMenu.bookmark)
            },
            {
              id: 'copy',
              label: t('bookmarks.copy_verse'),
              shortcut: 'Ctrl+C',
              onClick: () => handleCopy(contextMenu.bookmark)
            },
            {
              id: 'remove',
              label: t('bookmarks.remove'),
              danger: true,
              onClick: () => handleRemove(contextMenu.bookmark.id)
            }
          ]}
        />
      )}
    </div>
  )
}
