import type { PinComment, SlideRotation } from '../types'

export type RotateDirection = 'cw' | 'ccw'

export function nextSlideRotation(
  current: SlideRotation | undefined,
  dir: RotateDirection
): SlideRotation {
  const base = current || 0
  const delta = dir === 'cw' ? 90 : 270
  const next = (base + delta) % 360
  return next as SlideRotation
}

export function rotatePoint90(
  x: number,
  y: number,
  width: number,
  height: number,
  dir: RotateDirection
): { x: number; y: number } {
  if (dir === 'cw') {
    return { x: height - y, y: x }
  }
  return { x: y, y: width - x }
}

function clampCoord(val: number, max: number): number {
  return Math.max(0, Math.min(max, Math.round(val)))
}

export function rotateComments90(
  comments: PinComment[],
  width: number,
  height: number,
  dir: RotateDirection
): PinComment[] {
  const newW = height
  const newH = width

  return comments.map((c) => {
    if (c.type === 'box') {
      const p1 = rotatePoint90(c.x, c.y, width, height, dir)
      const p2 = rotatePoint90(c.x2 ?? c.x, c.y2 ?? c.y, width, height, dir)
      const minX = clampCoord(Math.min(p1.x, p2.x), newW)
      const minY = clampCoord(Math.min(p1.y, p2.y), newH)
      const maxX = clampCoord(Math.max(p1.x, p2.x), newW)
      const maxY = clampCoord(Math.max(p1.y, p2.y), newH)
      return {
        ...c,
        x: minX,
        y: minY,
        x2: maxX,
        y2: maxY,
      }
    }

    const pt = rotatePoint90(c.x, c.y, width, height, dir)
    return {
      ...c,
      x: clampCoord(pt.x, newW),
      y: clampCoord(pt.y, newH),
    }
  })
}

function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2
  let wrapped = ((rad % twoPi) + twoPi) % twoPi
  if (Math.abs(wrapped) < 1e-9 || Math.abs(wrapped - twoPi) < 1e-9) {
    wrapped = 0
  }
  return wrapped
}

export function rotateElements90(
  elements: readonly any[],
  width: number,
  height: number,
  dir: RotateDirection
): any[] {
  const deltaAngle = dir === 'cw' ? Math.PI / 2 : -Math.PI / 2

  return (elements || []).map((el) => {
    if (Array.isArray(el.points) && el.points.length > 0) {
      let minPx = Infinity
      let maxPx = -Infinity
      let minPy = Infinity
      let maxPy = -Infinity
      for (const pt of el.points) {
        if (pt[0] < minPx) minPx = pt[0]
        if (pt[0] > maxPx) maxPx = pt[0]
        if (pt[1] < minPy) minPy = pt[1]
        if (pt[1] > maxPy) maxPy = pt[1]
      }

      const cx = el.x + (minPx + maxPx) / 2
      const cy = el.y + (minPy + maxPy) / 2
      const angle = el.angle || 0
      const cosA = angle ? Math.cos(angle) : 1
      const sinA = angle ? Math.sin(angle) : 0

      const rotatedWorldPoints = el.points.map(([px, py]: [number, number]) => {
        const dx = el.x + px - cx
        const dy = el.y + py - cy
        const wx = angle ? cx + dx * cosA - dy * sinA : el.x + px
        const wy = angle ? cy + dx * sinA + dy * cosA : el.y + py
        return rotatePoint90(wx, wy, width, height, dir)
      })

      const newX = rotatedWorldPoints[0].x
      const newY = rotatedWorldPoints[0].y

      let rMinX = Infinity
      let rMaxX = -Infinity
      let rMinY = Infinity
      let rMaxY = -Infinity
      const relPoints = rotatedWorldPoints.map((p: { x: number; y: number }) => {
        const rx = p.x - newX
        const ry = p.y - newY
        if (rx < rMinX) rMinX = rx
        if (rx > rMaxX) rMaxX = rx
        if (ry < rMinY) rMinY = ry
        if (ry > rMaxY) rMaxY = ry
        return [rx, ry]
      })

      return {
        ...el,
        x: newX,
        y: newY,
        width: rMaxX - rMinX,
        height: rMaxY - rMinY,
        points: relPoints,
        angle: 0,
        version: (el.version || 1) + 1,
        versionNonce: Math.floor(Math.random() * 1e9),
      }
    }

    const cx = el.x + (el.width || 0) / 2
    const cy = el.y + (el.height || 0) / 2
    const newCenter = rotatePoint90(cx, cy, width, height, dir)

    return {
      ...el,
      x: newCenter.x - (el.width || 0) / 2,
      y: newCenter.y - (el.height || 0) / 2,
      angle: normalizeAngle((el.angle || 0) + deltaAngle),
      version: (el.version || 1) + 1,
      versionNonce: Math.floor(Math.random() * 1e9),
    }
  })
}
