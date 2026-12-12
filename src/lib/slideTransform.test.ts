import { describe, expect, it } from 'vitest'
import {
  nextSlideRotation,
  rotateComments90,
  rotateElements90,
} from './slideTransform'
import type { PinComment } from '../types'

describe('slideTransform 90-degree rotation helpers', () => {
  it('cycles slide rotation angles cleanly CW and CCW', () => {
    expect(nextSlideRotation(undefined, 'cw')).toBe(90)
    expect(nextSlideRotation(90, 'cw')).toBe(180)
    expect(nextSlideRotation(270, 'cw')).toBe(0)

    expect(nextSlideRotation(undefined, 'ccw')).toBe(270)
    expect(nextSlideRotation(270, 'ccw')).toBe(180)
    expect(nextSlideRotation(90, 'ccw')).toBe(0)
  })

  it('rotates pins and bounding boxes accurately and roundtrips across 4 CW steps', () => {
    const W = 1920
    const H = 1080
    const comments: PinComment[] = [
      {
        id: 'p1',
        number: 1,
        type: 'pin',
        x: 200,
        y: 100,
        text: 'Corner pin',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'b1',
        number: 2,
        type: 'box',
        x: 100,
        y: 50,
        x2: 400,
        y2: 250,
        text: 'Box',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]

    const cw1 = rotateComments90(comments, W, H, 'cw')
    expect(cw1[0]).toMatchObject({ x: 980, y: 200 })
    expect(cw1[1]).toMatchObject({ x: 830, y: 100, x2: 1030, y2: 400 })

    // Rotating back CCW restores exact coordinates
    const restored = rotateComments90(cw1, H, W, 'ccw')
    expect(restored[0]).toMatchObject({ x: 200, y: 100 })
    expect(restored[1]).toMatchObject({ x: 100, y: 50, x2: 400, y2: 250 })
  })

  it('rotates rectangles and freedraw strokes accurately across 4 CW rotations', () => {
    const rect = {
      id: 'r1',
      type: 'rectangle',
      x: 100,
      y: 200,
      width: 300,
      height: 100,
      angle: 0,
      version: 1,
    }
    const stroke = {
      id: 'f1',
      type: 'freedraw',
      x: 500,
      y: 300,
      width: 100,
      height: 60,
      points: [
        [0, 0],
        [-40, 20],
        [60, -40],
      ],
      angle: 0,
      version: 1,
    }

    let w = 1000
    let h = 600
    let els: any[] = [rect, stroke]

    for (let i = 0; i < 4; i += 1) {
      els = rotateElements90(els, w, h, 'cw')
      const nextW = h
      h = w
      w = nextW
    }

    expect(els[0].x).toBeCloseTo(rect.x, 5)
    expect(els[0].y).toBeCloseTo(rect.y, 5)
    expect(els[0].angle).toBeCloseTo(0, 5)

    expect(els[1].x).toBeCloseTo(stroke.x, 5)
    expect(els[1].y).toBeCloseTo(stroke.y, 5)
    expect(els[1].points[1][0]).toBeCloseTo(-40, 5)
    expect(els[1].points[1][1]).toBeCloseTo(20, 5)
    expect(els[1].points[2][0]).toBeCloseTo(60, 5)
    expect(els[1].points[2][1]).toBeCloseTo(-40, 5)
  })
})
