import { useEffect, useRef, useState } from 'react'
import { Copy, Trash2 } from 'lucide-react'
import { formatCommentCoords } from '../lib/comments'
import type { PinComment, SlideEntry } from '../types'

export interface PopoverSession {
  mode: 'create' | 'edit'
  commentId?: string
  number: number
  type: 'pin' | 'box'
  x: number
  y: number
  x2?: number
  y2?: number
  initialText: string
  anchorLeft: number
  anchorTop: number
}

interface PinPopoverProps {
  popover: PopoverSession
  slide: SlideEntry
  containerWidth: number
  containerHeight: number
  onCancel: () => void
  onCoordsOnly: (draft: { type: 'pin' | 'box'; x: number; y: number; x2?: number; y2?: number }) => void
  onSave: (text: string, copyAfter: boolean) => void
  onDelete?: (commentId: string) => void
}

export function PinPopover({
  popover,
  slide,
  containerWidth,
  containerHeight,
  onCancel,
  onCoordsOnly,
  onSave,
  onDelete,
}: PinPopoverProps) {
  const [text, setText] = useState(popover.initialText)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setText(popover.initialText)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
      textareaRef.current?.select()
    })
  }, [popover])

  const popWidth = 310
  const popHeight = 180
  const clampedLeft = Math.max(
    8,
    Math.min(containerWidth - popWidth - 8, Math.round(popover.anchorLeft + 14))
  )
  const clampedTop = Math.max(
    8,
    Math.min(containerHeight - popHeight - 8, Math.round(popover.anchorTop + 14))
  )

  const coordsText = formatCommentCoords(
    {
      type: popover.type,
      x: popover.x,
      y: popover.y,
      x2: popover.x2,
      y2: popover.y2,
    },
    slide.width,
    slide.height
  )

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSave(text, false)
    }
  }

  return (
    <div
      style={{ left: `${clampedLeft}px`, top: `${clampedTop}px`, width: `${popWidth}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className="framepin-popover absolute z-40 rounded-lg bg-[var(--app-panel)] border border-[var(--app-border-strong)] shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-2.5 py-1.5 bg-[var(--app-panel-strong)] border-b border-[var(--app-border)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-red-500 text-white text-[10px] font-bold shrink-0">
            #{popover.number}
          </span>
          <span className="text-[11px] font-medium text-[var(--app-text)] truncate">
            {slide.title}
          </span>
        </div>
        <span className="text-[10px] font-mono text-[var(--app-text-muted)] truncate">
          {coordsText}
        </span>
      </div>

      {/* Textarea */}
      <div className="p-2.5">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          placeholder="Type visual feedback... (Enter to save, Shift+Enter newline)"
          className="w-full resize-none rounded-md bg-[var(--app-bg)] border border-[var(--app-border)] focus:border-blue-500 px-2 py-1.5 text-xs text-[var(--app-text)] placeholder:text-[var(--app-text-subtle)] outline-none"
        />

        {/* Footer Buttons */}
        <div className="mt-2 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onCancel}
              className="px-2 py-1 rounded text-[11px] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                onCoordsOnly({
                  type: popover.type,
                  x: popover.x,
                  y: popover.y,
                  x2: popover.x2,
                  y2: popover.y2,
                })
              }
              title="Copy coordinates & image path without saving comment"
              className="px-2 py-1 rounded text-[11px] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-[var(--app-text)] flex items-center gap-1 cursor-pointer"
            >
              <Copy size={11} />
              <span>Coords Only</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            {popover.mode === 'edit' && popover.commentId && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(popover.commentId!)}
                title="Delete comment"
                className="p-1.5 rounded text-red-400 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 size={12} />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSave(text, false)}
              className="px-2 py-1 rounded text-[11px] font-medium bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border-strong)] text-[var(--app-text)] cursor-pointer"
            >
              {popover.mode === 'edit' ? 'Update' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => onSave(text, true)}
              className="px-2.5 py-1 rounded text-[11px] font-medium bg-red-600 hover:bg-red-500 text-white cursor-pointer"
            >
              Save &amp; Copy
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export type CommentDraftEdit = Pick<PinComment, 'type' | 'x' | 'y' | 'x2' | 'y2'>
