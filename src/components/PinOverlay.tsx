import { useState } from 'react'
import { artboardToScreen, screenToArtboard } from '../lib/artboard'
import { normalizeBoxCoords, normalizePinCoords } from '../lib/comments'
import type { CanvasViewport, PinComment, SlideEntry } from '../types'

export interface DraftBoxRect {
  x: number
  y: number
  x2: number
  y2: number
}

interface PinOverlayProps {
  slide: SlideEntry
  viewport: CanvasViewport
  highlightedCommentId: string | null
  draftBox: DraftBoxRect | null
  wrapperRef: React.RefObject<HTMLDivElement | null>
  onUpdateGeometry: (
    commentId: string,
    geom: { x: number; y: number; x2?: number; y2?: number }
  ) => void
  onEditComment: (comment: PinComment, anchorLeft: number, anchorTop: number) => void
}

type DragPreview = {
  commentId: string
  x: number
  y: number
  x2?: number
  y2?: number
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se'

export function PinOverlay({
  slide,
  viewport,
  highlightedCommentId,
  draftBox,
  wrapperRef,
  onUpdateGeometry,
  onEditComment,
}: PinOverlayProps) {
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null)

  const startPinDrag = (comment: PinComment, startEvent: React.PointerEvent) => {
    if (startEvent.button !== 0) return
    startEvent.preventDefault()
    startEvent.stopPropagation()

    const startClientX = startEvent.clientX
    const startClientY = startEvent.clientY
    let moved = false
    let latest = { x: comment.x, y: comment.y }

    const onMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - startClientX, e.clientY - startClientY)
      if (dist > 3) moved = true
      if (!moved) return
      const rect = wrapperRef.current?.getBoundingClientRect()
      if (!rect) return
      const pt = screenToArtboard(e.clientX, e.clientY, rect, viewport)
      latest = normalizePinCoords(pt.x, pt.y, slide.width, slide.height)
      setDragPreview({ commentId: comment.id, ...latest })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragPreview(null)
      if (moved) {
        onUpdateGeometry(comment.id, latest)
      } else {
        const pos = artboardToScreen(comment.x, comment.y, viewport)
        onEditComment(comment, pos.left, pos.top)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startBoxMove = (comment: PinComment, startEvent: React.PointerEvent) => {
    if (startEvent.button !== 0) return
    startEvent.preventDefault()
    startEvent.stopPropagation()

    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!rect) return
    const startPt = screenToArtboard(startEvent.clientX, startEvent.clientY, rect, viewport)
    const origX = comment.x
    const origY = comment.y
    const origW = (comment.x2 ?? comment.x) - comment.x
    const origH = (comment.y2 ?? comment.y) - comment.y

    const startClientX = startEvent.clientX
    const startClientY = startEvent.clientY
    let moved = false
    let latest = { x: origX, y: origY, x2: origX + origW, y2: origY + origH }

    const onMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - startClientX, e.clientY - startClientY) > 3) {
        moved = true
      }
      if (!moved) return
      const curRect = wrapperRef.current?.getBoundingClientRect()
      if (!curRect) return
      const curPt = screenToArtboard(e.clientX, e.clientY, curRect, viewport)
      const dx = curPt.x - startPt.x
      const dy = curPt.y - startPt.y
      const nextX = Math.max(0, Math.min(slide.width - origW, Math.round(origX + dx)))
      const nextY = Math.max(0, Math.min(slide.height - origH, Math.round(origY + dy)))
      latest = {
        x: nextX,
        y: nextY,
        x2: nextX + origW,
        y2: nextY + origH,
      }
      setDragPreview({ commentId: comment.id, ...latest })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragPreview(null)
      if (moved) {
        onUpdateGeometry(comment.id, latest)
      } else {
        const pos = artboardToScreen(comment.x, comment.y, viewport)
        onEditComment(comment, pos.left, pos.top)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startBoxResize = (
    comment: PinComment,
    corner: ResizeCorner,
    startEvent: React.PointerEvent
  ) => {
    if (startEvent.button !== 0) return
    startEvent.preventDefault()
    startEvent.stopPropagation()

    const origX = comment.x
    const origY = comment.y
    const origX2 = comment.x2 ?? comment.x
    const origY2 = comment.y2 ?? comment.y

    const anchorX = corner === 'nw' || corner === 'sw' ? origX2 : origX
    const anchorY = corner === 'nw' || corner === 'ne' ? origY2 : origY
    let latest = { x: origX, y: origY, x2: origX2, y2: origY2 }

    const onMove = (e: PointerEvent) => {
      const curRect = wrapperRef.current?.getBoundingClientRect()
      if (!curRect) return
      const pt = screenToArtboard(e.clientX, e.clientY, curRect, viewport)
      latest = normalizeBoxCoords(anchorX, anchorY, pt.x, pt.y, slide.width, slide.height)
      setDragPreview({ commentId: comment.id, ...latest })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragPreview(null)
      onUpdateGeometry(comment.id, latest)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden">
      {/* Existing Saved Pins & Bounding Boxes */}
      {slide.comments.map((comment) => {
        const preview = dragPreview?.commentId === comment.id ? dragPreview : null
        const x = preview ? preview.x : comment.x
        const y = preview ? preview.y : comment.y
        const x2 = preview ? preview.x2 ?? comment.x2 ?? x : comment.x2 ?? x
        const y2 = preview ? preview.y2 ?? comment.y2 ?? y : comment.y2 ?? y
        const isHighlighted = highlightedCommentId === comment.id

        if (comment.type === 'pin') {
          const screen = artboardToScreen(x, y, viewport)
          return (
            <button
              key={comment.id}
              type="button"
              onPointerDown={(e) => startPinDrag(comment, e)}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              title={`#${comment.number}: ${comment.text || '(no text)'} — click to edit, drag to move`}
              style={{
                left: `${screen.left - 12}px`,
                top: `${screen.top - 12}px`,
              }}
              className={`framepin-marker pointer-events-auto absolute w-6 h-6 rounded-full bg-red-500 hover:bg-red-400 text-white text-[11px] font-bold flex items-center justify-center border-2 border-white shadow-lg cursor-grab active:cursor-grabbing transition-colors ${
                isHighlighted ? 'framepin-marker-pulse ring-4 ring-amber-400/70' : ''
              }`}
            >
              {comment.number}
            </button>
          )
        }

        const topLeft = artboardToScreen(x, y, viewport)
        const bottomRight = artboardToScreen(x2, y2, viewport)
        const boxW = Math.max(8, bottomRight.left - topLeft.left)
        const boxH = Math.max(8, bottomRight.top - topLeft.top)

        const corners: { id: ResizeCorner; left: number; top: number; cursor: string }[] = [
          { id: 'nw', left: -4, top: -4, cursor: 'nwse-resize' },
          { id: 'ne', left: boxW - 4, top: -4, cursor: 'nesw-resize' },
          { id: 'sw', left: -4, top: boxH - 4, cursor: 'nesw-resize' },
          { id: 'se', left: boxW - 4, top: boxH - 4, cursor: 'nwse-resize' },
        ]

        return (
          <div
            key={comment.id}
            style={{
              left: `${topLeft.left}px`,
              top: `${topLeft.top}px`,
              width: `${boxW}px`,
              height: `${boxH}px`,
            }}
            className={`framepin-marker absolute border-2 border-dashed border-red-500 bg-red-500/15 rounded-sm ${
              isHighlighted ? 'ring-4 ring-amber-400/80 border-solid' : ''
            }`}
          >
            {/* Draggable / Clickable #N Corner Badge */}
            <button
              type="button"
              onPointerDown={(e) => startBoxMove(comment, e)}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              title={`#${comment.number}: ${comment.text || '(no text)'} — click to edit, drag to move box`}
              className={`pointer-events-auto absolute -top-3 -left-1 px-1.5 h-5 rounded-full bg-red-500 hover:bg-red-400 text-white text-[10px] font-bold border border-white shadow flex items-center justify-center cursor-grab active:cursor-grabbing ${
                isHighlighted ? 'framepin-marker-pulse' : ''
              }`}
            >
              #{comment.number}
            </button>

            {/* 4 Corner Resize Handles */}
            {corners.map((c) => (
              <div
                key={c.id}
                onPointerDown={(e) => startBoxResize(comment, c.id, e)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                style={{ left: `${c.left}px`, top: `${c.top}px`, cursor: c.cursor }}
                className="pointer-events-auto absolute w-2.5 h-2.5 rounded-xs bg-white border border-red-600 shadow"
              />
            ))}
          </div>
        )
      })}

      {/* Live Rubber-Band Bounding Box While Dragging */}
      {draftBox && (() => {
        const tl = artboardToScreen(draftBox.x, draftBox.y, viewport)
        const br = artboardToScreen(draftBox.x2, draftBox.y2, viewport)
        const w = Math.max(2, br.left - tl.left)
        const h = Math.max(2, br.top - tl.top)
        return (
          <div
            style={{
              left: `${tl.left}px`,
              top: `${tl.top}px`,
              width: `${w}px`,
              height: `${h}px`,
            }}
            className="absolute border-2 border-dashed border-red-400 bg-red-500/20 rounded-sm"
          >
            <div className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-mono whitespace-nowrap shadow">
              {draftBox.x}..{draftBox.x2}, {draftBox.y}..{draftBox.y2}
            </div>
          </div>
        )
      })()}
    </div>
  )
}
