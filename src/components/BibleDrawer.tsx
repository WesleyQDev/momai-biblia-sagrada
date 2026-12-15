import React, { useRef, useState } from 'react'
import { bibleData } from '../services/bible-data'
import { useBibleI18n } from '../services/i18n'
import { OverlayPortal, useDialogFocusTrap } from './OverlayPortal'
import type { BibleBookInfo, Testament } from '../types/bible'

interface BibleDrawerProps {
  isOpen: boolean
  onClose: () => void
  currentBookId: number
  currentChapter: number
  onSelectPassage: (bookId: number, chapter: number, verse?: number) => void
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

function testamentOfBook(bookId: number): Testament {
  const current = bibleData.getBookById(bookId)
  return current ? current.testament : 'NT'
}

export const BibleDrawer: React.FC<BibleDrawerProps> = ({
  isOpen,
  onClose,
  currentBookId,
  currentChapter,
  onSelectPassage
}) => {
  const { t, getBookName } = useBibleI18n()
  const [activeTestament, setActiveTestament] = useState<Testament>(() =>
    testamentOfBook(currentBookId)
  )
  const [selectedBook, setSelectedBook] = useState<BibleBookInfo | null>(null)
  const [prevIsOpen, setPrevIsOpen] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  const bookListRef = useRef<HTMLDivElement>(null)
  const chapterGridRef = useRef<HTMLDivElement>(null)
  const prevSelectedBookRef = useRef<BibleBookInfo | null>(null)

  // Reset the view whenever the drawer (re)opens: back to the book list, on
  // the testament of the book currently being read. Also clear the selected
  // book on close so a reopen can never land on a stale chapter grid.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setSelectedBook(null)
      setActiveTestament(testamentOfBook(currentBookId))
    } else {
      setSelectedBook(null)
    }
  }

  useDialogFocusTrap(drawerRef, isOpen)

  React.useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (selectedBook) {
          setSelectedBook(null)
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, selectedBook, onClose])

  // Keep focus inside the drawer when switching between the book list and the
  // chapter grid (the previously focused button unmounts on navigation).
  React.useEffect(() => {
    if (!isOpen) {
      prevSelectedBookRef.current = selectedBook
      return
    }
    const prevSelectedBook = prevSelectedBookRef.current
    prevSelectedBookRef.current = selectedBook
    if (prevSelectedBook && !selectedBook) {
      bookListRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    } else if (!prevSelectedBook && selectedBook) {
      chapterGridRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    }
  }, [isOpen, selectedBook])

  if (!isOpen) return null

  const books =
    activeTestament === 'AT'
      ? bibleData.getOldTestamentBooks()
      : bibleData.getNewTestamentBooks()

  const handleSelectBook = (book: BibleBookInfo) => {
    setSelectedBook(book)
  }

  const handleSelectChapter = (ch: number) => {
    if (!selectedBook) return
    onSelectPassage(selectedBook.id, ch, undefined)
    onClose()
  }

  return (
    <OverlayPortal legacyTopPx={48}>
      <div className="absolute inset-0 z-50 flex justify-end pointer-events-auto">
        {/* Backdrop */}
        <div
          aria-hidden="true"
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity animate-fade-in motion-reduce:animate-none"
        />

        {/* Drawer Container (dentro da área da extensão, abaixo da titlebar) */}
        <aside
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bible-drawer-title"
          tabIndex={-1}
          style={{ height: '100%' }}
          className="relative z-10 w-full max-w-sm bg-card border-l border-border shadow-2xl flex flex-col animate-slide-in-up motion-reduce:animate-none focus:outline-none"
        >
          {/* Header Superior Limpo */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border/70 bg-card shrink-0">
            <h2 id="bible-drawer-title" className="text-base font-serif font-bold text-text">
              {selectedBook ? getBookName(selectedBook.id, selectedBook.name) : t('drawer.title')}
            </h2>

            <div className="flex items-center space-x-2">
              {selectedBook && (
                <button
                  onClick={() => setSelectedBook(null)}
                  className={`text-xs text-text-muted hover:text-text px-2 py-1 rounded-lg bg-input/60 transition-colors cursor-pointer ${FOCUS_RING}`}
                >
                  {t('drawer.all_books')}
                </button>
              )}
              <button
                onClick={onClose}
                aria-label={t('drawer.close')}
                title={t('drawer.close')}
                className={`p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-input transition-colors cursor-pointer ${FOCUS_RING}`}
              >
                <svg aria-hidden="true" focusable="false" className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Alternador de Testamento (Minimalista) */}
          {!selectedBook && (
            <div className="px-6 pt-3 pb-2 border-b border-border/50">
              <div role="group" aria-label={t('drawer.title')} className="flex rounded-xl bg-input/40 p-1 border border-border/60">
                <button
                  type="button"
                  aria-pressed={activeTestament === 'AT'}
                  onClick={() => setActiveTestament('AT')}
                  className={`flex-1 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${FOCUS_RING} ${
                    activeTestament === 'AT'
                      ? 'bg-card text-text shadow-sm border border-border/60'
                      : 'text-text-muted hover:text-text'
                  }`}
                >
                  {t('drawer.ot_count', { count: bibleData.getOldTestamentBooks().length })}
                </button>
                <button
                  type="button"
                  aria-pressed={activeTestament === 'NT'}
                  onClick={() => setActiveTestament('NT')}
                  className={`flex-1 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${FOCUS_RING} ${
                    activeTestament === 'NT'
                      ? 'bg-card text-text shadow-sm border border-border/60'
                      : 'text-text-muted hover:text-text'
                  }`}
                >
                  {t('drawer.nt_count', { count: bibleData.getNewTestamentBooks().length })}
                </button>
              </div>
            </div>
          )}

          {/* Conteúdo Principal */}
          {!selectedBook ? (
            /* Lista Vertical Minimalista de Livros */
            <div ref={bookListRef} className="flex-1 overflow-y-auto p-4 space-y-0.5">
              {books.map((b) => {
                const isCurrent = b.id === currentBookId
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => handleSelectBook(b)}
                    className={`w-full py-2.5 px-4 flex items-center justify-between text-left transition-colors rounded-xl cursor-pointer ${FOCUS_RING} ${
                      isCurrent
                        ? 'bg-accent/15 text-text font-bold'
                        : 'hover:bg-input/40 text-text'
                    }`}
                  >
                    <span className="text-sm font-serif">{getBookName(b.id, b.name)}</span>
                    <span aria-hidden="true" className="text-xs text-text-muted/60">›</span>
                  </button>
                )
              })}
            </div>
          ) : (
            /* Matriz Estilo Calendário de Capítulos (Quadradinhos compactos lado a lado) */
            <div className="flex-1 overflow-y-auto p-6 flex flex-col">
              <span className="text-xs text-text-muted mb-4 font-medium">{t('drawer.select_chapter')}</span>
              <div
                ref={chapterGridRef}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(6, 1fr)',
                  gap: '8px'
                }}
                className="w-full"
              >
                {Array.from({ length: selectedBook.totalChapters }, (_, i) => i + 1).map((ch) => {
                  const isCurrent = selectedBook.id === currentBookId && ch === currentChapter
                  return (
                    <button
                      key={ch}
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => handleSelectChapter(ch)}
                      style={{ aspectRatio: '1 / 1' }}
                      className={`w-full rounded-xl text-xs font-bold transition-all border cursor-pointer active:scale-95 motion-reduce:active:scale-100 flex items-center justify-center ${FOCUS_RING} ${
                        isCurrent
                          ? 'bg-accent text-text border-accent shadow'
                          : 'bg-input/40 hover:bg-input border-border/80 text-text'
                      }`}
                    >
                      {ch}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </OverlayPortal>
  )
}
