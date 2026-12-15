import React, { memo, useRef } from 'react'
import { useBibleI18n } from '../services/i18n'
import { shareVerse } from '../services/share-verse'
import { ShareIcon } from './icons/ShareIcon'
import type { BibleVerse } from '../types/bible'

interface VerseCardProps {
  verse: BibleVerse
  onRefresh: (e: React.MouseEvent) => void
  onNavigate: (verse: BibleVerse) => void
  onShare?: (verse: BibleVerse) => void
}

// Height-aware sizing keeps the devotional verse inside the home screen
// without scrolling, growing on tall windows and shrinking on short ones.
const VERSE_TEXT_SIZE = 'clamp(0.9rem, 1.8vh + 0.5rem, 1.5rem)'
const VERSE_REF_SIZE = 'clamp(0.7rem, 1vh + 0.45rem, 1.05rem)'
const VERSE_PADDING_Y = 'clamp(0.5rem, 2vh, 1rem)'
const VERSE_GAP = 'clamp(0.25rem, 1vh, 0.5rem)'
const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

export const VerseCard: React.FC<VerseCardProps> = memo(function VerseCard({
  verse,
  onRefresh,
  onNavigate,
  onShare
}) {
  const { t, getBookName } = useBibleI18n()
  const dragStartPos = useRef<{ x: number; y: number } | null>(null)

  const handleMouseDown = (e: React.MouseEvent) => {
    dragStartPos.current = { x: e.clientX, y: e.clientY }
  }

  const handleClick = (e: React.MouseEvent) => {
    const selection = window.getSelection()
    if (selection && selection.toString().trim().length > 0) {
      return
    }

    if (dragStartPos.current) {
      const distance = Math.hypot(
        e.clientX - dragStartPos.current.x,
        e.clientY - dragStartPos.current.y
      )
      dragStartPos.current = null
      if (distance > 5) {
        return
      }
    }

    onNavigate(verse)
  }

  const handleShare = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (onShare) {
      onShare(verse)
      return
    }
    shareVerse(verse, getBookName(verse.bookId, verse.bookName))
  }

  const handleRefresh = (e: React.MouseEvent) => {
    e.stopPropagation()
    onRefresh(e)
  }

  return (
    <div
      onMouseDown={handleMouseDown}
      className="group relative px-5 select-text"
      style={{ paddingTop: VERSE_PADDING_Y, paddingBottom: VERSE_PADDING_Y }}
    >
      {/*
        The verse itself is a real button so Enter/Space activate it natively
        (a single click event, no double trigger). Refresh and share are
        sibling buttons, never nested inside it, so there is no
        button-inside-button nesting.
      */}
      <button
        type="button"
        onClick={handleClick}
        className={`block w-full max-w-full cursor-pointer rounded-lg text-left transition-opacity motion-reduce:transition-none hover:opacity-90 pr-9 ${FOCUS_RING}`}
      >
        <span className="flex flex-col" style={{ gap: VERSE_GAP }}>
          <span
            className="block font-serif italic text-text leading-relaxed text-center sm:text-left"
            style={{ fontSize: VERSE_TEXT_SIZE }}
          >
            "{verse.text}"
          </span>
          <span className="block text-right">
            <span
              className="font-semibold text-text-muted tracking-wide"
              style={{ fontSize: VERSE_REF_SIZE }}
            >
              {getBookName(verse.bookId, verse.bookName)}, {verse.chapter} : {verse.verse}
            </span>
          </span>
        </span>
      </button>

      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={handleRefresh}
        title={t('card.reroll')}
        aria-label={t('card.reroll')}
        className={`absolute right-0 top-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-input/40 transition-all motion-reduce:transition-none shrink-0 cursor-pointer ${FOCUS_RING}`}
      >
        <svg
          aria-hidden="true"
          focusable="false"
          className="w-4 h-4 transition-transform motion-reduce:transition-none group-hover:rotate-180 motion-reduce:group-hover:rotate-0 duration-500"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
      </button>

      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={handleShare}
        title={t('card.share')}
        aria-label={t('card.share')}
        className={`absolute bottom-0 right-0 p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-input/40 transition-all motion-reduce:transition-none shrink-0 cursor-pointer ${FOCUS_RING}`}
      >
        <ShareIcon className="w-4 h-4" />
      </button>
    </div>
  )
})
