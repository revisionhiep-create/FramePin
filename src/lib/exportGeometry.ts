export interface MarkerMetrics {
  scaleFactor: number
  pinRadius: number
  fontSize: number
  boxStrokeWidth: number
  haloWidth: number
  dashPattern: [number, number]
}

export function computeMarkerMetrics(width: number, height: number): MarkerMetrics {
  const areaSqrt = Math.sqrt(Math.max(1, width) * Math.max(1, height))
  const scaleFactor = Math.max(0.7, Math.min(2.6, areaSqrt / 1440))
  return {
    scaleFactor,
    pinRadius: Math.round(18 * scaleFactor),
    fontSize: Math.round(18 * scaleFactor),
    boxStrokeWidth: Math.max(2.5, Math.round(3.5 * scaleFactor)),
    haloWidth: Math.max(2, Math.round(3 * scaleFactor)),
    dashPattern: [Math.round(10 * scaleFactor), Math.round(6 * scaleFactor)],
  }
}

export function computeClampedPinCenter(
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number
): { cx: number; cy: number; wasClamped: boolean } {
  const margin = radius + 4
  const maxX = Math.max(margin, width - margin)
  const maxY = Math.max(margin, height - margin)
  const cx = Math.max(margin, Math.min(maxX, Math.round(x)))
  const cy = Math.max(margin, Math.min(maxY, Math.round(y)))
  return {
    cx,
    cy,
    wasClamped: Math.abs(cx - x) > 1 || Math.abs(cy - y) > 1,
  }
}

export function computeClampedBoxBadgeOrigin(
  x: number,
  y: number,
  badgeW: number,
  badgeH: number,
  width: number,
  height: number
): { bx: number; by: number } {
  const desiredX = Math.round(x)
  const desiredY = Math.round(y - badgeH * 0.55)
  const maxX = Math.max(4, width - badgeW - 4)
  const maxY = Math.max(4, height - badgeH - 4)
  return {
    bx: Math.max(4, Math.min(maxX, desiredX)),
    by: Math.max(4, Math.min(maxY, desiredY)),
  }
}

export function computeStrokeDrawOffset(
  minX: number,
  minY: number,
  scale: number
): { dx: number; dy: number } {
  return {
    dx: Math.round(minX * scale),
    dy: Math.round(minY * scale),
  }
}
