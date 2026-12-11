import type {
  ArtboardPreset,
  ArtboardTheme,
  BaseImageAsset,
  CanvasViewport,
  SlideEntry,
} from '../types'

export const ARTBOARD_FRAME_ID = 'framepin-artboard-frame'
export const BASE_IMAGE_ELEMENT_ID = 'framepin-base-image'
export const BG_DIMMER_ELEMENT_ID = 'framepin-bg-dimmer'
export const BASE_IMAGE_FILE_ID = 'framepin-base-image-file'

export const SYSTEM_ELEMENT_IDS = new Set([
  ARTBOARD_FRAME_ID,
  BASE_IMAGE_ELEMENT_ID,
  BG_DIMMER_ELEMENT_ID,
])

export const ARTBOARD_PRESETS: ArtboardPreset[] = [
  { id: '16:9', label: '16:9 Landscape', width: 1920, height: 1080 },
  { id: '9:16', label: '9:16 Portrait', width: 1080, height: 1920 },
  { id: '1:1', label: '1:1 Square', width: 1080, height: 1080 },
]

function makeBaseElementFields(
  id: string,
  type: 'rectangle' | 'image',
  width: number,
  height: number,
  index: string
) {
  return {
    id,
    type,
    x: 0,
    y: 0,
    width,
    height,
    angle: 0,
    strokeColor: 'transparent',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index,
    roundness: null,
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: true,
  }
}

export function createArtboardFrameElement(
  width: number,
  height: number,
  _theme: ArtboardTheme,
  hasBaseImage: boolean
) {
  return {
    ...makeBaseElementFields(ARTBOARD_FRAME_ID, 'rectangle', width, height, 'a0'),
    backgroundColor: hasBaseImage ? 'transparent' : '#ffffff',
  }
}

export function createBaseImageElement(width: number, height: number, fileId: string) {
  return {
    ...makeBaseElementFields(BASE_IMAGE_ELEMENT_ID, 'image', width, height, 'a1'),
    fileId,
    status: 'saved',
    scale: [1, 1] as [number, number],
    crop: null,
  }
}

export function createBgDimmerElement(width: number, height: number, dimPercent: number) {
  const clampedDim = Math.max(0, Math.min(80, Math.round(dimPercent)))
  return {
    ...makeBaseElementFields(BG_DIMMER_ELEMENT_ID, 'rectangle', width, height, 'a2'),
    backgroundColor: '#000000',
    opacity: clampedDim,
  }
}

export function extractUserStrokes(
  elements: readonly any[],
  files?: Record<string, any>
): { elements: any[]; files: Record<string, any> } {
  const userElements = (elements || []).filter(
    (el) => el && !el.isDeleted && !SYSTEM_ELEMENT_IDS.has(el.id)
  )

  const referencedFileIds = new Set<string>()
  for (const el of userElements) {
    if (el.type === 'image' && typeof el.fileId === 'string') {
      referencedFileIds.add(el.fileId)
    }
  }

  const userFiles: Record<string, any> = {}
  if (files) {
    for (const [fileId, fileData] of Object.entries(files)) {
      if (fileId !== BASE_IMAGE_FILE_ID && referencedFileIds.has(fileId)) {
        userFiles[fileId] = fileData
      }
    }
  }

  return { elements: userElements, files: userFiles }
}

export function buildRuntimeScene(
  slide: SlideEntry,
  userElements: readonly any[],
  userFiles: Record<string, any>,
  baseImage: BaseImageAsset | null,
  artboardTheme: ArtboardTheme
): {
  elements: any[]
  files: Record<string, any>
  appState: Record<string, any>
} {
  const hasBase = Boolean(baseImage)
  const elements: any[] = [
    createArtboardFrameElement(slide.width, slide.height, artboardTheme, hasBase),
  ]

  const files: Record<string, any> = { ...(userFiles || {}) }

  if (baseImage) {
    elements.push(createBaseImageElement(slide.width, slide.height, BASE_IMAGE_FILE_ID))
    files[BASE_IMAGE_FILE_ID] = {
      mimeType: baseImage.mimeType,
      id: BASE_IMAGE_FILE_ID,
      dataURL: baseImage.dataUrl,
      created: 1,
      lastRetrieved: 1,
    }
  }

  if (slide.backgroundDim > 0) {
    elements.push(createBgDimmerElement(slide.width, slide.height, slide.backgroundDim))
  }

  for (const el of userElements || []) {
    if (el && !el.isDeleted && !SYSTEM_ELEMENT_IDS.has(el.id)) {
      elements.push(el)
    }
  }

  const effectiveDarkCanvas = !hasBase && artboardTheme === 'dark'

  return {
    elements,
    files,
    appState: {
      viewBackgroundColor: effectiveDarkCanvas ? '#ffffff' : '#111318',
      gridSize: null,
    },
  }
}

export function screenToArtboard(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number },
  viewport: CanvasViewport
): { x: number; y: number } {
  const zoom = viewport.zoom || 1
  return {
    x: (clientX - rect.left) / zoom - viewport.scrollX,
    y: (clientY - rect.top) / zoom - viewport.scrollY,
  }
}

export function artboardToScreen(
  x: number,
  y: number,
  viewport: CanvasViewport
): { left: number; top: number } {
  const zoom = viewport.zoom || 1
  return {
    left: (x + viewport.scrollX) * zoom,
    top: (y + viewport.scrollY) * zoom,
  }
}

export function clampToArtboard(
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

export function computeFitViewport(
  containerW: number,
  containerH: number,
  artboardW: number,
  artboardH: number,
  padding = 48
): CanvasViewport {
  const safeW = Math.max(100, containerW - padding * 2)
  const safeH = Math.max(100, containerH - padding * 2)
  const rawZoom = Math.min(safeW / Math.max(1, artboardW), safeH / Math.max(1, artboardH), 1.5)
  const zoom = Math.max(0.05, Math.min(4, Number(rawZoom.toFixed(4))))

  const scrollX = (containerW / zoom - artboardW) / 2
  const scrollY = (containerH / zoom - artboardH) / 2

  return { scrollX, scrollY, zoom }
}

export function serializeStrokesSnapshot(
  elements: readonly any[],
  files: Record<string, any>
): string {
  return JSON.stringify({
    elements: elements.map((el) => ({
      id: el.id,
      version: el.version,
      versionNonce: el.versionNonce,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      isDeleted: el.isDeleted,
    })),
    fileKeys: Object.keys(files || {}).sort(),
  })
}
