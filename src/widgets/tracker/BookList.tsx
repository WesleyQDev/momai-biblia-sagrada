import React, { memo } from 'react'
import type { BibleBookInfo } from '../../types/bible'
import { CheckIcon } from './icons'
import { FOCUS_RING } from './helpers'

interface BookSectionProps {
  books: BibleBookInfo[]
  currentBookId: number
  getBookName: (bookId: number, fallbackName?: string) => string
  onSelectBook: (bookId: number) => void
}

/**
 * Grid of book buttons for one testament. Shared by the Old and New
 * Testament sections (previously two near-identical inline copies).
 */
export const BookSection = memo(function BookSection({
  books,
  currentBookId,
  getBookName,
  onSelectBook
}: BookSectionProps) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {books.map((book) => {
        const bookName = getBookName(book.id, book.name)
        const isSelected = book.id === currentBookId
        return (
          <button
            key={book.id}
            type="button"
            aria-current={isSelected || undefined}
            onClick={() => onSelectBook(book.id)}
            className={`px-2 py-1.5 rounded-lg text-left text-xs transition-all motion-reduce:transition-none cursor-pointer truncate flex items-center justify-between ${FOCUS_RING} ${
              isSelected
                ? 'bg-input text-text font-bold border border-border shadow-xs'
                : 'hover:bg-card-hover text-text border border-transparent'
            }`}
            title={`${bookName} (${book.totalChapters})`}
          >
            <span className="truncate">{bookName}</span>
            {isSelected && <CheckIcon className="w-3 h-3 text-text shrink-0 ml-1" />}
          </button>
        )
      })}
    </div>
  )
})
