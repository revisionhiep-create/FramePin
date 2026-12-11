import { describe, expect, it } from 'vitest'
import {
  createBlankSlideEntry,
  reconcileProjectAssets,
  reorderSlideList,
} from './session'
import type { ProjectSession } from '../types'

describe('session management helpers', () => {
  it('creates unique blank slide filenames and zero-padded titles', () => {
    const s1 = createBlankSlideEntry(0, 1920, 1080)
    expect(s1.title).toBe('01_slide')
    expect(s1.file).toBe('01_slide.excalidraw')
    expect(s1.includedInExport).toBe(true)

    const s2 = createBlankSlideEntry(0, 1920, 1080, '01_slide', [s1.file])
    expect(s2.file).toBe('01_slide_1.excalidraw')
  })

  it('reorders slides and updates 0-based order indices', () => {
    const slides = [
      createBlankSlideEntry(0, 1920, 1080, 'A'),
      createBlankSlideEntry(1, 1920, 1080, 'B'),
      createBlankSlideEntry(2, 1920, 1080, 'C'),
    ]

    const reordered = reorderSlideList(slides, 0, 2)
    expect(reordered.map((s) => s.title)).toEqual(['B', 'C', 'A'])
    expect(reordered.map((s) => s.order)).toEqual([0, 1, 2])
  })

  it('reconciles new assets while respecting ignoredFiles from linked project deletions', () => {
    const existing = createBlankSlideEntry(0, 1920, 1080, 'intro')
    existing.baseImage = '01_intro.png'

    const session: ProjectSession = {
      version: 1,
      projectName: 'LinkedProj',
      slides: [existing],
      ignoredFiles: ['02_deleted_render.png'],
    }

    const reconciled = reconcileProjectAssets(session, {
      images: ['01_intro.png', '02_deleted_render.png', '03_new_render.png'],
      excalidrawFiles: ['intro.excalidraw', '04_sketch.excalidraw'],
    })

    expect(reconciled.newImages).toEqual(['03_new_render.png'])
    expect(reconciled.newExcalidrawFiles).toEqual(['04_sketch.excalidraw'])
  })
})
