import { describe, expect, it } from 'vitest'
import {
  ARTBOARD_FRAME_ID,
  BASE_IMAGE_ELEMENT_ID,
  BASE_IMAGE_FILE_ID,
  BG_DIMMER_ELEMENT_ID,
  artboardToScreen,
  buildRuntimeScene,
  clampToArtboard,
  computeFitViewport,
  createArtboardFrameElement,
  extractUserStrokes,
  screenToArtboard,
} from './artboard'
import type { BaseImageAsset, SlideEntry } from '../types'

const sampleSlide: SlideEntry = {
  id: 's1',
  order: 0,
  title: '01_intro',
  file: '01_intro.excalidraw',
  baseImage: '01_intro.png',
  width: 1920,
  height: 1080,
  note: '',
  backgroundDim: 40,
  comments: [],
}

const sampleBaseImage: BaseImageAsset = {
  dataUrl: 'data:image/png;base64,AAA',
  width: 1920,
  height: 1080,
  mimeType: 'image/png',
  version: 1,
}

describe('artboard coordinate and scene helpers', () => {
  it('maps screen coordinates to artboard scene and back accurately', () => {
    const viewport = { scrollX: 120, scrollY: -40, zoom: 0.5 }
    const rect = { left: 260, top: 40 }

    const scenePt = screenToArtboard(260 + (960 + 120) * 0.5, 40 + (540 - 40) * 0.5, rect, viewport)
    expect(scenePt.x).toBeCloseTo(960, 4)
    expect(scenePt.y).toBeCloseTo(540, 4)

    const screenPt = artboardToScreen(960, 540, viewport)
    expect(screenPt.left).toBeCloseTo(540, 4)
    expect(screenPt.top).toBeCloseTo(250, 4)
  })

  it('clamps coordinates strictly within [0..width, 0..height]', () => {
    expect(clampToArtboard(-50, 1200, 1920, 1080)).toEqual({ x: 0, y: 1080 })
    expect(clampToArtboard(2050.6, 512.4, 1920, 1080)).toEqual({ x: 1920, y: 512 })
  })

  it('computes centered Fit Frame viewport for artboard', () => {
    const vp = computeFitViewport(1056, 636, 1920, 1080, 48)
    expect(vp.zoom).toBeCloseTo(0.5, 2)
    const center = artboardToScreen(960, 540, vp)
    expect(center.left).toBeCloseTo(1056 / 2, 1)
    expect(center.top).toBeCloseTo(636 / 2, 1)
  })

  it('builds runtime scene with frame, base image, dimmer, and user strokes in exact z-order', () => {
    const userStroke = { id: 'stroke-1', type: 'freedraw', x: 10, y: 10, isDeleted: false }
    const scene = buildRuntimeScene(sampleSlide, [userStroke], {}, sampleBaseImage, 'light')

    expect(scene.elements.map((e) => e.id)).toEqual([
      ARTBOARD_FRAME_ID,
      BASE_IMAGE_ELEMENT_ID,
      BG_DIMMER_ELEMENT_ID,
      'stroke-1',
    ])
    expect(scene.elements[2].opacity).toBe(40)
    expect(scene.files[BASE_IMAGE_FILE_ID].dataURL).toBe('data:image/png;base64,AAA')
  })

  it('strips system elements, deleted items, and base image file data when extracting strokes', () => {
    const userImageEl = { id: 'user-img', type: 'image', fileId: 'user-file-1', isDeleted: false }
    const deletedEl = { id: 'deleted-stroke', type: 'freedraw', isDeleted: true }
    const runtime = buildRuntimeScene(
      sampleSlide,
      [userImageEl, deletedEl],
      { 'user-file-1': { dataURL: 'data:image/png;base64,USER' }, 'orphan-file': { dataURL: 'x' } },
      sampleBaseImage,
      'light'
    )

    const extracted = extractUserStrokes(runtime.elements, runtime.files)
    expect(extracted.elements.map((e) => e.id)).toEqual(['user-img'])
    expect(Object.keys(extracted.files)).toEqual(['user-file-1'])
    expect(extracted.files[BASE_IMAGE_FILE_ID]).toBeUndefined()
  })

  it('keeps blank artboard paper #ffffff for AI export while toggling visual dark canvas viewBackgroundColor', () => {
    const lightFrame = createArtboardFrameElement(1920, 1080, 'light', false)
    const darkFrame = createArtboardFrameElement(1920, 1080, 'dark', false)
    expect(lightFrame.backgroundColor).toBe('#ffffff')
    expect(darkFrame.backgroundColor).toBe('#ffffff')

    const blackStroke = { id: 's-ink', type: 'freedraw', strokeColor: '#1e1e1e', isDeleted: false }
    const blankSlide: SlideEntry = { ...sampleSlide, baseImage: undefined, backgroundDim: 0 }

    const darkBlankScene = buildRuntimeScene(blankSlide, [blackStroke], {}, null, 'dark')
    expect(darkBlankScene.elements[0].backgroundColor).toBe('#ffffff')
    expect(darkBlankScene.appState.viewBackgroundColor).toBe('#ffffff')
    expect(darkBlankScene.elements[1].strokeColor).toBe('#1e1e1e')

    const darkImageScene = buildRuntimeScene(sampleSlide, [blackStroke], {}, sampleBaseImage, 'dark')
    expect(darkImageScene.appState.viewBackgroundColor).toBe('#111318')
  })
})
