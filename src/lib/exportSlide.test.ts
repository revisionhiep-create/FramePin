import { describe, expect, it } from 'vitest'
import {
  computeClampedBoxBadgeOrigin,
  computeClampedPinCenter,
  computeMarkerMetrics,
  computeStrokeDrawOffset,
} from './exportGeometry'

describe('exportSlide geometry and marker scaling helpers', () => {
  it('scales pin radius and stroke width proportionally to slide resolution', () => {
    const hd = computeMarkerMetrics(1280, 720)
    const fhd = computeMarkerMetrics(1920, 1080)
    const uhd = computeMarkerMetrics(3840, 2160)
    const portrait = computeMarkerMetrics(1080, 1920)

    expect(hd.pinRadius).toBeLessThan(fhd.pinRadius)
    expect(fhd.pinRadius).toBeLessThan(uhd.pinRadius)
    expect(portrait.pinRadius).toBe(fhd.pinRadius)
    expect(uhd.boxStrokeWidth).toBeGreaterThan(fhd.boxStrokeWidth)
  })

  it('clamps pin badge centers near edges while preserving interior coordinates', () => {
    const interior = computeClampedPinCenter(500, 400, 18, 1920, 1080)
    expect(interior).toEqual({ cx: 500, cy: 400, wasClamped: false })

    const topLeft = computeClampedPinCenter(0, 0, 18, 1920, 1080)
    expect(topLeft).toEqual({ cx: 22, cy: 22, wasClamped: true })

    const bottomRight = computeClampedPinCenter(1920, 1080, 18, 1920, 1080)
    expect(bottomRight).toEqual({ cx: 1898, cy: 1058, wasClamped: true })
  })

  it('clamps box #N corner pill badges inside canvas bounds', () => {
    const topEdge = computeClampedBoxBadgeOrigin(100, 2, 48, 28, 1920, 1080)
    expect(topEdge.by).toBeGreaterThanOrEqual(4)
    expect(topEdge.bx).toBe(100)

    const rightEdge = computeClampedBoxBadgeOrigin(1900, 500, 48, 28, 1920, 1080)
    expect(rightEdge.bx).toBe(1920 - 48 - 4)
  })

  it('computes exact stroke draw offsets for artboard cropping at full and thumbnail scales', () => {
    expect(computeStrokeDrawOffset(120, 80, 1)).toEqual({ dx: 120, dy: 80 })
    expect(computeStrokeDrawOffset(-60, 40, 0.25)).toEqual({ dx: -15, dy: 10 })
  })
})
