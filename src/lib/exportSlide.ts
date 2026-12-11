import { exportToCanvas, getCommonBounds } from '@excalidraw/excalidraw'
import type { BaseImageAsset, PinComment, SlideEntry } from '../types'
import {
  computeClampedBoxBadgeOrigin,
  computeClampedPinCenter,
  computeMarkerMetrics,
  computeStrokeDrawOffset,
} from './exportGeometry'

export {
  computeClampedBoxBadgeOrigin,
  computeClampedPinCenter,
  computeMarkerMetrics,
  computeStrokeDrawOffset,
  type MarkerMetrics,
} from './exportGeometry'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image for export'))
    img.src = src
  })
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

export async function renderSlideToCanvas(
  slide: SlideEntry,
  baseImage: BaseImageAsset | null,
  userElements: readonly any[],
  userFiles: Record<string, any>,
  scale = 1
): Promise<HTMLCanvasElement> {
  const outW = Math.max(1, Math.round(slide.width * scale))
  const outH = Math.max(1, Math.round(slide.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Failed to initialize 2D export canvas')
  }

  // Always exclude Onion Skin & Background Dimmer from exported snapshots so AI sees true colors
  if (baseImage?.dataUrl) {
    try {
      const img = await loadImage(baseImage.dataUrl)
      ctx.drawImage(img, 0, 0, outW, outH)
    } catch {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, outW, outH)
    }
  } else {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, outW, outH)
  }

  const activeStrokes = (userElements || []).filter((el) => el && !el.isDeleted)
  if (activeStrokes.length > 0) {
    try {
      const [minX, minY] = getCommonBounds(activeStrokes)
      const strokesCanvas = await exportToCanvas({
        elements: activeStrokes,
        files: userFiles || {},
        appState: {
          exportBackground: false,
          viewBackgroundColor: 'transparent',
          exportWithDarkMode: false,
        },
        exportPadding: 0,
        getDimensions: (w: number, h: number) => ({
          width: Math.max(1, Math.round(w * scale)),
          height: Math.max(1, Math.round(h * scale)),
          scale,
        }),
      })
      const { dx, dy } = computeStrokeDrawOffset(minX, minY, scale)
      ctx.drawImage(strokesCanvas, dx, dy)
    } catch (err) {
      console.warn('[FramePin] Stroke render failed during slide export:', err)
    }
  }

  return canvas
}

export function drawBurnedMarkers(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  comments: PinComment[]
): void {
  if (!comments || comments.length === 0) return

  const metrics = computeMarkerMetrics(width, height)
  const boxes = comments.filter((c) => c.type === 'box')
  const pins = comments.filter((c) => c.type === 'pin')

  // 1. Draw bounding boxes first so pin badges stay crisp on top
  for (const box of boxes) {
    const x1 = Math.min(box.x, box.x2 ?? box.x)
    const y1 = Math.min(box.y, box.y2 ?? box.y)
    const x2 = Math.max(box.x, box.x2 ?? box.x)
    const y2 = Math.max(box.y, box.y2 ?? box.y)
    const bw = Math.max(4, x2 - x1)
    const bh = Math.max(4, y2 - y1)

    ctx.save()
    ctx.fillStyle = 'rgba(239, 68, 68, 0.14)'
    ctx.fillRect(x1, y1, bw, bh)

    // Dark outer halo for contrast on bright/white images
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)'
    ctx.lineWidth = metrics.boxStrokeWidth + 2
    ctx.setLineDash([])
    ctx.strokeRect(x1, y1, bw, bh)

    // Crisp dashed coral outline
    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = metrics.boxStrokeWidth
    ctx.setLineDash(metrics.dashPattern)
    ctx.strokeRect(x1, y1, bw, bh)
    ctx.setLineDash([])

    // #N corner badge pill
    const label = `#${box.number}`
    ctx.font = `700 ${metrics.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
    const textWidth = ctx.measureText(label).width
    const padX = Math.round(10 * metrics.scaleFactor)
    const badgeW = Math.max(Math.round(34 * metrics.scaleFactor), Math.ceil(textWidth + padX * 2))
    const badgeH = Math.round(28 * metrics.scaleFactor)
    const { bx, by } = computeClampedBoxBadgeOrigin(x1, y1, badgeW, badgeH, width, height)

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = Math.round(6 * metrics.scaleFactor)
    ctx.shadowOffsetY = Math.round(2 * metrics.scaleFactor)

    drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, Math.round(6 * metrics.scaleFactor))
    ctx.fillStyle = '#ef4444'
    ctx.fill()

    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = Math.max(1.5, metrics.haloWidth * 0.75)
    ctx.stroke()

    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + badgeW / 2, by + badgeH / 2 + 1)
    ctx.restore()
  }

  // 2. Draw circular #N pins
  for (const pin of pins) {
    const { cx, cy, wasClamped } = computeClampedPinCenter(
      pin.x,
      pin.y,
      metrics.pinRadius,
      width,
      height
    )

    ctx.save()
    if (wasClamped) {
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(2, metrics.haloWidth)
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(pin.x, pin.y)
      ctx.stroke()

      ctx.strokeStyle = '#ef4444'
      ctx.lineWidth = Math.max(1.5, metrics.haloWidth * 0.65)
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(pin.x, pin.y)
      ctx.stroke()

      ctx.fillStyle = '#ef4444'
      ctx.beginPath()
      ctx.arc(pin.x, pin.y, Math.max(3, Math.round(4 * metrics.scaleFactor)), 0, Math.PI * 2)
      ctx.fill()
    }

    // Dark outer halo
    ctx.beginPath()
    ctx.arc(cx, cy, metrics.pinRadius + metrics.haloWidth, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'
    ctx.fill()

    // White ring
    ctx.beginPath()
    ctx.arc(cx, cy, metrics.pinRadius + Math.max(1, metrics.haloWidth * 0.55), 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()

    // Coral fill
    ctx.beginPath()
    ctx.arc(cx, cy, metrics.pinRadius, 0, Math.PI * 2)
    ctx.fillStyle = '#ef4444'
    ctx.fill()

    // Bold white number
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 ${metrics.fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(pin.number), cx, cy + 1)
    ctx.restore()
  }
}

export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b)
      else reject(new Error('Failed to encode PNG blob'))
    }, 'image/png')
  })
  return new Uint8Array(await blob.arrayBuffer())
}

export async function renderSlideExportPngs(
  slide: SlideEntry,
  baseImage: BaseImageAsset | null,
  userElements: readonly any[],
  userFiles: Record<string, any>,
  burnPins: boolean
): Promise<{ cleanPng: Uint8Array; pinsPng: Uint8Array | null }> {
  const cleanCanvas = await renderSlideToCanvas(slide, baseImage, userElements, userFiles, 1)
  const cleanPng = await canvasToPngBytes(cleanCanvas)

  if (!burnPins || slide.comments.length === 0) {
    return { cleanPng, pinsPng: null }
  }

  const pinsCanvas = document.createElement('canvas')
  pinsCanvas.width = cleanCanvas.width
  pinsCanvas.height = cleanCanvas.height
  const pinsCtx = pinsCanvas.getContext('2d')
  if (!pinsCtx) {
    throw new Error('Failed to create pins overlay canvas context')
  }
  pinsCtx.drawImage(cleanCanvas, 0, 0)
  drawBurnedMarkers(pinsCtx, slide.width, slide.height, slide.comments)
  const pinsPng = await canvasToPngBytes(pinsCanvas)

  return { cleanPng, pinsPng }
}
