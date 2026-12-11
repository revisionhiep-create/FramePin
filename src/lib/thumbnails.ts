import type { ArtboardTheme, BaseImageAsset, SlideEntry } from '../types'
import { canvasToPngBytes, renderSlideToCanvas } from './exportSlide'

const THUMB_MAX_WIDTH = 320

export async function generateThumbnailPng(
  slide: SlideEntry,
  baseImage: BaseImageAsset | null,
  userElements: readonly any[],
  userFiles: Record<string, any>,
  _artboardTheme: ArtboardTheme
): Promise<Uint8Array> {
  const scale = Math.min(1, THUMB_MAX_WIDTH / Math.max(1, slide.width))
  const canvas = await renderSlideToCanvas(slide, baseImage, userElements, userFiles, scale)
  return canvasToPngBytes(canvas)
}
