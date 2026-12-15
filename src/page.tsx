import React, { useState, useCallback, useEffect, useRef } from 'react'
import { useExtensionVisibility } from 'momai:sdk'
import { HomeView } from './components/HomeView'
import { RealisticBook } from './components/RealisticBook'
import { BookmarksView } from './components/BookmarksView'
import { BibleDrawer } from './components/BibleDrawer'
import { HarpaBook } from './components/HarpaBook'
import { HarpaDrawer } from './components/HarpaDrawer'
import { bibleStorage } from './services/storage'
import { shareVerse, shareHymn, copyVerse, copyHymn } from './services/share-verse'
import { bibleData } from './services/bible-data'
import { harpaData } from './services/harpa-data'
import pageBackground from '../assets/backgrounds/page-bg.png'
import { useBibleI18n } from './services/i18n'
import { useBibleLanguage } from './services/useBibleLanguage'
import { getBibleLanguage } from './services/bible-languages'
import type { ReadingProgress } from './types/reading'
import type { BibleVerse } from './types/bible'
import type { HarpaHymn } from './types/harpa'

type PageTab = 'home' | 'reading' | 'bookmarks' | 'harpa'

interface CopyFeedback {
  /** Locale key resolved through `t` at render time, so a locale switch retranslates a visible toast. */
  messageKey: string
  tone: 'success' | 'error'
}

const COPY_FEEDBACK_TIMEOUT_MS = 2500

export interface EscapeNavigationContext {
  activeTab: PageTab
  isDrawerOpen: boolean
  isHarpaDrawerOpen: boolean
  hasOpenMenuOrDialog?: boolean
}

function escapeTargetBlocksHome(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as {
    closest?: unknown
    isContentEditable?: unknown
    getAttribute?: unknown
  }
  if (el.isContentEditable === true) return true
  if (typeof el.closest !== 'function') return false
  const closest = (el.closest as (selector: string) => unknown).bind(el)
  if (closest('input, textarea, select, dialog, [role="dialog"], [role="menu"]')) return true
  const editable = closest('[contenteditable]') as { getAttribute?: unknown } | null
  return Boolean(
    editable &&
      typeof editable.getAttribute === 'function' &&
      (editable.getAttribute as (name: string) => string | null).call(
        editable,
        'contenteditable'
      ) !== 'false'
  )
}

function hasOpenMenuOrDialog(): boolean {
  if (typeof document === 'undefined') return false
  return Array.from(
    document.querySelectorAll('dialog[open], [role="dialog"], [role="menu"]')
  ).some((el) => el.getAttribute('aria-hidden') !== 'true')
}

/**
 * The page-level Escape shortcut must never compete with overlays that own
 * the key: drawers close themselves, menus/dialogs (including the ones
 * rendered by book components into portals) close themselves, and text
 * inputs keep Escape for clearing/blur. An event already handled upstream
 * (`defaultPrevented`, e.g. a capture-phase drawer handler) also wins.
 */
export function shouldReturnHomeOnEscape(
  event: { key: string; defaultPrevented?: boolean; target?: unknown },
  context: EscapeNavigationContext
): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) return false
  if (context.activeTab === 'home') return false
  if (context.isDrawerOpen || context.isHarpaDrawerOpen) return false
  if (context.hasOpenMenuOrDialog) return false
  return !escapeTargetBlocksHome(event.target)
}

