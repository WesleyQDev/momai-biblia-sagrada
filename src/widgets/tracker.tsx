import React, { useEffect, useState, useMemo, useCallback, useRef, useId, type JSX } from 'react'
import { useBibleI18n } from '../services/i18n'
import { bibleStorage } from '../services/storage'
import { bibleData } from '../services/bible-data'
import { useBibleLanguage } from '../services/useBibleLanguage'
import type { BibleDailyTracker } from '../types/reading'
import type { BibleVerse } from '../types/bible'
import {
  ArrowPathIcon,
  CheckIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FlameIcon,
  SparklesIcon,
  XMarkIcon
} from './tracker/icons'
import {
  FOCUS_RING,
  getOverallPercent,
  getTrackerBookCounts,
  openChapterInMomAI,
  wt,
  wtCount
} from './tracker/helpers'
import { TrackerConfirmModal, TrackerInfoDrawer } from './tracker/TrackerModals'
import { BookSection } from './tracker/BookList'

export { openChapterInMomAI }

export interface TrackerWidgetConfig {
  dailyGoal?: number | string
}

export interface TrackerWidgetProps {
  instanceId?: string
  widgetId?: string
  size?: 'compact_1x1' | 'compact_2x1' | 'compact_2x2' | 'expanded'
  appearance?: 'default' | 'transparent' | 'accent' | 'custom'
  config?: TrackerWidgetConfig
  isEditing?: boolean
  onUpdateConfig?: (patch: Record<string, any>) => void
  autoOpenSettings?: boolean
  onSettingsClose?: () => void
}

