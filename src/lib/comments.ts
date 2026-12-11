import type { CanvasViewport, PinComment, SlideEntry } from '../types'
import { exportStemForSlide, joinPath } from './session'

export interface PinDraftInput {
  type: 'pin' | 'box'
  x: number
  y: number
  x2?: number
  y2?: number
}

export function normalizePinCoords(
  x: number,
  y: number,
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(width, Math.round(x))),
    y: Math.max(0, Math.min(height, Math.round(y))),
  }
}

export function normalizeBoxCoords(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  height: number
): { x: number; y: number; x2: number; y2: number } {
  const cx1 = Math.max(0, Math.min(width, Math.round(x1)))
  const cy1 = Math.max(0, Math.min(height, Math.round(y1)))
  const cx2 = Math.max(0, Math.min(width, Math.round(x2)))
  const cy2 = Math.max(0, Math.min(height, Math.round(y2)))
  return {
    x: Math.min(cx1, cx2),
    y: Math.min(cy1, cy2),
    x2: Math.max(cx1, cx2),
    y2: Math.max(cy1, cy2),
  }
}

export function formatPercent(value: number, total: number): string {
  return `${((value / Math.max(1, total)) * 100).toFixed(1)}%`
}

export function formatCommentCoords(
  comment: Pick<PinComment, 'type' | 'x' | 'y' | 'x2' | 'y2'>,
  width: number,
  height: number
): string {
  if (comment.type === 'box') {
    const x2 = comment.x2 ?? comment.x
    const y2 = comment.y2 ?? comment.y
    const px1 = formatPercent(comment.x, width)
    const px2 = formatPercent(x2, width)
    const py1 = formatPercent(comment.y, height)
    const py2 = formatPercent(y2, height)
    return `x=${comment.x}..${x2}, y=${comment.y}..${y2} (${px1}..${px2}, ${py1}..${py2})`
  }

  const px = formatPercent(comment.x, width)
  const py = formatPercent(comment.y, height)
  return `x=${comment.x}, y=${comment.y} (${px}, ${py})`
}

export function renumberComments(comments: PinComment[]): PinComment[] {
  return comments.map((comment, idx) => ({
    ...comment,
    number: idx + 1,
  }))
}

export function getSlideExportImagePath(
  projectDir: string,
  slide: SlideEntry,
  burnPins: boolean
): string {
  const stem = exportStemForSlide(slide)
  const suffix = burnPins && slide.comments.length > 0 ? `${stem}_pins.png` : `${stem}.png`
  return joinPath(projectDir, '.exports', suffix)
}

export function formatCoordsOnlyClipboard(
  draft: PinDraftInput,
  slide: SlideEntry,
  imagePath: string
): string {
  const tag = draft.type === 'box' ? 'BOX' : 'PIN'
  const coords = formatCommentCoords(draft, slide.width, slide.height)
  return [
    `Slide: ${slide.title} (${slide.width}x${slide.height})`,
    `Image: ${imagePath}`,
    `[${tag}] ${coords}`,
  ].join('\n')
}

export function formatSingleCommentClipboard(
  comment: PinComment,
  slide: SlideEntry,
  imagePath: string
): string {
  const tag = comment.type === 'box' ? 'BOX' : 'PIN'
  const coords = formatCommentCoords(comment, slide.width, slide.height)
  const lines = [
    `=== Slide ${slide.order + 1}: ${slide.title} (${slide.width}x${slide.height}) ===`,
    `Image: ${imagePath}`,
  ]
  if (slide.note.trim().length > 0) {
    lines.push(`Note: ${slide.note.trim()}`)
  }
  lines.push('')
  lines.push(`#${comment.number} [${tag}] ${coords}`)
  if (comment.text.trim().length > 0) {
    lines.push(comment.text.trim())
  }
  return lines.join('\n')
}

export function shouldIncludeSlideInExport(slide: SlideEntry): boolean {
  if (slide.includedInExport === false) {
    return false
  }
  return (
    slide.comments.length > 0 ||
    slide.note.trim().length > 0 ||
    Boolean(slide.hasUserStrokes)
  )
}

export function formatProjectClipboard(
  projectName: string,
  projectDir: string,
  slides: SlideEntry[],
  scope: 'slide' | 'all',
  activeSlideId: string | null,
  burnPins: boolean
): { text: string; slideCount: number; commentCount: number } {
  const selectedSlides =
    scope === 'slide'
      ? slides.filter((s) => s.id === activeSlideId)
      : slides.filter(shouldIncludeSlideInExport)

  const totalComments = selectedSlides.reduce((sum, s) => sum + s.comments.length, 0)
  const slideLabel = selectedSlides.length === 1 ? 'slide' : 'slides'
  const commentLabel = totalComments === 1 ? 'comment' : 'comments'

  const sections: string[] = [
    `FramePin Project: ${projectName} (${selectedSlides.length} ${slideLabel}, ${totalComments} ${commentLabel})`,
  ]

  for (const slide of selectedSlides) {
    const imagePath = getSlideExportImagePath(projectDir, slide, burnPins)
    const block: string[] = [
      `=== Slide ${slide.order + 1}: ${slide.title} (${slide.width}x${slide.height}) ===`,
      `Image: ${imagePath}`,
    ]
    if (slide.note.trim().length > 0) {
      block.push(`Note: ${slide.note.trim()}`)
    }
    for (const comment of slide.comments) {
      const tag = comment.type === 'box' ? 'BOX' : 'PIN'
      const coords = formatCommentCoords(comment, slide.width, slide.height)
      block.push('')
      block.push(`#${comment.number} [${tag}] ${coords}`)
      if (comment.text.trim().length > 0) {
        block.push(comment.text.trim())
      }
    }
    sections.push(block.join('\n'))
  }

  return {
    text: sections.join('\n\n'),
    slideCount: selectedSlides.length,
    commentCount: totalComments,
  }
}

export function computeFocusViewportForComment(
  comment: PinComment,
  containerW: number,
  containerH: number,
  currentZoom: number,
  artboardW: number,
  artboardH: number
): CanvasViewport {
  const safeW = Math.max(200, containerW)
  const safeH = Math.max(200, containerH)

  let centerX = comment.x
  let centerY = comment.y
  let targetZoom = Math.max(0.75, Math.min(1.5, currentZoom || 1))

  if (comment.type === 'box') {
    const x2 = comment.x2 ?? comment.x
    const y2 = comment.y2 ?? comment.y
    centerX = (comment.x + x2) / 2
    centerY = (comment.y + y2) / 2
    const boxW = Math.max(40, Math.abs(x2 - comment.x))
    const boxH = Math.max(40, Math.abs(y2 - comment.y))
    const fitBoxZoom = Math.min(
      Math.max(120, safeW - 140) / boxW,
      Math.max(120, safeH - 140) / boxH
    )
    targetZoom = Math.max(0.25, Math.min(1.5, Math.max(currentZoom || 0.75, Math.min(fitBoxZoom, 1.5))))
    if (boxW * targetZoom > safeW - 80 || boxH * targetZoom > safeH - 80) {
      targetZoom = Math.max(0.1, Math.min(1.5, fitBoxZoom))
    }
  }

  centerX = Math.max(0, Math.min(artboardW, centerX))
  centerY = Math.max(0, Math.min(artboardH, centerY))

  return {
    scrollX: safeW / (2 * targetZoom) - centerX,
    scrollY: safeH / (2 * targetZoom) - centerY,
    zoom: Number(targetZoom.toFixed(4)),
  }
}