export const BiblePage: React.FC<{ isActive?: boolean; locale?: string }> = ({
  isActive = true,
  locale: propLocale
}) => {
  useExtensionVisibility(isActive, 'momai-biblia-sagrada')
  const { t, getBookName } = useBibleI18n(propLocale)
  // Re-renders reading state (book names, verses) on Bible language switches
  const { languageId } = useBibleLanguage()
  const translationShort = getBibleLanguage(languageId).translationShort
  const [activeTab, setActiveTab] = useState<'home' | 'reading' | 'bookmarks' | 'harpa'>('home')
  const [lastReading, setLastReading] = useState<ReadingProgress>(() => bibleStorage.getLastReading())

  // Current reading passage
  const [currentBookId, setCurrentBookId] = useState<number>(() => lastReading.bookId || 43)
  const [currentChapter, setCurrentChapter] = useState<number>(() => lastReading.chapter || 1)
  const [highlightVerse, setHighlightVerse] = useState<number | undefined>(undefined)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [bookmarkedSet, setBookmarkedSet] = useState<Set<number>>(() => {
    const bms = bibleStorage.getBookmarks()
    const set = new Set<number>()
    bms.forEach((b) => {
      if (b.bookId === (lastReading.bookId || 43) && b.chapter === (lastReading.chapter || 1)) {
        set.add(b.verse)
      }
    })
    return set
  })

  // Harpa Cristã reading state
  const [currentHymn, setCurrentHymn] = useState<number>(() => bibleStorage.getLastHymn())
  const [isHarpaDrawerOpen, setIsHarpaDrawerOpen] = useState(false)
  const [hymnFavorites, setHymnFavorites] = useState<Set<number>>(
    () => new Set(bibleStorage.getHymnFavorites())
  )

  // Accessible feedback for copy actions owned by this page (the book
  // components only invoke the callbacks and stay feedback-agnostic).
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedback | null>(null)
  const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyAttemptRef = useRef(0)
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current)
        copyFeedbackTimerRef.current = null
      }
    }
  }, [])

  // Latest book/chapter for the hydration listener without re-subscribing
  const currentBookIdRef = useRef(currentBookId)
  const currentChapterRef = useRef(currentChapter)
  useEffect(() => {
    currentBookIdRef.current = currentBookId
  }, [currentBookId])
  useEffect(() => {
    currentChapterRef.current = currentChapter
  }, [currentChapter])

  // Sync bookmarks for active book and chapter
  const refreshBookmarksForChapter = useCallback((bId: number, ch: number) => {
    const bms = bibleStorage.getBookmarks()
    const set = new Set<number>()
    bms.forEach((b) => {
      if (b.bookId === bId && b.chapter === ch) {
        set.add(b.verse)
      }
    })
    setBookmarkedSet(set)
  }, [])

  // Sync state whenever lastReading is updated
  const refreshLastReading = useCallback(() => {
    const latest = bibleStorage.getLastReading()
    setLastReading(latest)
  }, [])

  // Keep the local view in sync with bookmarks/progress stored by the worker
  // (the same data the AI tools use).
  useEffect(() => {
    const stopSync = bibleStorage.initDataSync()
    const unsubscribe = bibleStorage.onHydrated(() => {
      refreshLastReading()
      refreshBookmarksForChapter(currentBookIdRef.current, currentChapterRef.current)
    })
    return () => {
      unsubscribe()
      stopSync()
    }
  }, [refreshBookmarksForChapter, refreshLastReading])

  // Check pending navigation from widgets / external triggers
  useEffect(() => {
    const checkPending = () => {
      try {
        const raw = sessionStorage.getItem('momai_biblia_pending_nav')
        if (raw) {
          sessionStorage.removeItem('momai_biblia_pending_nav')
          const nav = JSON.parse(raw)
          if (nav.bookId && nav.chapter) {
            handleNavigateToPassage(nav.bookId, nav.chapter, nav.verse)
          }
        }
      } catch {
        // A malformed pending-navigation payload is simply ignored; the
        // reader opens on the last reading position instead.
      }
    }

    checkPending()

    const handleNavigateEvent = (e: Event) => {
      const customEv = e as CustomEvent<{
        bookId?: number
        chapter?: number
        verse?: number
        tab?: 'reading' | 'home' | 'bookmarks' | 'harpa'
      }>
      if (customEv.detail) {
        const { bookId, chapter, verse, tab } = customEv.detail
        if (bookId && chapter) {
          handleNavigateToPassage(bookId, chapter, verse)
        } else if (tab) {
          setActiveTab(tab)
        }
      }
    }

    window.addEventListener('momai_biblia_navigate', handleNavigateEvent)
    return () => {
      window.removeEventListener('momai_biblia_navigate', handleNavigateEvent)
    }
  }, [])

  // Handle Escape key to return to home view from reading/harpa/bookmarks.
  // One stable subscription reads the latest tab/drawer state from refs, so
  // re-renders never stack duplicate listeners, and overlays that already
  // handled the key (preventDefault, open menu/dialog, text inputs) win.
  const activeTabRef = useRef(activeTab)
  const isDrawerOpenRef = useRef(isDrawerOpen)
  const isHarpaDrawerOpenRef = useRef(isHarpaDrawerOpen)
  useEffect(() => {
    activeTabRef.current = activeTab
    isDrawerOpenRef.current = isDrawerOpen
    isHarpaDrawerOpenRef.current = isHarpaDrawerOpen
  })
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const shouldGoHome = shouldReturnHomeOnEscape(e, {
        activeTab: activeTabRef.current,
        isDrawerOpen: isDrawerOpenRef.current,
        isHarpaDrawerOpen: isHarpaDrawerOpenRef.current,
        hasOpenMenuOrDialog: hasOpenMenuOrDialog()
      })
      if (!shouldGoHome) return
      setActiveTab('home')
      refreshLastReading()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [refreshLastReading])

  // Navigation handlers: both entry points move to a passage and persist
  // it as the last reading position; they differ only in whether the verse
  // is highlighted and whether the reading tab is opened.
  const goToPassage = (
    bookId: number,
    chapter: number,
    verse: number | undefined,
    options: { highlight: boolean; openReading: boolean }
  ) => {
    setCurrentBookId(bookId)
    setCurrentChapter(chapter)
    setHighlightVerse(options.highlight ? verse : undefined)
    if (options.openReading) setActiveTab('reading')
    refreshBookmarksForChapter(bookId, chapter)

    const b = bibleData.getBookById(bookId)
    if (b) {
      bibleStorage.setLastReading({
        bookId,
        bookName: b.name,
        bookAbbrev: b.abbrev,
        testament: b.testament,
        chapter,
        verse,
        updatedAt: Date.now()
      })
      refreshLastReading()
    }
  }

  const handleNavigateToPassage = (bookId: number, chapter: number, verse?: number) =>
    goToPassage(bookId, chapter, verse, { highlight: true, openReading: true })

  const handleNavigateChapter = (bookId: number, chapter: number, verse?: number) =>
    goToPassage(bookId, chapter, verse, { highlight: false, openReading: false })

  const handleToggleBookmark = (verse: BibleVerse) => {
    const isMarked = bookmarkedSet.has(verse.verse)
    if (isMarked) {
      bibleStorage.removeBookmark(`${verse.bookAbbrev}-${verse.chapter}-${verse.verse}`)
      setBookmarkedSet((prev) => {
        const next = new Set(prev)
        next.delete(verse.verse)
        return next
      })
    } else {
      bibleStorage.addBookmark({
        bookId: verse.bookId,
        bookName: verse.bookName,
        bookAbbrev: verse.bookAbbrev,
        testament: verse.testament,
        chapter: verse.chapter,
        verse: verse.verse,
        text: verse.text
      })
      setBookmarkedSet((prev) => new Set(prev).add(verse.verse))
    }
  }

  const showCopyFeedback = (feedback: CopyFeedback) => {
    if (copyFeedbackTimerRef.current) {
      clearTimeout(copyFeedbackTimerRef.current)
      copyFeedbackTimerRef.current = null
    }
    setCopyFeedback(feedback)
    copyFeedbackTimerRef.current = setTimeout(() => {
      copyFeedbackTimerRef.current = null
      setCopyFeedback(null)
    }, COPY_FEEDBACK_TIMEOUT_MS)
  }

  // Runs one clipboard attempt and reports its real outcome. A newer copy
  // supersedes any in-flight attempt, and nothing updates state after the
  // page unmounted (the mount effect above clears the pending timer).
  const runCopy = async (
    copy: () => Promise<boolean>,
    successKey: string,
    errorKey: string
  ) => {
    const attempt = ++copyAttemptRef.current
    if (copyFeedbackTimerRef.current) {
      clearTimeout(copyFeedbackTimerRef.current)
      copyFeedbackTimerRef.current = null
    }
    let copied = false
    try {
      copied = await copy()
    } catch {
      copied = false
    }
    if (!isMountedRef.current || attempt !== copyAttemptRef.current) return
    showCopyFeedback(
      copied
        ? { messageKey: successKey, tone: 'success' }
        : { messageKey: errorKey, tone: 'error' }
    )
  }

  const handleShareVerse = (verse: BibleVerse) => {
    void shareVerse(verse, getBookName(verse.bookId, verse.bookName), translationShort)
  }

  const handleCopyVerse = (verse: BibleVerse) => {
    void runCopy(
      () => copyVerse(verse, getBookName(verse.bookId, verse.bookName), translationShort),
      'reading.copied',
      'reading.copy_error'
    )
  }

  const handleNavigateToHymn = (hymnNumber: number) => {
    if (!harpaData.getHymn(hymnNumber)) return
    setCurrentHymn(hymnNumber)
    setActiveTab('harpa')
    bibleStorage.setLastHymn(hymnNumber)
  }

  const handleToggleHymnFavorite = (hymn: HarpaHymn) => {
    if (hymnFavorites.has(hymn.number)) {
      bibleStorage.removeHymnFavorite(hymn.number)
      setHymnFavorites((prev) => {
        const next = new Set(prev)
        next.delete(hymn.number)
        return next
      })
    } else {
      bibleStorage.addHymnFavorite(hymn.number)
      setHymnFavorites((prev) => new Set(prev).add(hymn.number))
    }
  }

  const handleRemoveHymnFavorite = (hymnNumber: number) => {
    bibleStorage.removeHymnFavorite(hymnNumber)
    setHymnFavorites((prev) => {
      const next = new Set(prev)
      next.delete(hymnNumber)
      return next
    })
  }

  const handleShareHymn = (hymn: HarpaHymn) => {
    void shareHymn(hymn, t('harpa.hymn_label'), t('harpa.chorus'))
  }

  const handleCopyHymn = (hymn: HarpaHymn) => {
    void runCopy(
      () => copyHymn(hymn, t('harpa.hymn_label'), t('harpa.chorus')),
      'harpa.copied',
      'harpa.copy_error'
    )
  }

  const currentBook = bibleData.getBookById(currentBookId) || bibleData.getBookById(43)!

  return (
    <div className="relative h-full max-h-screen overflow-hidden bg-bg text-text flex flex-col font-sans">
      {/* Crisp photograph: the image is never blurred (blur read as a foggy,
          washed-out screen). Dimming comes from a scrim painted with the theme
          background token, so the text keeps the contrast the theme designed
          and the photograph stays sharp and colorful. */}
      <div
        aria-hidden="true"
        data-page-backdrop=""
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `url(${pageBackground})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          filter: 'saturate(0.9)'
        }}
      />
      <div
        aria-hidden="true"
        data-page-scrim=""
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundColor: 'rgb(var(--bg-main) / 0.5)' }}
      />

      {/* 1. Tela Inicial (Sem Navbar superior, 100% fiel ao print) */}
      {activeTab === 'home' && (
        <div data-page-layer="" className="relative flex-1 min-h-0 overflow-hidden flex flex-col justify-center">
          <HomeView
            onNavigateToPassage={handleNavigateToPassage}
            onOpenBookmarks={() => setActiveTab('bookmarks')}
            onOpenHarpa={() => handleNavigateToHymn(1)}
            onNavigateToHymn={handleNavigateToHymn}
            lastReading={lastReading}
          />
        </div>
      )}

      {/* 2. Tela de Leitura: Bíblia Realista Aberta com Zíper e 2 Colunas (Conforme Foto 2) */}
      {activeTab === 'reading' && (
        <div data-page-layer="" className="relative flex-1 min-h-0 flex flex-col">
          <RealisticBook
            book={currentBook}
            chapter={currentChapter}
            highlightedVerse={highlightVerse}
            bookmarkedSet={bookmarkedSet}
            onToggleBookmark={handleToggleBookmark}
            onCopyVerse={handleCopyVerse}
            onShareVerse={handleShareVerse}
            onNavigateChapter={handleNavigateChapter}
            onOpenDrawer={() => setIsDrawerOpen(true)}
            onBackToHome={() => {
              setActiveTab('home')
              refreshLastReading()
            }}
          />
        </div>
      )}

      {/* 2b. Harpa Cristã: mesmo livro realista, mesmas cores e paginação da Bíblia */}
      {activeTab === 'harpa' && (
        <div data-page-layer="" className="relative flex-1 min-h-0 flex flex-col">
          <HarpaBook
            hymnNumber={currentHymn}
            favoriteNumbers={hymnFavorites}
            onNavigateHymn={handleNavigateToHymn}
            onToggleFavorite={handleToggleHymnFavorite}
            onCopyHymn={handleCopyHymn}
            onShareHymn={handleShareHymn}
            onOpenDrawer={() => setIsHarpaDrawerOpen(true)}
            onBackToHome={() => setActiveTab('home')}
          />
        </div>
      )}

      {/* 3. Tela de Marcadores e Favoritos */}
      {activeTab === 'bookmarks' && (
        <div data-page-layer="" className="relative flex-1 min-h-0 overflow-y-auto custom-scrollbar">
          <style>{`
            .custom-scrollbar {
              scrollbar-width: thin;
              scrollbar-color: rgb(var(--text-muted) / 0.5) transparent;
            }
            .custom-scrollbar::-webkit-scrollbar {
              width: 8px;
            }
            .custom-scrollbar::-webkit-scrollbar-track {
              background: transparent;
            }
            .custom-scrollbar::-webkit-scrollbar-thumb {
              background: rgb(var(--text-muted) / 0.5);
              border-radius: 4px;
            }
            .custom-scrollbar::-webkit-scrollbar-thumb:hover {
              background: rgb(var(--text-muted) / 0.75);
            }
          `}</style>
          <div className="max-w-4xl mx-auto p-4 sm:p-6">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-border">
              <button
                onClick={() => {
                  setActiveTab('home')
                  refreshLastReading()
                }}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-input/50 hover:bg-input border border-border text-xs font-semibold text-text transition-all active:scale-95 cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
                <span>{t('header.home')}</span>
              </button>
            </div>

            <BookmarksView
              onNavigateToPassage={handleNavigateToPassage}
              onStartReading={() => handleNavigateToPassage(currentBookId, currentChapter, highlightVerse)}
              favoriteHymns={Array.from(hymnFavorites)}
              onNavigateToHymn={handleNavigateToHymn}
              onRemoveHymnFavorite={handleRemoveHymnFavorite}
            />
          </div>
        </div>
      )}

      {/* Copy feedback: announced politely to assistive tech in the active
          locale, for both successful and failed clipboard attempts. */}
      {copyFeedback && (
        <div
          role="status"
          aria-live="polite"
          data-copy-feedback={copyFeedback.tone}
          className="absolute bottom-4 left-1/2 z-[60] -translate-x-1/2 pointer-events-none rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-text shadow-2xl"
        >
          {t(copyFeedback.messageKey)}
        </div>
      )}

      {/* Índice Bíblico Lateral Compacto */}
      <BibleDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentBookId={currentBookId}
        currentChapter={currentChapter}
        onSelectPassage={handleNavigateToPassage}
      />

      {/* Índice da Harpa Cristã (1 a 640) com busca e favoritos */}
      <HarpaDrawer
        isOpen={isHarpaDrawerOpen}
        onClose={() => setIsHarpaDrawerOpen(false)}
        currentHymn={currentHymn}
        favoriteNumbers={hymnFavorites}
        onSelectHymn={handleNavigateToHymn}
      />
    </div>
  )
}

export default BiblePage
