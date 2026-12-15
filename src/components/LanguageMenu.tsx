import React, { useEffect, useRef, useState } from 'react'
import { BIBLE_LANGUAGES } from '../services/bible-languages'
import { useBibleLanguage } from '../services/useBibleLanguage'
import { useBibleI18n } from '../services/i18n'

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60'

type BibleLanguageId = (typeof BIBLE_LANGUAGES)[number]['id']

export const LanguageMenu: React.FC = () => {
  const { t } = useBibleI18n()
  const { languageId, changeLanguage } = useBibleLanguage()
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [focusLanguageId, setFocusLanguageId] = useState<BibleLanguageId | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen

  const focusTrigger = () => {
    try {
      triggerRef.current?.focus()
    } catch {
      // The trigger may have been unmounted by the caller meanwhile.
    }
  }

  const closeMenu = () => {
    setIsOpen(false)
    setIsLoading(false)
    setLoadError(false)
  }

  // Focus the current language item when the menu opens.
  useEffect(() => {
    if (!isOpen) return
    const current =
      menuRef.current?.querySelector<HTMLButtonElement>(
        `[data-language-id="${languageId}"]:not([disabled])`
      ) ??
      menuRef.current?.querySelector<HTMLButtonElement>(
        'button[role="menuitemradio"]:not([disabled])'
      )
    current?.focus()
    // Only on open; languageId changes close the menu through handleSelect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  // After a failed load the clicked button was disabled while loading, which
  // drops focus; put it back on that item once the buttons are enabled again.
  useEffect(() => {
    if (!isOpen || isLoading || !focusLanguageId) return
    menuRef.current
      ?.querySelector<HTMLButtonElement>(`[data-language-id="${focusLanguageId}"]`)
      ?.focus()
    setFocusLanguageId(null)
  }, [isOpen, isLoading, focusLanguageId])

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closeMenu()
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeMenu()
        focusTrigger()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [isOpen])

  const handleSelect = async (id: BibleLanguageId) => {
    if (isLoading) return
    setIsLoading(true)
    setLoadError(false)
    let ok = false
    try {
      ok = await changeLanguage(id)
    } catch {
      ok = false
    }
    setIsLoading(false)
    // The user may have dismissed the menu while the load was in flight; in
    // that case completion must not steal focus or reopen anything.
    if (!isOpenRef.current) return
    if (ok) {
      closeMenu()
      focusTrigger()
    } else {
      setLoadError(true)
      setFocusLanguageId(id)
    }
  }

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      closeMenu()
      focusTrigger()
      return
    }
    const enabled = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitemradio"]:not([disabled])'
      ) ?? []
    )
    if (enabled.length === 0) return
    const currentIndex = enabled.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const delta = e.key === 'ArrowDown' ? 1 : -1
      const next =
        currentIndex === -1
          ? delta === 1
            ? enabled[0]
            : enabled[enabled.length - 1]
          : enabled[(currentIndex + delta + enabled.length) % enabled.length]
      next?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      enabled[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      enabled[enabled.length - 1]?.focus()
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        onClick={() => {
          if (isOpen) {
            closeMenu()
          } else {
            setLoadError(false)
            setIsOpen(true)
          }
        }}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls="bible-language-menu"
        title={t('languages.title')}
        className={`flex items-center gap-1.5 px-3 py-1 rounded-xl bg-input/50 hover:bg-input border border-border text-xs font-semibold text-text transition-all cursor-pointer ${FOCUS_RING}`}
      >
        <svg aria-hidden="true" focusable="false" className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.6 3.9 5.7 3.9 9s-1.4 6.4-3.9 9c-2.5-2.6-3.9-5.7-3.9-9S9.5 5.6 12 3z"
          />
        </svg>
        <span>{t('languages.button')}</span>
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          id="bible-language-menu"
          role="menu"
          aria-label={t('languages.title')}
          aria-busy={isLoading}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full mt-2 w-64 z-50 bg-card border border-border shadow-2xl rounded-2xl p-1.5 animate-fade-in motion-reduce:animate-none"
        >
          <p className="px-3 pt-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-text-muted">
            {t('languages.title')}
          </p>
          {BIBLE_LANGUAGES.map((lang) => {
            const isCurrent = lang.id === languageId
            return (
              <button
                key={lang.id}
                type="button"
                role="menuitemradio"
                aria-checked={isCurrent}
                aria-disabled={isLoading || undefined}
                disabled={isLoading}
                data-language-id={lang.id}
                onClick={() => void handleSelect(lang.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING} ${
                  isCurrent ? 'bg-accent/15' : 'hover:bg-input/50'
                }`}
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-text truncate">{lang.label}</span>
                  <span className="block text-[11px] text-text-muted truncate">
                    {lang.translationName}
                  </span>
                </span>
                {isCurrent && (
                  <svg aria-hidden="true" focusable="false" className="w-4 h-4 shrink-0 text-text" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            )
          })}
          {isLoading && (
            <p role="status" aria-live="polite" className="px-3 py-2 text-[11px] text-text-muted">
              {t('languages.loading')}
            </p>
          )}
          {loadError && !isLoading && (
            <p role="alert" className="px-3 py-2 text-[11px] font-medium text-error">
              {t('languages.load_error')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
