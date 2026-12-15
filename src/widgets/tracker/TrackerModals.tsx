import React, { memo, useEffect, useRef, type ReactNode } from 'react'
import { ArrowPathIcon, XMarkIcon } from './icons'
import { FOCUS_RING } from './helpers'

interface TrackerConfirmModalProps {
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  closeLabel: string
  icon: ReactNode
  confirmIcon?: ReactNode
  onConfirm: () => void
  onClose: () => void
}

/**
 * Shared confirmation overlay used for both "mark as read" and
 * "restart reading". Focus moves to the close button on open and is
 * restored to the previously focused element on unmount (no timers).
 */
export const TrackerConfirmModal = memo(function TrackerConfirmModal({
  title,
  description,
  confirmLabel,
  cancelLabel,
  closeLabel,
  icon,
  confirmIcon,
  onConfirm,
  onClose
}: TrackerConfirmModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    return () => {
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus()
      }
    }
  }, [])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="absolute inset-0 z-50 bg-card p-4 flex flex-col items-center justify-center text-center text-text rounded-2xl animate-in fade-in duration-200 motion-reduce:animate-none overflow-hidden"
    >
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        className={`absolute top-2.5 right-2.5 p-1 rounded-lg text-text-muted hover:text-text hover:bg-input/60 transition-all motion-reduce:transition-none duration-150 hover:scale-110 motion-reduce:hover:scale-100 active:scale-95 cursor-pointer z-10 ${FOCUS_RING}`}
        title={closeLabel}
        aria-label={closeLabel}
      >
        <XMarkIcon className="w-4 h-4" />
      </button>

      <div className="w-full max-w-xs flex flex-col items-center gap-3.5 px-2 my-auto">
        <div className="w-12 h-12 rounded-2xl bg-card border border-border flex items-center justify-center text-text shadow-xs transition-transform motion-reduce:transition-none duration-300 hover:scale-110 motion-reduce:hover:scale-100 shrink-0">
          {icon}
        </div>

        <div className="space-y-1">
          <h4 className="text-base font-bold text-text tracking-tight">{title}</h4>
          <p className="text-xs text-text-muted leading-relaxed max-w-[240px]">{description}</p>
        </div>

        <div className="w-full flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 py-2 px-3 rounded-xl bg-input/60 hover:bg-input border border-border font-medium text-xs text-text-muted hover:text-text transition-all motion-reduce:transition-none duration-200 hover:scale-[1.02] motion-reduce:hover:scale-100 active:scale-95 cursor-pointer text-center shadow-xs ${FOCUS_RING}`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`group flex-1 py-2 px-3 rounded-xl bg-card hover:bg-card-hover border border-border font-bold text-xs text-text transition-all motion-reduce:transition-none duration-200 hover:scale-[1.02] motion-reduce:hover:scale-100 active:scale-95 shadow-xs cursor-pointer text-center flex items-center justify-center gap-1.5 ${FOCUS_RING}`}
          >
            {confirmIcon}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  )
})

interface TrackerInfoDrawerProps {
  titleText: string
  overallText: string
  closeTooltip: string
  resetLabel: string
  resetTooltip: string
  onClose: () => void
  onReset: () => void
}

/**
 * Collapsible progress details. The title block is a real button (the
 * reset action below it is a sibling, not nested inside it).
 */
export const TrackerInfoDrawer = memo(function TrackerInfoDrawer({
  titleText,
  overallText,
  closeTooltip,
  resetLabel,
  resetTooltip,
  onClose,
  onReset
}: TrackerInfoDrawerProps) {
  return (
    <div className="p-2.5 rounded-xl bg-card border border-border shadow-xs animate-in fade-in duration-150 motion-reduce:animate-none text-center space-y-2">
      <button
        type="button"
        onClick={onClose}
        title={closeTooltip}
        aria-label={closeTooltip}
        aria-expanded={true}
        className={`w-full cursor-pointer space-y-0.5 rounded-lg block ${FOCUS_RING}`}
      >
        <span className="block text-xs font-semibold text-text">{titleText}</span>
        <span className="block text-[11px] text-text-muted">{overallText}</span>
      </button>

      <div className="pt-1.5 border-t border-border flex justify-center">
        <button
          type="button"
          onClick={onReset}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-text-muted hover:text-text hover:bg-input/60 border border-transparent hover:border-border transition-all motion-reduce:transition-none cursor-pointer active:scale-95 ${FOCUS_RING}`}
          title={resetTooltip}
        >
          <ArrowPathIcon className="w-3 h-3" />
          <span>{resetLabel}</span>
        </button>
      </div>
    </div>
  )
})