export default function BibleTrackerWidget({
  instanceId,
  widgetId,
  config,
  isEditing = false
}: TrackerWidgetProps): JSX.Element {
  const { t, getBookName } = useBibleI18n()
  // Follows the reader's translation so the widget never shows Almeida while
  // the Bible tab is on KJV/Segond/etc.
  const { datasetVersion } = useBibleLanguage()
  const [tracker, setTracker] = useState<BibleDailyTracker>(() => bibleStorage.getDailyTracker())
  const [showInfo, setShowInfo] = useState(false)
  const [isBookListOpen, setIsBookListOpen] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false)
  const [testamentTab, setTestamentTab] = useState<'ALL' | 'AT' | 'NT'>('ALL')
  const [readingExtra, setReadingExtra] = useState(false)
  const textContainerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const bookButtonRef = useRef<HTMLButtonElement>(null)
  const bookListId = useId()

  const effectiveGoal = useMemo(() => {
    if (config?.dailyGoal !== undefined && config?.dailyGoal !== null) {
      const num = Number(config.dailyGoal)
      if (Number.isInteger(num) && num >= 1 && num <= 20) return num
    }
    return tracker.dailyGoal || 3
  }, [config?.dailyGoal, tracker.dailyGoal])

  // Sync tracker changes from localStorage / storage events / custom updates
  useEffect(() => {
    const handleUpdate = () => {
      const latest = bibleStorage.getDailyTracker()
      setTracker(latest)
    }

    const handleCustomEvent = (e: Event) => {
      const customEv = e as CustomEvent<BibleDailyTracker>
      if (customEv.detail) {
        setTracker(customEv.detail)
      } else {
        handleUpdate()
      }
    }

    window.addEventListener('momai_biblia_tracker_update', handleCustomEvent)
    window.addEventListener('storage', handleUpdate)

    return () => {
      window.removeEventListener('momai_biblia_tracker_update', handleCustomEvent)
      window.removeEventListener('storage', handleUpdate)
    }
  }, [])

  // Listen to host context menu actions
  useEffect(() => {
    const handleWidgetAction = (e: Event) => {
      const customEv = e as CustomEvent<{
        actionId?: string
        instanceId?: string
        widgetId?: string
      }>
      const action = customEv.detail?.actionId
      const detailInstance = customEv.detail?.instanceId
      const detailWidget = customEv.detail?.widgetId
      // Host events always carry the instance; legacy events may not. An action
      // must only run in the widget it was opened on.
      const matchInstance = detailInstance ? detailInstance === instanceId : true
      const matchWidget = detailWidget ? detailWidget === widgetId : true

      if (matchInstance && matchWidget) {
        if (action === 'open_reading') {
          openChapterInMomAI(tracker.currentBookId, tracker.currentChapter)
        } else if (action === 'advance_chapter') {
          const updated = bibleStorage.advanceDailyTracker(effectiveGoal)
          setTracker(updated)
        } else if (action === 'reset_all' || action === 'reset_today') {
          const updated = bibleStorage.resetEntireBibleReading()
          setTracker(updated)
          setReadingExtra(false)
        }
      }
    }

    window.addEventListener('momai_widget_action', handleWidgetAction)
    return () => {
      window.removeEventListener('momai_widget_action', handleWidgetAction)
    }
  }, [instanceId, widgetId, tracker.currentBookId, tracker.currentChapter, effectiveGoal])

  // Scroll to top when changing reading chapter
  useEffect(() => {
    if (textContainerRef.current) {
      textContainerRef.current.scrollTop = 0
    }
  }, [tracker.currentBookId, tracker.currentChapter])

  const currentBook = useMemo(() => {
    return bibleData.getBookById(tracker.currentBookId) || bibleData.getBookById(1)!
  }, [tracker.currentBookId, datasetVersion])

  const currentBookLocalizedName = useMemo(() => {
    return getBookName(tracker.currentBookId, currentBook.name)
  }, [tracker.currentBookId, currentBook.name, getBookName])

  const readingVerses: BibleVerse[] = useMemo(() => {
    return bibleData.getChapterVerses(tracker.currentBookId, tracker.currentChapter)
  }, [tracker.currentBookId, tracker.currentChapter, datasetVersion])

  const canPrev = useMemo(() => {
    return bibleData.getPrevChapter(tracker.currentBookId, tracker.currentChapter) !== null
  }, [tracker.currentBookId, tracker.currentChapter])

  const canNext = useMemo(() => {
    return bibleData.getNextChapter(tracker.currentBookId, tracker.currentChapter) !== null
  }, [tracker.currentBookId, tracker.currentChapter])

  const handlePrevChapter = useCallback(() => {
    const prev = bibleData.getPrevChapter(tracker.currentBookId, tracker.currentChapter)
    if (!prev) return
    const updated: BibleDailyTracker = {
      ...tracker,
      currentBookId: prev.bookId,
      currentChapter: prev.chapter
    }
    bibleStorage.setDailyTracker(updated)
    setTracker(updated)
  }, [tracker])

  const handleNextChapter = useCallback(() => {
    const next = bibleData.getNextChapter(tracker.currentBookId, tracker.currentChapter)
    if (!next) return
    const updated: BibleDailyTracker = {
      ...tracker,
      currentBookId: next.bookId,
      currentChapter: next.chapter
    }
    bibleStorage.setDailyTracker(updated)
    setTracker(updated)
  }, [tracker])

  const handleAdvance = useCallback(() => {
    const updated = bibleStorage.advanceDailyTracker(effectiveGoal)
    setTracker(updated)
  }, [effectiveGoal])

  const handleResetAll = useCallback(() => {
    const updated = bibleStorage.resetEntireBibleReading()
    setTracker(updated)
    setReadingExtra(false)
    setShowInfo(false)
    setShowResetConfirmModal(false)
  }, [])

  const oldTestamentBooks = useMemo(() => bibleData.getOldTestamentBooks(), [datasetVersion])
  const newTestamentBooks = useMemo(() => bibleData.getNewTestamentBooks(), [datasetVersion])

  // Book/chapter totals derived from the dataset, never hardcoded.
  const bookCounts = useMemo(
    () => getTrackerBookCounts(bibleData.getAllBooks()),
    [datasetVersion]
  )

  const closeBookList = useCallback((restoreFocus: boolean) => {
    setIsBookListOpen(false)
    if (restoreFocus) {
      bookButtonRef.current?.focus()
    }
  }, [])

  const handleSelectBook = useCallback(
    (bookId: number) => {
      const updated: BibleDailyTracker = {
        ...tracker,
        currentBookId: bookId,
        currentChapter: 1
      }
      bibleStorage.setDailyTracker(updated)
      setTracker(updated)
      closeBookList(true)
    },
    [tracker, closeBookList]
  )

  // Close modals/dropdowns when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        bookButtonRef.current &&
        !bookButtonRef.current.contains(e.target as Node)
      ) {
        setIsBookListOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isBookListOpen) {
          bookButtonRef.current?.focus()
        }
        setIsBookListOpen(false)
        setShowConfirmModal(false)
        setShowResetConfirmModal(false)
      }
    }
    if (isBookListOpen || showConfirmModal || showResetConfirmModal) {
      document.addEventListener('mousedown', handleClickOutside)
      window.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isBookListOpen, showConfirmModal, showResetConfirmModal])

  const isGoalDone = tracker.completedToday >= effectiveGoal
  const showCelebration = isGoalDone && !readingExtra
  const overallPercent = getOverallPercent(tracker.totalChaptersRead, bookCounts.totalChapters)

  const infoTitle = isGoalDone
    ? tracker.completedToday === 1
      ? t('widget.tracker.details_title_done_one', { count: tracker.completedToday })
      : t('widget.tracker.details_title_done_other', { count: tracker.completedToday })
    : effectiveGoal === 1
      ? t('widget.tracker.details_title_progress_one', {
          completed: tracker.completedToday,
          goal: effectiveGoal
        })
      : t('widget.tracker.details_title_progress_other', {
          completed: tracker.completedToday,
          goal: effectiveGoal
        })

  const overallText = t('widget.tracker.details_overall', {
    percent: overallPercent,
    read: tracker.totalChaptersRead,
    total: bookCounts.totalChapters
  })

  const genesisLabel = `${getBookName(1, bibleData.getBookById(1)?.name ?? '')} 1`

  const infoDrawer = showInfo ? (
    <TrackerInfoDrawer
      titleText={infoTitle}
      overallText={overallText}
      closeTooltip={t('widget.tracker.details_close_tooltip')}
      resetLabel={t('widget.tracker.restart_reading_button')}
      resetTooltip={t('widget.tracker.restart_reading_tooltip')}
      onClose={() => setShowInfo(false)}
      onReset={() => setShowResetConfirmModal(true)}
    />
  ) : null

  const resetConfirmModal = showResetConfirmModal ? (
    <TrackerConfirmModal
      title={t('widget.tracker.restart_modal_title')}
      description={t('widget.tracker.restart_modal_desc', { genesis: genesisLabel })}
      confirmLabel={t('widget.tracker.restart_all_button')}
      cancelLabel={t('widget.tracker.cancel_button')}
      closeLabel={t('widget.tracker.close')}
      icon={<ArrowPathIcon className="w-6 h-6 stroke-2" />}
      confirmIcon={
        <ArrowPathIcon className="w-3.5 h-3.5 transition-transform motion-reduce:transition-none duration-200 group-hover:rotate-180 motion-reduce:group-hover:rotate-0" />
      }
      onConfirm={handleResetAll}
      onClose={() => setShowResetConfirmModal(false)}
    />
  ) : null

  // ==========================================
  // VIEW 1: CELEBRATION VIEW (WHEN GOAL IS MET)
  // ==========================================
  if (showCelebration) {
    return (
      <div className="w-full h-full flex flex-col p-2 sm:p-2.5 select-none text-text relative overflow-hidden bible-tracker-widget">
        {/* Top Header: Badge + Collapsible info */}
        <div className={`shrink-0 mb-1 flex flex-col gap-1 widget-header-row ${isEditing ? 'pr-14' : ''}`}>
          <div className="flex justify-end">
            <div className="flex items-center gap-1.5 shrink-0">
              {tracker.streakDays > 0 && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-card text-text border border-border bible-tracker-streak"
                  title={t('widget.tracker.streak_tooltip', { count: tracker.streakDays })}
                >
                  <FlameIcon className="w-2.5 h-2.5 text-text shrink-0" />
                  <span className="bible-tracker-streak-text">{t('widget.tracker.streak_days', { count: tracker.streakDays })}</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => setShowInfo((prev) => !prev)}
                aria-expanded={showInfo}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-card text-text border border-border hover:bg-card-hover transition-all motion-reduce:transition-none cursor-pointer shadow-xs bible-tracker-goal ${FOCUS_RING}`}
                title={t('widget.tracker.goal_badge_tooltip_done', { count: tracker.completedToday })}
                aria-label={t('widget.tracker.goal_completed_title')}
              >
                <CheckIcon className="w-3 h-3 text-text" />
                <span>{t('widget.tracker.goal_badge')}</span>
              </button>
            </div>
          </div>

          {infoDrawer}
        </div>

        {/* Centered Celebration Content */}
        <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center text-center gap-2 sm:gap-3.5 px-2 my-auto bible-celebrate-content">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-2xl bg-card border border-border/80 flex items-center justify-center text-accent shadow-xs shrink-0 transition-transform motion-reduce:transition-none duration-300 hover:scale-110 motion-reduce:hover:scale-100 bible-celebrate-icon">
            <SparklesIcon className="w-4 h-4 sm:w-5 sm:h-5 text-accent" />
          </div>

          <div className="space-y-0.5 sm:space-y-1 max-w-xs">
            <h3 className="text-sm sm:text-base font-bold text-text leading-snug bible-celebrate-title">
              {t('widget.tracker.goal_completed_title')}
            </h3>
            <p className="text-[11px] sm:text-xs text-text-muted bible-celebrate-desc">
              {tracker.completedToday === 1
                ? t('widget.tracker.goal_completed_desc_one', { count: tracker.completedToday })
                : t('widget.tracker.goal_completed_desc_other', { count: tracker.completedToday })}
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 pt-1 bible-celebrate-actions">
            <button
              type="button"
              onClick={() => setReadingExtra(true)}
              className={`px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-card hover:bg-card-hover border border-border font-semibold text-xs text-text transition-all motion-reduce:transition-none active:scale-95 cursor-pointer shadow-xs bible-celebrate-btn ${FOCUS_RING}`}
            >
              {t('widget.tracker.read_extra_button')}
            </button>
            <button
              type="button"
              onClick={() => setShowResetConfirmModal(true)}
              className={`px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-input/60 hover:bg-input border border-border font-medium text-xs text-text-muted hover:text-text transition-all motion-reduce:transition-none active:scale-95 cursor-pointer shadow-xs inline-flex items-center gap-1.5 bible-celebrate-btn ${FOCUS_RING}`}
              title={t('widget.tracker.restart_reading_tooltip')}
            >
              <ArrowPathIcon className="w-3.5 h-3.5" />
              <span>{t('widget.tracker.restart_reading_button')}</span>
            </button>
          </div>
        </div>

        {resetConfirmModal}
      </div>
    )
  }

  // ==========================================
  // VIEW 2: DIRECT SCRIPTURE READING VIEW
  // ==========================================
  return (
    <div className="w-full h-full flex flex-col p-2 sm:p-2.5 select-none text-text relative overflow-hidden bible-tracker-widget">
      {/* Top Header: Navigation arrows + Chapter Title + Goal Badge */}
      <div className={`shrink-0 mb-1 flex flex-col gap-1 widget-header-row ${isEditing ? 'pr-14' : ''}`}>
        <div className="flex items-center justify-between gap-1">
          {/* Chapter Navigation (< Book Chapter >) */}
          <div className="flex items-center gap-0.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={handlePrevChapter}
              disabled={!canPrev}
              className={`p-1 rounded-lg text-text-muted hover:text-text hover:bg-card-hover border border-transparent hover:border-border disabled:opacity-20 disabled:pointer-events-none transition-all motion-reduce:transition-none cursor-pointer shrink-0 ${FOCUS_RING}`}
              title={t('widget.tracker.prev_chapter_tooltip')}
              aria-label={t('widget.tracker.prev_chapter_tooltip')}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button
              ref={bookButtonRef}
              type="button"
              onClick={() => {
                setIsBookListOpen((prev) => !prev)
                setShowInfo(false)
              }}
              className={`flex items-center gap-1 px-1 py-0.5 rounded-lg text-xs font-bold text-text hover:bg-card-hover border border-transparent hover:border-border transition-all motion-reduce:transition-none cursor-pointer truncate max-w-full ${FOCUS_RING}`}
              title={t('widget.tracker.select_book_tooltip')}
              aria-expanded={isBookListOpen}
              aria-haspopup="dialog"
              aria-controls={bookListId}
            >
              <span className="truncate">{currentBookLocalizedName} {tracker.currentChapter}</span>
              <ChevronDown className={`w-3 h-3 text-text-muted shrink-0 transition-transform motion-reduce:transition-none duration-200 ${isBookListOpen ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleNextChapter}
              disabled={!canNext}
              className={`p-1 rounded-lg text-text-muted hover:text-text hover:bg-card-hover border border-transparent hover:border-border disabled:opacity-20 disabled:pointer-events-none transition-all motion-reduce:transition-none cursor-pointer shrink-0 ${FOCUS_RING}`}
              title={t('widget.tracker.next_chapter_tooltip')}
              aria-label={t('widget.tracker.next_chapter_tooltip')}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Right side: Quick mark button (compact sizes) + Streak badge + Goal Badge */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              className={`bible-tracker-header-mark hidden items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-card hover:bg-card-hover border border-border text-text transition-all motion-reduce:transition-none cursor-pointer shadow-xs shrink-0 active:scale-95 ${FOCUS_RING}`}
              title={t('widget.tracker.mark_as_read')}
            >
              <CheckIcon className="w-3 h-3 text-accent shrink-0" />
              <span className="bible-tracker-mark-text">{t('widget.tracker.read_status_done')}</span>
            </button>

            {tracker.streakDays > 0 && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-card text-text border border-border bible-tracker-streak"
                title={t('widget.tracker.streak_tooltip', { count: tracker.streakDays })}
              >
                <FlameIcon className="w-2.5 h-2.5 text-text shrink-0" />
                <span className="bible-tracker-streak-text">{t('widget.tracker.streak_days', { count: tracker.streakDays })}</span>
              </span>
            )}

            {isGoalDone ? (
              <button
                type="button"
                onClick={() => setShowInfo((prev) => !prev)}
                aria-expanded={showInfo}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-card text-text border border-border hover:bg-card-hover transition-all motion-reduce:transition-none cursor-pointer shadow-xs bible-tracker-goal ${FOCUS_RING}`}
                title={t('widget.tracker.goal_badge_tooltip_done', { count: tracker.completedToday })}
                aria-label={t('widget.tracker.goal_completed_title')}
              >
                <CheckIcon className="w-3 h-3 text-text" />
                <span>{t('widget.tracker.goal_badge')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowInfo((prev) => !prev)}
                aria-expanded={showInfo}
                className={`px-2 py-0.5 rounded-full text-xs font-semibold bg-card hover:bg-card-hover border border-border text-text transition-all motion-reduce:transition-none cursor-pointer shadow-xs bible-tracker-goal ${FOCUS_RING}`}
                title={t('widget.tracker.goal_badge_tooltip_progress')}
                aria-label={t('widget.tracker.goal_badge_progress', { completed: tracker.completedToday, goal: effectiveGoal })}
              >
                <span className="bible-tracker-goal-full">
                  {t('widget.tracker.goal_badge_progress', { completed: tracker.completedToday, goal: effectiveGoal })}
                </span>
                <span className="bible-tracker-goal-short hidden">
                  {tracker.completedToday}/{effectiveGoal}
                </span>
              </button>
            )}
          </div>
        </div>

        {infoDrawer}
      </div>

      {/* Main Verses Reading Area */}
      <div
        ref={textContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-1 py-1 space-y-2 select-text custom-scrollbar text-[13px] sm:text-sm leading-relaxed bible-tracker-verses"
      >
        {readingVerses.length > 0 ? (
          readingVerses.map((verse) => (
            <p key={verse.id} className="text-text text-justify">
              <sup className="font-semibold text-text mr-1.5 select-none text-[10px]">
                {verse.verse}
              </sup>
              <span>{verse.text}</span>
            </p>
          ))
        ) : (
          <div className="text-center py-10 text-text-muted text-xs">
            {t('widget.tracker.loading_text')}
          </div>
        )}
      </div>

      {/* Bottom Action: Marcar como lido */}
      <div className="pt-1.5 shrink-0 flex justify-center bible-tracker-bottom-action">
        <button
          type="button"
          onClick={() => setShowConfirmModal(true)}
          className={`w-full max-w-sm py-1.5 px-3 rounded-xl bg-card hover:bg-card-hover border border-border font-medium text-xs text-text transition-all motion-reduce:transition-none active:scale-95 cursor-pointer shadow-xs text-center bible-tracker-mark-btn ${FOCUS_RING}`}
        >
          {t('widget.tracker.mark_as_read')}
        </button>
      </div>

      {showConfirmModal && (
        <TrackerConfirmModal
          title={t('widget.tracker.confirm_title')}
          description={t('widget.tracker.confirm_desc', {
            book: currentBookLocalizedName,
            chapter: tracker.currentChapter
          })}
          confirmLabel={t('widget.tracker.confirm_button')}
          cancelLabel={t('widget.tracker.cancel_button')}
          closeLabel={t('widget.tracker.close')}
          icon={<CheckIcon className="w-6 h-6 stroke-2" />}
          confirmIcon={
            <CheckIcon className="w-3.5 h-3.5 transition-transform motion-reduce:transition-none duration-200 group-hover:scale-125 group-hover:rotate-6 motion-reduce:group-hover:scale-100 motion-reduce:group-hover:rotate-0" />
          }
          onConfirm={() => {
            setShowConfirmModal(false)
            handleAdvance()
          }}
          onClose={() => setShowConfirmModal(false)}
        />
      )}

      {resetConfirmModal}

      {/* Dropdown / Modal de Seleção de Livros (Overlay total dentro do widget com scroll garantido) */}
      {isBookListOpen && (
        <div
          ref={dropdownRef}
          id={bookListId}
          role="dialog"
          aria-label={t('widget.tracker.select_book_title')}
          className="absolute inset-0 z-40 bg-card p-2.5 flex flex-col rounded-2xl shadow-2xl animate-in fade-in duration-150 motion-reduce:animate-none text-text overflow-hidden"
        >
          {/* Header Fixo Completo (Título, Fechar e Tabs) */}
          <div className="shrink-0 bg-card z-20 pb-2 border-b border-border flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text">
                {t('widget.tracker.select_book_title')}
              </span>
              <button
                type="button"
                onClick={() => closeBookList(true)}
                className={`p-1 rounded-lg text-text-muted hover:text-text hover:bg-card-hover transition-colors motion-reduce:transition-none cursor-pointer ${FOCUS_RING}`}
                title={t('widget.tracker.close')}
                aria-label={t('widget.tracker.close')}
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs de Filtro de Testamento */}
            <div className="flex items-center p-1 gap-1 border border-border bg-input/40 rounded-xl text-xs">
              <button
                type="button"
                aria-pressed={testamentTab === 'ALL'}
                onClick={() => setTestamentTab('ALL')}
                className={`flex-1 py-1 px-1 rounded-lg font-semibold text-[11px] transition-all motion-reduce:transition-none cursor-pointer text-center truncate ${FOCUS_RING} ${
                  testamentTab === 'ALL'
                    ? 'bg-card text-text shadow-xs border border-border'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {t('home.search_filter_all')} ({bookCounts.all})
              </button>
              <button
                type="button"
                aria-pressed={testamentTab === 'AT'}
                onClick={() => setTestamentTab('AT')}
                className={`flex-1 py-1 px-1 rounded-lg font-semibold text-[11px] transition-all motion-reduce:transition-none cursor-pointer text-center truncate ${FOCUS_RING} ${
                  testamentTab === 'AT'
                    ? 'bg-card text-text shadow-xs border border-border'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {t('home.old_testament')} ({bookCounts.at})
              </button>
              <button
                type="button"
                aria-pressed={testamentTab === 'NT'}
                onClick={() => setTestamentTab('NT')}
                className={`flex-1 py-1 px-1 rounded-lg font-semibold text-[11px] transition-all motion-reduce:transition-none cursor-pointer text-center truncate ${FOCUS_RING} ${
                  testamentTab === 'NT'
                    ? 'bg-card text-text shadow-xs border border-border'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {t('home.new_testament')} ({bookCounts.nt})
              </button>
            </div>
          </div>

          {/* Lista com Scroll dos Livros */}
          <div
            onWheel={(e) => e.stopPropagation()}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1 py-2 pb-6 space-y-2 select-none custom-scrollbar [scrollbar-width:thin]"
            style={{ maxHeight: '100%' }}
          >
            {(testamentTab === 'ALL' || testamentTab === 'AT') && (
              <div className="space-y-1.5">
                {testamentTab === 'ALL' && (
                  <div className="px-2 py-1 bg-input/50 rounded-lg text-[10px] font-bold text-text-muted uppercase tracking-wider">
                    {t('home.old_testament')}
                  </div>
                )}
                <BookSection
                  books={oldTestamentBooks}
                  currentBookId={tracker.currentBookId}
                  getBookName={getBookName}
                  onSelectBook={handleSelectBook}
                />
              </div>
            )}

            {(testamentTab === 'ALL' || testamentTab === 'NT') && (
              <div className="space-y-1.5 mt-2">
                {testamentTab === 'ALL' && (
                  <div className="px-2 py-1 bg-input/50 rounded-lg text-[10px] font-bold text-text-muted uppercase tracking-wider">
                    {t('home.new_testament')}
                  </div>
                )}
                <BookSection
                  books={newTestamentBooks}
                  currentBookId={tracker.currentBookId}
                  getBookName={getBookName}
                  onSelectBook={handleSelectBook}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

BibleTrackerWidget.contextMenu = () => [
  {
    id: 'open_reading',
    label: wt('widget.tracker.context.open'),
    action: 'open_reading'
  },
  {
    id: 'advance_chapter',
    label: wt('widget.tracker.context.advance'),
    action: 'advance_chapter'
  },
  {
    id: 'reset_all',
    label: wt('widget.tracker.context.reset'),
    action: 'reset_all'
  }
]

BibleTrackerWidget.customization = {
  isCustomized: (config?: Record<string, unknown>) =>
    Boolean(config && config.dailyGoal !== undefined && config.dailyGoal !== 3),
  title: () => wt('widget.tracker.custom.title'),
  defaults: { dailyGoal: 3 },
  options: () => [
    {
      key: 'dailyGoal',
      kind: 'select',
      label: wt('widget.tracker.custom.goal_label'),
      options: [1, 2, 3, 4, 5].map((count) => ({
        value: String(count),
        label: wtCount('widget.tracker.custom.goal_option', count)
      }))
    }
  ]
}
