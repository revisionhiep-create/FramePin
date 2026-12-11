import { describe, expect, it } from 'vitest'
import {
  computeFocusViewportForComment,
  formatCommentCoords,
  formatCoordsOnlyClipboard,
  formatProjectClipboard,
  formatSingleCommentClipboard,
  normalizeBoxCoords,
  renumberComments,
  shouldIncludeSlideInExport,
} from './comments'
import type { PinComment, SlideEntry } from '../types'

const makeSlide = (overrides: Partial<SlideEntry> = {}): SlideEntry => ({
  id: 'slide-1',
  order: 0,
  title: '01_intro',
  file: '01_intro.excalidraw',
  width: 1920,
  height: 1080,
  note: '',
  backgroundDim: 0,
  comments: [],
  includedInExport: true,
  hasUserStrokes: false,
  ...overrides,
})

const pin1: PinComment = {
  id: 'c1',
  number: 1,
  type: 'pin',
  x: 420,
  y: 310,
  text: 'Mascot enters here, snappy ease-out',
  createdAt: '2026-12-10T00:00:00.000Z',
}

const box2: PinComment = {
  id: 'c2',
  number: 2,
  type: 'box',
  x: 980,
  y: 200,
  x2: 1540,
  y2: 640,
  text: 'Place feature card here, fade in 0.3s after #1',
  createdAt: '2026-12-10T00:01:00.000Z',
}

describe('comments geometry and clipboard formatting', () => {
  it('normalizes and clamps bounding box coordinates so x <= x2 and y <= y2', () => {
    expect(normalizeBoxCoords(1600, 700, 900, 150, 1920, 1080)).toEqual({
      x: 900,
      y: 150,
      x2: 1600,
      y2: 700,
    })
    expect(normalizeBoxCoords(-40, -10, 2100, 1200, 1920, 1080)).toEqual({
      x: 0,
      y: 0,
      x2: 1920,
      y2: 1080,
    })
  })

  it('formats pixel and percentage coordinates for pins and boxes', () => {
    expect(formatCommentCoords(pin1, 1920, 1080)).toBe('x=420, y=310 (21.9%, 28.7%)')
    expect(formatCommentCoords(box2, 1920, 1080)).toBe(
      'x=980..1540, y=200..640 (51.0%..80.2%, 18.5%..59.3%)'
    )
  })

  it('renumbers remaining comments sequentially starting at 1', () => {
    const renumbered = renumberComments([
      { ...box2, number: 5 },
      { ...pin1, number: 9 },
    ])
    expect(renumbered.map((c) => c.number)).toEqual([1, 2])
  })

  it('includes slides with comments, notes, or user strokes while honoring includedInExport', () => {
    expect(shouldIncludeSlideInExport(makeSlide())).toBe(false)
    expect(shouldIncludeSlideInExport(makeSlide({ note: 'Beat 1' }))).toBe(true)
    expect(shouldIncludeSlideInExport(makeSlide({ hasUserStrokes: true }))).toBe(true)
    expect(
      shouldIncludeSlideInExport(makeSlide({ comments: [pin1], includedInExport: false }))
    ).toBe(false)
  })

  it('formats Section 9 clipboard prompt omitting empty Note lines and blank slides', () => {
    const s1 = makeSlide({
      order: 0,
      title: '01_intro',
      file: '01_intro.excalidraw',
      note: 'Beat 1 — mascot slides in from left, 1.5s',
      comments: [pin1, box2],
    })
    const s2 = makeSlide({
      id: 'slide-2',
      order: 1,
      title: '02_blank',
      file: '02_blank.excalidraw',
    })
    const s3 = makeSlide({
      id: 'slide-3',
      order: 2,
      title: '03_zoom',
      file: '03_zoom.excalidraw',
      comments: [{ ...box2, number: 1, x: 600, x2: 1320, y: 150, y2: 900, text: 'Zoom here' }],
    })

    const res = formatProjectClipboard(
      'YouTube-Video-Studio',
      'C:\\Users\\revis\\art\\YouTube-Video-Studio\\storyboards',
      [s1, s2, s3],
      'all',
      s1.id,
      true
    )

    expect(res.slideCount).toBe(2)
    expect(res.commentCount).toBe(3)
    expect(res.text).toContain(
      'FramePin Project: YouTube-Video-Studio (2 slides, 3 comments)'
    )
    expect(res.text).toContain(
      'Image: C:\\Users\\revis\\art\\YouTube-Video-Studio\\storyboards\\.exports\\01_intro_pins.png'
    )
    expect(res.text).toContain('Note: Beat 1 — mascot slides in from left, 1.5s')
    expect(res.text).toContain('#1 [PIN] x=420, y=310 (21.9%, 28.7%)')
    expect(res.text).toContain('=== Slide 3: 03_zoom (1920x1080) ===')
    expect(res.text).not.toContain('02_blank')
  })

  it('formats single comment and coords-only clipboard snippets', () => {
    const s1 = makeSlide({ comments: [pin1] })
    const imgPath = 'C:\\proj\\.exports\\01_intro.png'

    expect(formatCoordsOnlyClipboard(pin1, s1, imgPath)).toBe(
      'Slide: 01_intro (1920x1080)\nImage: C:\\proj\\.exports\\01_intro.png\n[PIN] x=420, y=310 (21.9%, 28.7%)'
    )
    expect(formatSingleCommentClipboard(pin1, s1, imgPath)).toContain(
      '#1 [PIN] x=420, y=310 (21.9%, 28.7%)\nMascot enters here, snappy ease-out'
    )
  })

  it('computes centered Go viewport for both pins and bounding boxes', () => {
    const vpPin = computeFocusViewportForComment(pin1, 1000, 800, 0.5, 1920, 1080)
    expect(vpPin.zoom).toBe(0.75)
    expect((pin1.x + vpPin.scrollX) * vpPin.zoom).toBeCloseTo(500, 1)
    expect((pin1.y + vpPin.scrollY) * vpPin.zoom).toBeCloseTo(400, 1)

    const vpBox = computeFocusViewportForComment(box2, 1000, 800, 0.5, 1920, 1080)
    const centerX = (980 + 1540) / 2
    const centerY = (200 + 640) / 2
    expect((centerX + vpBox.scrollX) * vpBox.zoom).toBeCloseTo(500, 1)
    expect((centerY + vpBox.scrollY) * vpBox.zoom).toBeCloseTo(400, 1)
  })
})
