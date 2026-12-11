import { useEffect, useState } from 'react'
import {
  Copy,
  Crosshair,
  Flame,
  MessageSquare,
  Navigation,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import { formatCommentCoords } from '../lib/comments'
import { nextSlidePrefix } from '../lib/session'
import { PanelHeader } from './PanelHeader'
import type { PinComment, SlideEntry } from '../types'

interface CommentItemRow {
  slide: SlideEntry
  comment: PinComment
}

export function CommentsPanel() {
  const {
    config,
    session,
    activeSlideId,
    commentScope,
    clearedCommentsSnapshot,
    exporting,
    setPanelDock,
    togglePanelCollapsed,
    setCommentScope,
    toggleShowXyCoords,
    toggleBurnPinsOnExport,
    updateSlideNote,
    focusComment,
    copyCommentsToClipboard,
    copySingleCommentToClipboard,
    updateCommentText,
    deleteComment,
    clearComments,
    undoClearComments,
    dismissUndoClear,
  } = useFramePinStore()

  const slides = session?.slides ?? []
  const activeSlide = slides.find((s) => s.id === activeSlideId) || null
  const currentDock = config.layout.commentsDock
  const otherSide = currentDock === 'left' ? 'right' : 'left'
  const isStacked =
    config.layout.slidesDock === currentDock && !config.layout.slidesCollapsed

  const [noteDraft, setNoteDraft] = useState(activeSlide?.note ?? '')
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')

  useEffect(() => {
    setNoteDraft(activeSlide?.note ?? '')
  }, [activeSlide?.id, activeSlide?.note])

  const commitNote = () => {
    if (!activeSlide) return
    if (noteDraft !== activeSlide.note) {
      void updateSlideNote(activeSlide.id, noteDraft)
    }
  }

  const thisSlideCount = activeSlide?.comments.length ?? 0
  const allSlidesCount = slides.reduce((sum, s) => sum + s.comments.length, 0)

  const visibleRows: CommentItemRow[] =
    commentScope === 'slide'
      ? activeSlide
        ? activeSlide.comments.map((comment) => ({ slide: activeSlide, comment }))
        : []
      : slides.flatMap((slide) => slide.comments.map((comment) => ({ slide, comment })))

  const startEditing = (comment: PinComment) => {
    setEditingCommentId(comment.id)
    setEditingText(comment.text)
  }

  const saveEdit = async (slideId: string, commentId: string) => {
    await updateCommentText(slideId, commentId, editingText)
    setEditingCommentId(null)
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--app-panel)]">
      <PanelHeader
        title="Comments"
        badge={activeSlide ? `${thisSlideCount}/${allSlidesCount}` : allSlidesCount}
        currentDock={currentDock}
        isStacked={isStacked}
        otherSide={otherSide}
        onMoveSide={(side) => setPanelDock('comments', side)}
        onStackWithOther={() => setPanelDock('comments', otherSide)}
        onCollapse={() => togglePanelCollapsed('comments')}
      />

      {/* Comments HUD Toolbar */}
      <div className="p-2 border-b border-[var(--app-border)] space-y-1.5 shrink-0 bg-[var(--app-panel)]">
        <div className="flex items-center justify-between gap-1">
          {/* Scope Segmented Control */}
          <div className="flex rounded-md bg-[var(--app-bg)] border border-[var(--app-border)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setCommentScope('slide')}
              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                commentScope === 'slide'
                  ? 'bg-[var(--app-surface-hover)] text-[var(--app-text)] font-medium'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              This ({thisSlideCount})
            </button>
            <button
              type="button"
              onClick={() => setCommentScope('all')}
              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                commentScope === 'all'
                  ? 'bg-[var(--app-surface-hover)] text-[var(--app-text)] font-medium'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              All ({allSlidesCount})
            </button>
          </div>

          <div className="flex items-center gap-1">
            {/* XY Toggle */}
            <button
              type="button"
              onClick={toggleShowXyCoords}
              title="Show live XY cursor coordinates on canvas"
              className={`h-6 px-1.5 rounded text-[10px] font-mono font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                config.showXyCoords
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              <Crosshair size={11} />
              <span>XY</span>
            </button>

            {/* Burn Pins Toggle */}
            <button
              type="button"
              onClick={toggleBurnPinsOnExport}
              title="Burn #1/#2 pin overlays onto exported PNG snapshots"
              className={`h-6 px-1.5 rounded text-[10px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                config.burnPinsOnExport
                  ? 'bg-red-500/20 border-red-500/50 text-red-300'
                  : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              <Flame size={11} />
              <span>Burn</span>
            </button>
          </div>
        </div>

        {/* Copy / Clear Actions */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void copyCommentsToClipboard(commentScope, false)}
            className="flex-1 h-7 px-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <Copy size={11} />
            <span>
              {exporting ? 'Exporting...' : commentScope === 'all' ? 'Copy All' : 'Copy Slide'}
            </span>
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void copyCommentsToClipboard(commentScope, true)}
            title="Flush & export PNGs, copy formatted feedback, and clear comments (recoverable via Undo Clear)"
            className="flex-1 h-7 px-2 rounded bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] disabled:opacity-50 border border-[var(--app-border-strong)] text-[11px] font-medium text-[var(--app-text)] transition-colors cursor-pointer"
          >
            Copy &amp; Clear
          </button>

          <button
            type="button"
            onClick={() => void clearComments(commentScope)}
            title={`Clear comments in ${commentScope === 'all' ? 'all slides' : 'this slide'}`}
            className="h-7 px-2 rounded bg-[var(--app-surface)] hover:bg-red-500/20 border border-[var(--app-border)] hover:border-red-500/40 text-[11px] text-[var(--app-text-muted)] hover:text-red-300 transition-colors cursor-pointer"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Persistent Undo Clear Banner (No auto-dismiss timer) */}
      {clearedCommentsSnapshot && (
        <div className="px-2.5 py-1.5 bg-amber-500/15 border-b border-amber-500/40 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-amber-200 truncate">
            Cleared {clearedCommentsSnapshot.count} comment
            {clearedCommentsSnapshot.count === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void undoClearComments()}
              className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw size={11} />
              <span>Undo Clear</span>
            </button>
            <button
              type="button"
              onClick={dismissUndoClear}
              title="Dismiss"
              className="p-0.5 rounded text-amber-300/80 hover:text-amber-100 hover:bg-amber-500/20 cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Per-Slide General Note */}
      <div className="p-2.5 border-b border-[var(--app-border)] shrink-0">
        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-subtle)] mb-1">
          Slide Context Note
        </label>
        <textarea
          value={noteDraft}
          disabled={!activeSlide}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={commitNote}
          placeholder={
            activeSlide
              ? `Overall note for ${activeSlide.title}...`
              : 'Select a slide to add a shot note'
          }
          rows={2}
          className="w-full resize-none rounded-md bg-[var(--app-bg)] border border-[var(--app-border)] focus:border-blue-500 px-2 py-1.5 text-xs text-[var(--app-text)] placeholder:text-[var(--app-text-subtle)] outline-none disabled:opacity-40"
        />
      </div>

      {/* Comment Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 space-y-2">
        {visibleRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--app-border)] p-4 text-center text-xs text-[var(--app-text-muted)] space-y-1.5">
            <MessageSquare size={18} className="mx-auto text-[var(--app-text-subtle)]" />
            <p className="font-medium text-[var(--app-text)]">
              {commentScope === 'all' ? 'No comments across project' : 'No pins on this slide yet'}
            </p>
            <p className="text-[11px] text-[var(--app-text-subtle)] leading-relaxed">
              <strong>Right-click</strong> on the canvas to drop a pin, or{' '}
              <strong>Right-drag</strong> to draw a bounding box. Hold{' '}
              <kbd className="px-1 py-0.5 rounded bg-[var(--app-surface)] border border-[var(--app-border)] text-[10px] font-mono">
                Shift
              </kbd>{' '}
              for Excalidraw&apos;s menu.
            </p>
          </div>
        ) : (
          visibleRows.map(({ slide, comment }) => {
            const isEditing = editingCommentId === comment.id
            const coords = formatCommentCoords(comment, slide.width, slide.height)
            const isActiveSlideRow = slide.id === activeSlideId

            return (
              <div
                key={comment.id}
                className={`rounded-lg border p-2 text-xs space-y-1.5 transition-colors ${
                  isActiveSlideRow
                    ? 'bg-[var(--app-surface)] border-[var(--app-border)]'
                    : 'bg-[var(--app-panel-strong)] border-[var(--app-border)]/70'
                }`}
              >
                {/* Header Row */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-red-500 text-white text-[10px] font-bold shrink-0">
                      #{comment.number}
                    </span>
                    <span className="px-1 py-0.5 rounded bg-[var(--app-bg)] border border-[var(--app-border)] text-[9px] font-semibold uppercase text-[var(--app-text-muted)] shrink-0">
                      {comment.type}
                    </span>

                    {(commentScope === 'all' || !isActiveSlideRow) && (
                      <button
                        type="button"
                        onClick={() => void focusComment(slide.id, comment.id)}
                        className="px-1.5 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 text-[10px] font-medium truncate cursor-pointer"
                        title={`Jump to ${slide.title}`}
                      >
                        {nextSlidePrefix(slide.order)} · {slide.title}
                      </button>
                    )}

                    {slide.includedInExport === false && (
                      <span
                        title="Unchecked in Slides Gallery (excluded from Copy All)"
                        className="px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px] shrink-0"
                      >
                        Excl
                      </span>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void focusComment(slide.id, comment.id)}
                      title="Jump to slide and highlight marker"
                      className="px-1.5 py-0.5 rounded bg-[var(--app-bg)] hover:bg-blue-600 hover:text-white border border-[var(--app-border)] text-[10px] font-semibold text-blue-300 flex items-center gap-0.5 cursor-pointer transition-colors"
                    >
                      <Navigation size={10} />
                      <span>Go</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copySingleCommentToClipboard(slide.id, comment.id)}
                      title="Copy this comment"
                      className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditing(comment)}
                      title="Edit comment"
                      className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
                    >
                      <Pencil size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteComment(slide.id, comment.id)}
                      title="Delete comment and renumber"
                      className="p-1 rounded text-[var(--app-text-muted)] hover:text-red-400 hover:bg-red-500/15 cursor-pointer"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Coordinates */}
                <div className="text-[10px] font-mono text-[var(--app-text-subtle)] truncate">
                  {coords}
                </div>

                {/* Body or Inline Editor */}
                {isEditing ? (
                  <div className="space-y-1.5">
                    <textarea
                      autoFocus
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === 'Escape') {
                          setEditingCommentId(null)
                        } else if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          void saveEdit(slide.id, comment.id)
                        }
                      }}
                      rows={2}
                      className="w-full resize-none rounded bg-[var(--app-bg)] border border-blue-500 px-2 py-1 text-xs text-[var(--app-text)] outline-none"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingCommentId(null)}
                        className="px-2 py-0.5 rounded bg-[var(--app-bg)] border border-[var(--app-border)] text-[10px] text-[var(--app-text-muted)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveEdit(slide.id, comment.id)}
                        className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--app-text)] whitespace-pre-wrap leading-snug">
                    {comment.text || (
                      <span className="italic text-[var(--app-text-subtle)]">(no note)</span>
                    )}
                  </p>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
