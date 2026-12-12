import type { ProjectSession, SlideEntry } from '../types'

export function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  let result = base.replace(/[\\/]+$/, '')
  for (const part of parts) {
    const cleaned = part.replace(/^[\\/]+|[\\/]+$/g, '')
    if (cleaned) {
      result += `${sep}${cleaned}`
    }
  }
  return result
}

export function baseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath
}

export function pathsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return a.replace(/[\\/]+/g, '/').toLowerCase() === b.replace(/[\\/]+/g, '/').toLowerCase()
}

export function slugifySlideTitle(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned || 'slide'
}

export function exportStemForSlide(slide: Pick<SlideEntry, 'file' | 'title'>): string {
  if (slide.file) {
    return slide.file.replace(/\.excalidraw$/i, '')
  }
  return slugifySlideTitle(slide.title)
}

export function uniqueSlideStem(desiredStem: string, existingStems: string[]): string {
  const used = new Set(existingStems.map((s) => s.toLowerCase()))
  if (!used.has(desiredStem.toLowerCase())) {
    return desiredStem
  }
  let counter = 1
  while (used.has(`${desiredStem}_${counter}`.toLowerCase())) {
    counter += 1
  }
  return `${desiredStem}_${counter}`
}

export function nextSlidePrefix(order: number): string {
  return String(order + 1).padStart(2, '0')
}

export function createBlankSlideEntry(
  order: number,
  width: number,
  height: number,
  title?: string,
  existingFiles: string[] = []
): SlideEntry {
  const prefix = nextSlidePrefix(order)
  const desiredTitle = title?.trim() || `${prefix}_slide`
  const stem = uniqueSlideStem(
    slugifySlideTitle(desiredTitle),
    existingFiles.map((f) => f.replace(/\.excalidraw$/i, ''))
  )

  return {
    id: crypto.randomUUID(),
    order,
    title: desiredTitle,
    file: `${stem}.excalidraw`,
    width,
    height,
    note: '',
    backgroundDim: 0,
    comments: [],
    includedInExport: true,
    hasUserStrokes: false,
  }
}

export function createImageSlideEntry(
  order: number,
  imageFilename: string,
  width: number,
  height: number,
  existingFiles: string[] = []
): SlideEntry {
  const stemWithoutExt = imageFilename.replace(/\.[^.]+$/, '')
  const stem = uniqueSlideStem(
    slugifySlideTitle(stemWithoutExt),
    existingFiles.map((f) => f.replace(/\.excalidraw$/i, ''))
  )

  return {
    id: crypto.randomUUID(),
    order,
    title: stemWithoutExt || `${nextSlidePrefix(order)}_frame`,
    file: `${stem}.excalidraw`,
    baseImage: imageFilename,
    width,
    height,
    note: '',
    backgroundDim: 0,
    comments: [],
    includedInExport: true,
    hasUserStrokes: false,
  }
}

export function reorderSlideList(
  slides: SlideEntry[],
  fromIndex: number,
  toIndex: number
): SlideEntry[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= slides.length ||
    toIndex >= slides.length ||
    fromIndex === toIndex
  ) {
    return slides
  }

  const copy = [...slides]
  const [moved] = copy.splice(fromIndex, 1)
  copy.splice(toIndex, 0, moved)

  return copy.map((slide, idx) => ({
    ...slide,
    order: idx,
  }))
}

export function normalizeSession(raw: Partial<ProjectSession> | null | undefined, projectName: string): ProjectSession {
  const slides = Array.isArray(raw?.slides)
    ? [...raw.slides]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((s, idx) => ({
          id: s.id || crypto.randomUUID(),
          order: idx,
          title: s.title || `${nextSlidePrefix(idx)}_slide`,
          file: s.file || `${slugifySlideTitle(s.title || `slide_${idx + 1}`)}.excalidraw`,
          baseImage: s.baseImage,
          baseImageRotation:
            s.baseImageRotation === 90 || s.baseImageRotation === 180 || s.baseImageRotation === 270
              ? s.baseImageRotation
              : (0 as const),
          width: Number(s.width) > 0 ? Number(s.width) : 1920,
          height: Number(s.height) > 0 ? Number(s.height) : 1080,
          note: typeof s.note === 'string' ? s.note : '',
          backgroundDim: typeof s.backgroundDim === 'number' ? Math.max(0, Math.min(80, s.backgroundDim)) : 0,
          comments: Array.isArray(s.comments) ? s.comments : [],
          includedInExport: s.includedInExport !== false,
          hasUserStrokes: Boolean(s.hasUserStrokes),
        }))
    : []

  return {
    version: 1,
    projectName: raw?.projectName || projectName,
    slides,
    ignoredFiles: Array.isArray(raw?.ignoredFiles) ? raw.ignoredFiles : [],
  }
}

export function reconcileProjectAssets(
  session: ProjectSession,
  assets: { images: string[]; excalidrawFiles: string[] }
): {
  newImages: string[]
  newExcalidrawFiles: string[]
} {
  const ignored = new Set((session.ignoredFiles || []).map((f) => f.toLowerCase()))
  const knownImages = new Set(
    session.slides
      .map((s) => s.baseImage?.toLowerCase())
      .filter((v): v is string => Boolean(v))
  )
  const knownExcalidraw = new Set(session.slides.map((s) => s.file.toLowerCase()))

  const newImages = assets.images.filter(
    (img) => !knownImages.has(img.toLowerCase()) && !ignored.has(img.toLowerCase())
  )

  const newExcalidrawFiles = assets.excalidrawFiles.filter(
    (file) => !knownExcalidraw.has(file.toLowerCase()) && !ignored.has(file.toLowerCase())
  )

  return { newImages, newExcalidrawFiles }
}

export function mergeRefreshedSlides(
  currentSlides: SlideEntry[],
  newlyImportedSlides: SlideEntry[]
): SlideEntry[] {
  if (newlyImportedSlides.length === 0) return currentSlides

  const knownImages = new Set(
    currentSlides
      .map((s) => s.baseImage?.toLowerCase())
      .filter((v): v is string => Boolean(v))
  )
  const knownFiles = new Set(currentSlides.map((s) => s.file.toLowerCase()))
  const additions: SlideEntry[] = []

  for (const incoming of newlyImportedSlides) {
    if (incoming.baseImage && knownImages.has(incoming.baseImage.toLowerCase())) {
      continue
    }
    if (knownFiles.has(incoming.file.toLowerCase())) {
      continue
    }
    if (incoming.baseImage) {
      knownImages.add(incoming.baseImage.toLowerCase())
    }
    knownFiles.add(incoming.file.toLowerCase())
    additions.push({
      ...incoming,
      order: currentSlides.length + additions.length,
    })
  }

  if (additions.length === 0) return currentSlides
  return [...currentSlides, ...additions]
}
