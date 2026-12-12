import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import { readImage, writeText } from '@tauri-apps/plugin-clipboard-manager'
import type {
  ArtboardTheme,
  BaseImageAsset,
  CanvasViewport,
  DockSide,
  FramePinConfig,
  PanelLayoutConfig,
  PinComment,
  PortablePaths,
  ProjectAssetsPayload,
  ProjectRef,
  ProjectSession,
  SlideEntry,
  SlideRotation,
} from '../types'
import { extractUserStrokes } from '../lib/artboard'
import {
  formatProjectClipboard,
  formatSingleCommentClipboard,
  getSlideExportImagePath,
  normalizeBoxCoords,
  normalizePinCoords,
  renumberComments,
  shouldIncludeSlideInExport,
} from '../lib/comments'
import { renderSlideExportPngs } from '../lib/exportSlide'
import {
  baseName,
  createBlankSlideEntry,
  createImageSlideEntry,
  exportStemForSlide,
  joinPath,
  mergeRefreshedSlides,
  nextSlidePrefix,
  normalizeSession,
  pathsEqual,
  reconcileProjectAssets,
  reorderSlideList,
  slugifySlideTitle,
  uniqueSlideStem,
} from '../lib/session'
import {
  bytesToDataUrl,
  getImageDimensionsFromBytes,
  isSupportedImageFilename,
  mimeTypeFromFilename,
  rgbaToPngBytes,
  rotateImageDataUrl,
} from '../lib/imageUtils'
import { generateThumbnailPng } from '../lib/thumbnails'
import { type HotkeyActionId } from '../lib/hotkeys'
import {
  nextSlideRotation,
  rotateComments90,
  rotateElements90,
  type RotateDirection,
} from '../lib/slideTransform'

const DEFAULT_CONFIG: FramePinConfig = {
  version: 1,
  window: null,
  layout: {
    slidesDock: 'left',
    commentsDock: 'right',
    slidesCollapsed: false,
    commentsCollapsed: false,
    leftWidth: 260,
    rightWidth: 320,
    stackSplitRatio: 0.5,
  },
  canvas: {
    artboardTheme: 'light',
    defaultWidth: 1920,
    defaultHeight: 1080,
    onionSkinEnabled: false,
    touchPanOnly: false,
  },
  activeProjectPath: null,
  recentProjects: [],
  linkedProjects: [],
  burnPinsOnExport: true,
  alwaysOnTop: false,
  showXyCoords: false,
  theme: 'dark',
  sidebarVisible: true,
  showDecorations: true,
  hotkeys: {},
}

let slideSaveTimer: ReturnType<typeof setTimeout> | null = null
let configSaveTimer: ReturnType<typeof setTimeout> | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null
let highlightTimer: ReturnType<typeof setTimeout> | null = null
let toastCounter = 0
let focusCounter = 0
let isRotatingSlide = false

function scheduleConfigSave(config: FramePinConfig) {
  if (configSaveTimer) clearTimeout(configSaveTimer)
  configSaveTimer = setTimeout(() => {
    invoke('save_app_config', { config }).catch((err) => {
      console.error('[FramePin] Failed to save config.json:', err)
    })
  }, 250)
}

async function readExcalidrawStrokes(
  filePath: string,
  projectDir: string
): Promise<{ elements: any[]; files: Record<string, any>; exists: boolean }> {
  const exists = await invoke<boolean>('file_exists', {
    filePath,
    allowedBase: projectDir,
  }).catch(() => false)

  if (!exists) {
    return { elements: [], files: {}, exists: false }
  }

  const content = await invoke<string>('read_file', { filePath })
  const parsed = JSON.parse(content)
  const extracted = extractUserStrokes(parsed.elements || [], parsed.files || {})
  return { ...extracted, exists: true }
}

async function writeExcalidrawStrokes(
  filePath: string,
  elements: readonly any[],
  files: Record<string, any>,
  artboardTheme: ArtboardTheme
): Promise<void> {
  const clean = extractUserStrokes(elements, files)
  const payload = JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'FramePin',
      elements: clean.elements,
      appState: {
        gridSize: null,
        viewBackgroundColor: artboardTheme === 'dark' ? '#1e1e22' : '#ffffff',
      },
      files: clean.files,
    },
    null,
    2
  )
  await invoke<string>('save_file', { filePath, content: payload })
}

async function writeSessionJson(projectDir: string, session: ProjectSession): Promise<void> {
  const sessionPath = joinPath(projectDir, 'session.json')
  await invoke<string>('write_json_file', {
    filePath: sessionPath,
    content: JSON.stringify(session, null, 2),
    allowedBase: projectDir,
  })
}

async function loadBaseImageAsset(
  projectDir: string,
  filename: string,
  version = 1,
  rotation: SlideRotation = 0
): Promise<BaseImageAsset> {
  const fullPath = joinPath(projectDir, filename)
  const rawBytes = await invoke<number[]>('read_binary_file', {
    filePath: fullPath,
    allowedBase: projectDir,
  })
  const bytes = new Uint8Array(rawBytes)
  const mimeType = mimeTypeFromFilename(filename)
  const [{ width, height }, dataUrl] = await Promise.all([
    getImageDimensionsFromBytes(bytes, mimeType),
    bytesToDataUrl(bytes, mimeType),
  ])
  if (rotation !== 0) {
    const rotated = await rotateImageDataUrl(dataUrl, rotation)
    return {
      dataUrl: rotated.dataUrl,
      width: rotated.width,
      height: rotated.height,
      mimeType: 'image/png',
      version,
    }
  }
  return { dataUrl, width, height, mimeType, version }
}

async function loadOrBuildThumbnailUrl(
  projectDir: string,
  slide: SlideEntry,
  baseImage: BaseImageAsset | null,
  userElements: readonly any[],
  userFiles: Record<string, any>,
  artboardTheme: ArtboardTheme,
  forceRegenerate = false
): Promise<string> {
  const stem = exportStemForSlide(slide)
  const thumbPath = joinPath(projectDir, '.exports', 'thumbs', `${stem}.thumb.png`)

  if (!forceRegenerate) {
    const exists = await invoke<boolean>('file_exists', {
      filePath: thumbPath,
      allowedBase: projectDir,
    }).catch(() => false)

    if (exists) {
      const rawBytes = await invoke<number[]>('read_binary_file', {
        filePath: thumbPath,
        allowedBase: projectDir,
      })
      return bytesToDataUrl(new Uint8Array(rawBytes), 'image/png')
    }
  }

  const pngBytes = await generateThumbnailPng(
    slide,
    baseImage,
    userElements,
    userFiles,
    artboardTheme
  )
  await invoke<string>('write_binary_file', {
    filePath: thumbPath,
    data: Array.from(pngBytes),
    allowedBase: projectDir,
  })
  return bytesToDataUrl(pngBytes, 'image/png')
}

export interface FramePinToast {
  id: number
  message: string
  kind: 'info' | 'error'
}

interface FramePinStore {
  initialized: boolean
  loadingProject: boolean
  portablePaths: PortablePaths | null
  config: FramePinConfig
  projects: ProjectRef[]
  activeProject: ProjectRef | null
  session: ProjectSession | null
  activeSlideId: string | null
  slideDirty: boolean
  sceneLoadNonce: number
  activeUserElements: readonly any[]
  activeUserFiles: Record<string, any>
  baseImages: Record<string, BaseImageAsset>
  thumbnails: Record<string, string>
  dimensionNotices: Record<string, string>
  viewport: CanvasViewport
  fitRequestCount: number
  pinModeEnabled: boolean
  isDraggingExternalFiles: boolean
  toast: FramePinToast | null

  commentScope: 'slide' | 'all'
  highlightedCommentId: string | null
  focusRequest: { slideId: string; commentId: string; nonce: number } | null
  clearedCommentsSnapshot: { bySlideId: Record<string, PinComment[]>; count: number } | null
  cursorArtboardCoords: { x: number; y: number } | null
  exporting: boolean

  showToast: (message: string, kind?: 'info' | 'error') => void
  clearToast: () => void
  setIsDraggingExternalFiles: (dragging: boolean) => void
  setViewport: (viewport: CanvasViewport) => void
  requestFitFrame: () => void
  setCursorArtboardCoords: (coords: { x: number; y: number } | null) => void
  setCommentScope: (scope: 'slide' | 'all') => void
  toggleShowXyCoords: () => void
  toggleBurnPinsOnExport: () => void

  addComment: (
    slideId: string,
    draft: { type: 'pin' | 'box'; x: number; y: number; x2?: number; y2?: number; text: string }
  ) => Promise<PinComment | null>
  updateCommentText: (slideId: string, commentId: string, text: string) => Promise<void>
  updateCommentGeometry: (
    slideId: string,
    commentId: string,
    geom: { x: number; y: number; x2?: number; y2?: number }
  ) => Promise<void>
  deleteComment: (slideId: string, commentId: string) => Promise<void>
  clearComments: (scope: 'slide' | 'all') => Promise<void>
  undoClearComments: () => Promise<void>
  dismissUndoClear: () => void
  focusComment: (slideId: string, commentId: string) => Promise<void>
  exportSlideForClipboard: (slideId: string) => Promise<void>
  copyCommentsToClipboard: (scope: 'slide' | 'all', clearAfter: boolean) => Promise<void>
  copySingleCommentToClipboard: (slideId: string, commentId: string) => Promise<void>

  initApp: () => Promise<void>
  refreshProjectsList: () => Promise<ProjectRef[]>
  openProject: (projectPath: string) => Promise<void>
  createProject: (name: string) => Promise<void>
  linkProjectFolder: () => Promise<void>
  openProjectInExplorer: () => Promise<void>
  refreshProjectFolder: () => Promise<void>
  handleFileSystemEvent: (changedPath: string) => Promise<void>

  selectSlide: (slideId: string) => Promise<void>
  selectAdjacentSlide: (delta: -1 | 1) => Promise<void>
  updateActiveSlideStrokes: (elements: readonly any[], files: Record<string, any>) => void
  flushActiveSlide: () => Promise<void>

  addBlankSlide: (width: number, height: number, title?: string) => Promise<void>
  addImageSlideFromBytes: (
    bytes: Uint8Array,
    mimeType: string,
    preferredName?: string
  ) => Promise<void>
  importImagePaths: (paths: string[]) => Promise<void>
  pasteSlideFromClipboard: () => Promise<void>

  reorderSlides: (fromIndex: number, toIndex: number) => Promise<void>
  duplicateSlide: (slideId: string) => Promise<void>
  renameSlide: (slideId: string, newTitle: string) => Promise<void>
  deleteSlide: (slideId: string, deleteBaseImage: boolean) => Promise<void>
  toggleSlideExportIncluded: (slideId: string) => Promise<void>
  updateSlideNote: (slideId: string, note: string) => Promise<void>
  setSlideBackgroundDim: (slideId: string, dim: number) => Promise<void>

  setPanelDock: (panel: 'slides' | 'comments', side: DockSide) => void
  togglePanelCollapsed: (panel: 'slides' | 'comments') => void
  setDockWidth: (side: DockSide, width: number) => void
  setStackSplitRatio: (ratio: number) => void
  toggleAlwaysOnTop: () => Promise<void>
  setArtboardTheme: (theme: ArtboardTheme) => void
  toggleOnionSkin: () => void
  toggleTouchPanOnly: () => void
  togglePinMode: () => void

  hotkeysModalOpen: boolean
  setHotkeysModalOpen: (open: boolean) => void
  setHotkeyBinding: (actionId: HotkeyActionId, combo: string) => void
  resetHotkeyBinding: (actionId: HotkeyActionId) => void
  resetAllHotkeys: () => void
  rotateActiveSlide: (dir: RotateDirection) => Promise<void>
}

export const useFramePinStore = create<FramePinStore>((set, get) => ({
  initialized: false,
  loadingProject: false,
  portablePaths: null,
  config: DEFAULT_CONFIG,
  projects: [],
  activeProject: null,
  session: null,
  activeSlideId: null,
  slideDirty: false,
  sceneLoadNonce: 0,
  activeUserElements: [],
  activeUserFiles: {},
  baseImages: {},
  thumbnails: {},
  dimensionNotices: {},
  viewport: { scrollX: 0, scrollY: 0, zoom: 1 },
  fitRequestCount: 0,
  pinModeEnabled: false,
  isDraggingExternalFiles: false,
  toast: null,
  commentScope: 'slide',
  highlightedCommentId: null,
  focusRequest: null,
  clearedCommentsSnapshot: null,
  cursorArtboardCoords: null,
  exporting: false,
  hotkeysModalOpen: false,

  showToast: (message, kind = 'info') => {
    toastCounter += 1
    const id = toastCounter
    set({ toast: { id, message, kind } })
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null })
      }
    }, 3600)
  },

  clearToast: () => set({ toast: null }),
  setIsDraggingExternalFiles: (dragging) => set({ isDraggingExternalFiles: dragging }),
  setViewport: (viewport) => set({ viewport }),
  requestFitFrame: () => set((s) => ({ fitRequestCount: s.fitRequestCount + 1 })),
  setCursorArtboardCoords: (coords) => set({ cursorArtboardCoords: coords }),
  setCommentScope: (scope) => set({ commentScope: scope }),

  toggleShowXyCoords: () => {
    const cfg = get().config
    const nextConfig = { ...cfg, showXyCoords: !cfg.showXyCoords }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  toggleBurnPinsOnExport: () => {
    const cfg = get().config
    const nextConfig = { ...cfg, burnPinsOnExport: !cfg.burnPinsOnExport }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  addComment: async (slideId, draft) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return null
    const slide = session.slides.find((s) => s.id === slideId)
    if (!slide) return null

    const clamped =
      draft.type === 'box'
        ? normalizeBoxCoords(
            draft.x,
            draft.y,
            draft.x2 ?? draft.x,
            draft.y2 ?? draft.y,
            slide.width,
            slide.height
          )
        : normalizePinCoords(draft.x, draft.y, slide.width, slide.height)

    const newComment: PinComment = {
      id: crypto.randomUUID(),
      number: slide.comments.length + 1,
      type: draft.type,
      ...clamped,
      text: draft.text.trim(),
      createdAt: new Date().toISOString(),
    }

    const nextSlides = session.slides.map((s) =>
      s.id === slideId ? { ...s, comments: [...s.comments, newComment] } : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
    return newComment
  },

  updateCommentText: async (slideId, commentId, text) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const nextSlides = session.slides.map((s) =>
      s.id === slideId
        ? {
            ...s,
            comments: s.comments.map((c) =>
              c.id === commentId ? { ...c, text: text.trim() } : c
            ),
          }
        : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  updateCommentGeometry: async (slideId, commentId, geom) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const slide = session.slides.find((s) => s.id === slideId)
    if (!slide) return

    const nextSlides = session.slides.map((s) => {
      if (s.id !== slideId) return s
      return {
        ...s,
        comments: s.comments.map((c) => {
          if (c.id !== commentId) return c
          if (c.type === 'box') {
            const box = normalizeBoxCoords(
              geom.x,
              geom.y,
              geom.x2 ?? geom.x,
              geom.y2 ?? geom.y,
              s.width,
              s.height
            )
            return { ...c, ...box }
          }
          const pt = normalizePinCoords(geom.x, geom.y, s.width, s.height)
          return { ...c, ...pt }
        }),
      }
    })

    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  deleteComment: async (slideId, commentId) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const nextSlides = session.slides.map((s) =>
      s.id === slideId
        ? {
            ...s,
            comments: renumberComments(s.comments.filter((c) => c.id !== commentId)),
          }
        : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  clearComments: async (scope) => {
    const { activeProject, session, activeSlideId } = get()
    if (!activeProject || !session) return

    const bySlideId: Record<string, PinComment[]> = {}
    let totalCleared = 0
    for (const slide of session.slides) {
      if (scope === 'slide' && slide.id !== activeSlideId) continue
      if (slide.comments.length > 0) {
        bySlideId[slide.id] = slide.comments
        totalCleared += slide.comments.length
      }
    }

    if (totalCleared === 0) {
      get().showToast('No comments to clear')
      return
    }

    const nextSlides = session.slides.map((s) =>
      bySlideId[s.id] ? { ...s, comments: [] } : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({
      session: nextSession,
      clearedCommentsSnapshot: { bySlideId, count: totalCleared },
    })
    await writeSessionJson(activeProject.path, nextSession)
  },

  undoClearComments: async () => {
    const { activeProject, session, clearedCommentsSnapshot } = get()
    if (!activeProject || !session || !clearedCommentsSnapshot) return

    const nextSlides = session.slides.map((s) => {
      const restored = clearedCommentsSnapshot.bySlideId[s.id]
      if (!restored) return s
      return {
        ...s,
        comments: renumberComments([...restored, ...s.comments]),
      }
    })
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({
      session: nextSession,
      clearedCommentsSnapshot: null,
    })
    await writeSessionJson(activeProject.path, nextSession)
    get().showToast(
      `Restored ${clearedCommentsSnapshot.count} comment${clearedCommentsSnapshot.count === 1 ? '' : 's'}`
    )
  },

  dismissUndoClear: () => set({ clearedCommentsSnapshot: null }),

  focusComment: async (slideId, commentId) => {
    const { activeSlideId } = get()
    if (activeSlideId !== slideId) {
      await get().selectSlide(slideId)
    }
    focusCounter += 1
    set({
      focusRequest: { slideId, commentId, nonce: focusCounter },
      highlightedCommentId: commentId,
    })
    if (highlightTimer) clearTimeout(highlightTimer)
    highlightTimer = setTimeout(() => {
      if (get().highlightedCommentId === commentId) {
        set({ highlightedCommentId: null })
      }
    }, 1850)
  },

  exportSlideForClipboard: async (slideId) => {
    const { activeProject, session, config, activeSlideId, activeUserElements, activeUserFiles, baseImages } = get()
    if (!activeProject || !session) return
    if (get().slideDirty) {
      await get().flushActiveSlide()
    }
    const slide = get().session?.slides.find((s) => s.id === slideId)
    if (!slide) return

    const baseAsset = slide.baseImage
      ? baseImages[slide.id] ||
        (await loadBaseImageAsset(
          activeProject.path,
          slide.baseImage,
          1,
          slide.baseImageRotation ?? 0
        ))
      : null
    const strokes =
      slide.id === activeSlideId
        ? { elements: activeUserElements, files: activeUserFiles }
        : await readExcalidrawStrokes(joinPath(activeProject.path, slide.file), activeProject.path)

    const { cleanPng, pinsPng } = await renderSlideExportPngs(
      slide,
      baseAsset,
      strokes.elements,
      strokes.files,
      config.burnPinsOnExport
    )
    const stem = exportStemForSlide(slide)
    await invoke<string>('write_binary_file', {
      filePath: joinPath(activeProject.path, '.exports', `${stem}.png`),
      data: Array.from(cleanPng),
      allowedBase: activeProject.path,
    })
    if (pinsPng) {
      await invoke<string>('write_binary_file', {
        filePath: joinPath(activeProject.path, '.exports', `${stem}_pins.png`),
        data: Array.from(pinsPng),
        allowedBase: activeProject.path,
      })
    }
  },

  copyCommentsToClipboard: async (scope, clearAfter) => {
    const { activeProject, activeSlideId, config } = get()
    if (!activeProject) return

    set({ exporting: true })
    try {
      if (get().slideDirty) {
        await get().flushActiveSlide()
      }
      const freshSession = get().session
      if (!freshSession) return

      const selectedSlides =
        scope === 'slide'
          ? freshSession.slides.filter((s) => s.id === activeSlideId)
          : freshSession.slides.filter(shouldIncludeSlideInExport)

      if (selectedSlides.length === 0) {
        get().showToast('No slides with comments, notes, or strokes to copy', 'error')
        return
      }

      for (const slide of selectedSlides) {
        const baseAsset = slide.baseImage
          ? get().baseImages[slide.id] ||
            (await loadBaseImageAsset(
              activeProject.path,
              slide.baseImage,
              1,
              slide.baseImageRotation ?? 0
            ))
          : null
        const strokes =
          slide.id === activeSlideId
            ? { elements: get().activeUserElements, files: get().activeUserFiles }
            : await readExcalidrawStrokes(
                joinPath(activeProject.path, slide.file),
                activeProject.path
              )
        const { cleanPng, pinsPng } = await renderSlideExportPngs(
          slide,
          baseAsset,
          strokes.elements,
          strokes.files,
          config.burnPinsOnExport
        )
        const stem = exportStemForSlide(slide)
        await invoke<string>('write_binary_file', {
          filePath: joinPath(activeProject.path, '.exports', `${stem}.png`),
          data: Array.from(cleanPng),
          allowedBase: activeProject.path,
        })
        if (pinsPng) {
          await invoke<string>('write_binary_file', {
            filePath: joinPath(activeProject.path, '.exports', `${stem}_pins.png`),
            data: Array.from(pinsPng),
            allowedBase: activeProject.path,
          })
        }
      }

      const formatted = formatProjectClipboard(
        freshSession.projectName,
        activeProject.path,
        freshSession.slides,
        scope,
        activeSlideId,
        config.burnPinsOnExport
      )

      await writeText(formatted.text)
      if (clearAfter) {
        await get().clearComments(scope)
        get().showToast(
          `Exported & copied ${formatted.slideCount} slide(s), ${formatted.commentCount} comment(s) & cleared`
        )
      } else {
        get().showToast(
          `Exported & copied ${formatted.slideCount} slide(s), ${formatted.commentCount} comment(s)`
        )
      }
    } catch (err) {
      console.error('[FramePin] Export & copy failed:', err)
      get().showToast(`Export failed: ${err}`, 'error')
    } finally {
      set({ exporting: false })
    }
  },

  copySingleCommentToClipboard: async (slideId, commentId) => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return

    set({ exporting: true })
    try {
      await get().exportSlideForClipboard(slideId)
      const slide = get().session?.slides.find((s) => s.id === slideId)
      const comment = slide?.comments.find((c) => c.id === commentId)
      if (!slide || !comment) return

      const imagePath = getSlideExportImagePath(activeProject.path, slide, config.burnPinsOnExport)
      const text = formatSingleCommentClipboard(comment, slide, imagePath)
      await writeText(text)
      get().showToast(`Exported & copied #${comment.number} (${slide.title})`)
    } catch (err) {
      console.error('[FramePin] Single comment export failed:', err)
      get().showToast(`Export failed: ${err}`, 'error')
    } finally {
      set({ exporting: false })
    }
  },

  initApp: async () => {
    document.documentElement.classList.add('dark')
    try {
      const [portablePaths, config, projects] = await Promise.all([
        invoke<PortablePaths>('get_portable_paths'),
        invoke<FramePinConfig>('get_app_config'),
        invoke<ProjectRef[]>('list_projects'),
      ])

      const mergedConfig: FramePinConfig = {
        ...DEFAULT_CONFIG,
        ...config,
        layout: { ...DEFAULT_CONFIG.layout, ...(config.layout || {}) },
        canvas: { ...DEFAULT_CONFIG.canvas, ...(config.canvas || {}) },
        hotkeys: { ...(config.hotkeys || {}) },
      }

      set({ portablePaths, config: mergedConfig, projects, initialized: true })

      const targetPath =
        mergedConfig.activeProjectPath &&
        projects.some((p) => pathsEqual(p.path, mergedConfig.activeProjectPath))
          ? mergedConfig.activeProjectPath
          : projects[0]?.path || portablePaths.defaultProjectDir

      if (targetPath) {
        await get().openProject(targetPath)
      }
    } catch (err) {
      console.error('[FramePin] initApp failed:', err)
      set({ initialized: true })
      get().showToast(`Initialization error: ${err}`, 'error')
    }
  },

  refreshProjectsList: async () => {
    const projects = await invoke<ProjectRef[]>('list_projects')
    set({ projects })
    return projects
  },

  openProject: async (projectPath) => {
    const state = get()
    if (state.slideDirty) {
      await state.flushActiveSlide()
    }
    if (slideSaveTimer) {
      clearTimeout(slideSaveTimer)
      slideSaveTimer = null
    }

    set({ loadingProject: true })
    try {
      const projRef = await invoke<ProjectRef>('link_project_folder', { path: projectPath })
      const [projects, freshConfig] = await Promise.all([
        invoke<ProjectRef[]>('list_projects'),
        invoke<FramePinConfig>('get_app_config'),
      ])

      const sessionPath = joinPath(projRef.path, 'session.json')
      const hasSession = await invoke<boolean>('file_exists', {
        filePath: sessionPath,
        allowedBase: projRef.path,
      }).catch(() => false)

      let rawSession: Partial<ProjectSession> | null = null
      if (hasSession) {
        const jsonStr = await invoke<string>('read_json_file', {
          filePath: sessionPath,
          allowedBase: projRef.path,
        }).catch(() => '')
        if (jsonStr) {
          try {
            rawSession = JSON.parse(jsonStr)
          } catch {
            rawSession = null
          }
        }
      }

      let session = normalizeSession(rawSession, projRef.name)
      const assets = await invoke<ProjectAssetsPayload>('list_project_assets', {
        projectDir: projRef.path,
      })

      const { newImages, newExcalidrawFiles } = reconcileProjectAssets(session, assets)
      let sessionChanged = !hasSession

      for (const imgName of newImages) {
        try {
          const asset = await loadBaseImageAsset(projRef.path, imgName)
          const entry = createImageSlideEntry(
            session.slides.length,
            imgName,
            asset.width,
            asset.height,
            session.slides.map((s) => s.file)
          )
          session.slides.push(entry)
          sessionChanged = true
        } catch (err) {
          console.warn(`[FramePin] Skipping unreadable image ${imgName}:`, err)
        }
      }

      for (const exName of newExcalidrawFiles) {
        const title = exName.replace(/\.excalidraw$/i, '')
        session.slides.push({
          id: crypto.randomUUID(),
          order: session.slides.length,
          title,
          file: exName,
          width: freshConfig.canvas?.defaultWidth || 1920,
          height: freshConfig.canvas?.defaultHeight || 1080,
          note: '',
          backgroundDim: 0,
          comments: [],
          includedInExport: true,
          hasUserStrokes: true,
        })
        sessionChanged = true
      }

      if (sessionChanged) {
        await writeSessionJson(projRef.path, session)
      }

      await invoke('watch_directory', { directory: projRef.path })

      const firstSlide = session.slides[0] || null
      set({
        config: {
          ...DEFAULT_CONFIG,
          ...freshConfig,
          layout: { ...DEFAULT_CONFIG.layout, ...(freshConfig.layout || {}) },
          canvas: { ...DEFAULT_CONFIG.canvas, ...(freshConfig.canvas || {}) },
          hotkeys: { ...(freshConfig.hotkeys || {}) },
        },
        projects,
        activeProject: projRef,
        session,
        activeSlideId: null,
        slideDirty: false,
        activeUserElements: [],
        activeUserFiles: {},
        baseImages: {},
        thumbnails: {},
        dimensionNotices: {},
        clearedCommentsSnapshot: null,
        highlightedCommentId: null,
        focusRequest: null,
        cursorArtboardCoords: null,
        loadingProject: false,
      })

      if (firstSlide) {
        await get().selectSlide(firstSlide.id)
      }

      // Warm up remaining thumbnails in background
      void (async () => {
        const theme = get().config.canvas.artboardTheme
        for (const slide of session.slides) {
          if (get().activeProject?.path !== projRef.path) return
          if (get().thumbnails[slide.id]) continue
          try {
            const baseImg = slide.baseImage
              ? get().baseImages[slide.id] ||
                (await loadBaseImageAsset(
                  projRef.path,
                  slide.baseImage,
                  1,
                  slide.baseImageRotation ?? 0
                ))
              : null
            if (baseImg && !get().baseImages[slide.id]) {
              set((s) => ({ baseImages: { ...s.baseImages, [slide.id]: baseImg } }))
            }
            const strokes = await readExcalidrawStrokes(
              joinPath(projRef.path, slide.file),
              projRef.path
            )
            const thumbUrl = await loadOrBuildThumbnailUrl(
              projRef.path,
              slide,
              baseImg,
              strokes.elements,
              strokes.files,
              theme
            )
            set((s) => ({ thumbnails: { ...s.thumbnails, [slide.id]: thumbUrl } }))
          } catch (err) {
            console.warn('[FramePin] Thumbnail preload failed for', slide.title, err)
          }
        }
      })()
    } catch (err) {
      set({ loadingProject: false })
      console.error('[FramePin] openProject failed:', err)
      get().showToast(`Failed to open project: ${err}`, 'error')
    }
  },

  createProject: async (name) => {
    try {
      const trimmed = name.trim()
      if (!trimmed) return
      const proj = await invoke<ProjectRef>('create_project', { name: trimmed })
      await get().openProject(proj.path)
      get().showToast(`Created project "${proj.name}"`)
    } catch (err) {
      get().showToast(`Failed to create project: ${err}`, 'error')
    }
  },

  linkProjectFolder: async () => {
    try {
      const selected = await invoke<string | null>('select_directory')
      if (!selected) return
      await get().openProject(selected)
      get().showToast(`Linked folder: ${baseName(selected)}`)
    } catch (err) {
      get().showToast(`Failed to link folder: ${err}`, 'error')
    }
  },

  openProjectInExplorer: async () => {
    const proj = get().activeProject
    if (!proj) return
    try {
      await invoke('open_in_explorer', { path: proj.path })
    } catch (err) {
      get().showToast(`Could not open Explorer: ${err}`, 'error')
    }
  },

  refreshProjectFolder: async () => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return

    try {
      const assets = await invoke<ProjectAssetsPayload>('list_project_assets', {
        projectDir: activeProject.path,
      })
      if (get().activeProject?.path !== activeProject.path) return

      const preRefreshSession = get().session || session
      const { newImages } = reconcileProjectAssets(preRefreshSession, assets)

      // Check existing image slides for updates / hot-reload
      const updatedBaseImages: Record<string, BaseImageAsset> = {}
      const updatedThumbs: Record<string, string> = {}
      const updatedNotices: Record<string, string> = {}
      const clearedNoticeIds = new Set<string>()
      let reloadActiveCanvas = false

      for (const slide of preRefreshSession.slides) {
        if (!slide.baseImage) continue
        if (!assets.images.some((i) => i.toLowerCase() === slide.baseImage?.toLowerCase())) {
          continue
        }
        try {
          const prevAsset = get().baseImages[slide.id]
          const freshAsset = await loadBaseImageAsset(
            activeProject.path,
            slide.baseImage,
            (prevAsset?.version || 0) + 1,
            slide.baseImageRotation ?? 0
          )
          if (get().activeProject?.path !== activeProject.path) return

          if (!prevAsset || prevAsset.dataUrl !== freshAsset.dataUrl) {
            updatedBaseImages[slide.id] = freshAsset
            if (freshAsset.width !== slide.width || freshAsset.height !== slide.height) {
              updatedNotices[slide.id] =
                `Source image resized on disk (${freshAsset.width}x${freshAsset.height} vs artboard ${slide.width}x${slide.height})`
            } else {
              clearedNoticeIds.add(slide.id)
            }
            const strokes =
              slide.id === get().activeSlideId
                ? { elements: get().activeUserElements, files: get().activeUserFiles }
                : await readExcalidrawStrokes(
                    joinPath(activeProject.path, slide.file),
                    activeProject.path
                  )
            updatedThumbs[slide.id] = await loadOrBuildThumbnailUrl(
              activeProject.path,
              slide,
              freshAsset,
              strokes.elements,
              strokes.files,
              config.canvas.artboardTheme,
              true
            )
            if (slide.id === get().activeSlideId) {
              reloadActiveCanvas = true
            }
          }
        } catch (err) {
          console.warn('[FramePin] Refresh check failed for image', slide.baseImage, err)
        }
      }

      const importedEntries: SlideEntry[] = []
      const usedFiles = preRefreshSession.slides.map((s) => s.file)
      for (const imgName of newImages) {
        try {
          const asset = await loadBaseImageAsset(activeProject.path, imgName)
          if (get().activeProject?.path !== activeProject.path) return

          const entry = createImageSlideEntry(
            preRefreshSession.slides.length + importedEntries.length,
            imgName,
            asset.width,
            asset.height,
            usedFiles
          )
          usedFiles.push(entry.file)
          importedEntries.push(entry)
          updatedBaseImages[entry.id] = asset
          updatedThumbs[entry.id] = await loadOrBuildThumbnailUrl(
            activeProject.path,
            entry,
            asset,
            [],
            {},
            config.canvas.artboardTheme,
            true
          )
        } catch (err) {
          console.warn('[FramePin] Failed to import new image on refresh:', imgName, err)
        }
      }

      const latestSession = get().session
      if (get().activeProject?.path !== activeProject.path || !latestSession) return

      const mergedSlides = mergeRefreshedSlides(latestSession.slides, importedEntries)
      const addedCount = mergedSlides.length - latestSession.slides.length
      const nextSession: ProjectSession = { ...latestSession, slides: mergedSlides }

      if (addedCount > 0) {
        await writeSessionJson(activeProject.path, nextSession)
        if (get().activeProject?.path !== activeProject.path) return
        get().showToast(`Imported ${addedCount} new image${addedCount > 1 ? 's' : ''}`)
      }

      set((s) => {
        const mergedNotices = { ...s.dimensionNotices, ...updatedNotices }
        for (const id of clearedNoticeIds) {
          if (!updatedNotices[id]) {
            delete mergedNotices[id]
          }
        }
        return {
          session: addedCount > 0 ? nextSession : s.session,
          baseImages: { ...s.baseImages, ...updatedBaseImages },
          thumbnails: { ...s.thumbnails, ...updatedThumbs },
          dimensionNotices: mergedNotices,
          sceneLoadNonce: reloadActiveCanvas ? s.sceneLoadNonce + 1 : s.sceneLoadNonce,
        }
      })

      if (!get().activeSlideId && nextSession.slides.length > 0) {
        await get().selectSlide(nextSession.slides[0].id)
      }
    } catch (err) {
      get().showToast(`Refresh failed: ${err}`, 'error')
    }
  },

  handleFileSystemEvent: async (changedPath) => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return

    const filename = baseName(changedPath)
    if (isSupportedImageFilename(filename)) {
      const matchingSlide = session.slides.find(
        (s) => s.baseImage && s.baseImage.toLowerCase() === filename.toLowerCase()
      )
      if (matchingSlide) {
        try {
          const prevAsset = get().baseImages[matchingSlide.id]
          const freshAsset = await loadBaseImageAsset(
            activeProject.path,
            matchingSlide.baseImage!,
            (prevAsset?.version || 0) + 1,
            matchingSlide.baseImageRotation ?? 0
          )
          if (prevAsset && prevAsset.dataUrl === freshAsset.dataUrl) {
            return
          }

          const notice =
            freshAsset.width !== matchingSlide.width || freshAsset.height !== matchingSlide.height
              ? `Source image resized on disk (${freshAsset.width}x${freshAsset.height} vs artboard ${matchingSlide.width}x${matchingSlide.height})`
              : undefined

          const strokes =
            matchingSlide.id === get().activeSlideId
              ? { elements: get().activeUserElements, files: get().activeUserFiles }
              : await readExcalidrawStrokes(
                  joinPath(activeProject.path, matchingSlide.file),
                  activeProject.path
                )

          const thumbUrl = await loadOrBuildThumbnailUrl(
            activeProject.path,
            matchingSlide,
            freshAsset,
            strokes.elements,
            strokes.files,
            config.canvas.artboardTheme,
            true
          )

          set((s) => {
            const nextNotices = { ...s.dimensionNotices }
            if (notice) nextNotices[matchingSlide.id] = notice
            else delete nextNotices[matchingSlide.id]

            return {
              baseImages: { ...s.baseImages, [matchingSlide.id]: freshAsset },
              thumbnails: { ...s.thumbnails, [matchingSlide.id]: thumbUrl },
              dimensionNotices: nextNotices,
              sceneLoadNonce:
                matchingSlide.id === s.activeSlideId ? s.sceneLoadNonce + 1 : s.sceneLoadNonce,
            }
          })
          get().showToast(`Hot-reloaded ${matchingSlide.baseImage}`)
        } catch {
          // File may still be mid-write by external renderer; subsequent event or manual refresh picks it up.
        }
        return
      }

      // Not matched yet -> run folder reconciliation
      await get().refreshProjectFolder()
    }
  },

  selectSlide: async (slideId) => {
    const state = get()
    if (state.activeSlideId === slideId && state.sceneLoadNonce > 0) return

    if (state.slideDirty) {
      await state.flushActiveSlide()
    }
    if (slideSaveTimer) {
      clearTimeout(slideSaveTimer)
      slideSaveTimer = null
    }

    const { activeProject, session, config } = get()
    if (!activeProject || !session) return
    const slide = session.slides.find((s) => s.id === slideId)
    if (!slide) return

    let baseAsset = get().baseImages[slide.id] || null
    if (slide.baseImage && !baseAsset) {
      try {
        baseAsset = await loadBaseImageAsset(
          activeProject.path,
          slide.baseImage,
          1,
          slide.baseImageRotation ?? 0
        )
      } catch (err) {
        console.warn('[FramePin] Could not load base image:', slide.baseImage, err)
      }
    }

    const strokes = await readExcalidrawStrokes(
      joinPath(activeProject.path, slide.file),
      activeProject.path
    ).catch(() => ({ elements: [], files: {}, exists: false }))

    let thumbUrl = get().thumbnails[slide.id]
    if (!thumbUrl) {
      thumbUrl = await loadOrBuildThumbnailUrl(
        activeProject.path,
        slide,
        baseAsset,
        strokes.elements,
        strokes.files,
        config.canvas.artboardTheme
      ).catch(() => '')
    }

    set((s) => ({
      activeSlideId: slide.id,
      slideDirty: false,
      activeUserElements: strokes.elements,
      activeUserFiles: strokes.files,
      baseImages: baseAsset ? { ...s.baseImages, [slide.id]: baseAsset } : s.baseImages,
      thumbnails: thumbUrl ? { ...s.thumbnails, [slide.id]: thumbUrl } : s.thumbnails,
      sceneLoadNonce: s.sceneLoadNonce + 1,
      fitRequestCount: s.fitRequestCount + 1,
    }))
  },

  selectAdjacentSlide: async (delta) => {
    const { session, activeSlideId } = get()
    if (!session || session.slides.length === 0) return
    const idx = session.slides.findIndex((s) => s.id === activeSlideId)
    const nextIdx =
      idx === -1
        ? 0
        : Math.max(0, Math.min(session.slides.length - 1, idx + delta))
    if (session.slides[nextIdx]) {
      await get().selectSlide(session.slides[nextIdx].id)
    }
  },

  updateActiveSlideStrokes: (elements, files) => {
    set({
      activeUserElements: elements,
      activeUserFiles: files,
      slideDirty: true,
    })

    if (slideSaveTimer) clearTimeout(slideSaveTimer)
    slideSaveTimer = setTimeout(() => {
      void get().flushActiveSlide()
    }, 900)
  },

  flushActiveSlide: async () => {
    const {
      activeProject,
      session,
      activeSlideId,
      activeUserElements,
      activeUserFiles,
      baseImages,
      config,
      slideDirty,
    } = get()

    if (!activeProject || !session || !activeSlideId) return
    const slideIndex = session.slides.findIndex((s) => s.id === activeSlideId)
    if (slideIndex === -1) return

    const slide = session.slides[slideIndex]
    const slidePath = joinPath(activeProject.path, slide.file)
    const cleanStrokes = extractUserStrokes(activeUserElements, activeUserFiles)
    const hasStrokes = cleanStrokes.elements.length > 0

    // Lazy .excalidraw creation: only write .excalidraw if user drew strokes OR file already exists on disk (or blank slide).
    const fileExistsOnDisk = await invoke<boolean>('file_exists', {
      filePath: slidePath,
      allowedBase: activeProject.path,
    }).catch(() => false)

    if (hasStrokes || fileExistsOnDisk || !slide.baseImage) {
      await writeExcalidrawStrokes(
        slidePath,
        cleanStrokes.elements,
        cleanStrokes.files,
        config.canvas.artboardTheme
      )
    }

    const latestSession = get().session
    if (get().activeProject?.path !== activeProject.path || !latestSession) return
    const latestSlide = latestSession.slides.find((s) => s.id === slide.id)
    if (!latestSlide) return

    let sessionToPersist = latestSession
    if (Boolean(latestSlide.hasUserStrokes) !== hasStrokes) {
      sessionToPersist = {
        ...latestSession,
        slides: latestSession.slides.map((s) =>
          s.id === slide.id ? { ...s, hasUserStrokes: hasStrokes } : s
        ),
      }
      await writeSessionJson(activeProject.path, sessionToPersist)
    } else if (slideDirty) {
      await writeSessionJson(activeProject.path, latestSession)
    }

    const thumbUrl = await loadOrBuildThumbnailUrl(
      activeProject.path,
      latestSlide,
      baseImages[slide.id] || null,
      cleanStrokes.elements,
      cleanStrokes.files,
      config.canvas.artboardTheme,
      true
    ).catch(() => get().thumbnails[slide.id] || '')

    if (get().activeProject?.path !== activeProject.path) return

    set((s) => ({
      session: s.session
        ? {
            ...s.session,
            slides: s.session.slides.map((sl) =>
              sl.id === slide.id ? { ...sl, hasUserStrokes: hasStrokes } : sl
            ),
          }
        : s.session,
      slideDirty: s.activeSlideId === slide.id ? false : s.slideDirty,
      thumbnails: thumbUrl ? { ...s.thumbnails, [slide.id]: thumbUrl } : s.thumbnails,
    }))
  },

  addBlankSlide: async (width, height, title) => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return
    if (get().slideDirty) {
      await get().flushActiveSlide()
    }

    const latestSession = get().session
    if (get().activeProject?.path !== activeProject.path || !latestSession) return

    const safeW = Math.max(64, Math.min(8192, Math.round(width) || 1920))
    const safeH = Math.max(64, Math.min(8192, Math.round(height) || 1080))
    const entry = createBlankSlideEntry(
      latestSession.slides.length,
      safeW,
      safeH,
      title,
      latestSession.slides.map((s) => s.file)
    )

    await writeExcalidrawStrokes(
      joinPath(activeProject.path, entry.file),
      [],
      {},
      config.canvas.artboardTheme
    )

    const currentSession = get().session
    if (get().activeProject?.path !== activeProject.path || !currentSession) return
    const nextSession: ProjectSession = {
      ...currentSession,
      slides: [...currentSession.slides, entry],
    }
    await writeSessionJson(activeProject.path, nextSession)

    const thumbUrl = await loadOrBuildThumbnailUrl(
      activeProject.path,
      entry,
      null,
      [],
      {},
      config.canvas.artboardTheme,
      true
    ).catch(() => '')

    if (get().activeProject?.path !== activeProject.path) return

    set((s) => ({
      session: nextSession,
      thumbnails: thumbUrl ? { ...s.thumbnails, [entry.id]: thumbUrl } : s.thumbnails,
    }))

    await get().selectSlide(entry.id)
  },

  addImageSlideFromBytes: async (bytes, mimeType, preferredName) => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return
    if (get().slideDirty) {
      await get().flushActiveSlide()
    }

    const latestSession = get().session
    if (get().activeProject?.path !== activeProject.path || !latestSession) return

    const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png'
    const prefix = nextSlidePrefix(latestSession.slides.length)
    const desiredStem = uniqueSlideStem(
      slugifySlideTitle(preferredName || `${prefix}_paste`),
      latestSession.slides
        .map((s) => s.baseImage?.replace(/\.[^.]+$/, '') || '')
        .filter(Boolean)
    )
    const filename = `${desiredStem}.${ext}`
    const targetPath = joinPath(activeProject.path, filename)

    await invoke<string>('write_binary_file', {
      filePath: targetPath,
      data: Array.from(bytes),
      allowedBase: activeProject.path,
    })

    const [{ width, height }, dataUrl] = await Promise.all([
      getImageDimensionsFromBytes(bytes, mimeType),
      bytesToDataUrl(bytes, mimeType),
    ])

    const currentSession = get().session
    if (get().activeProject?.path !== activeProject.path || !currentSession) return

    const asset: BaseImageAsset = { dataUrl, width, height, mimeType, version: 1 }
    const entry = createImageSlideEntry(
      currentSession.slides.length,
      filename,
      width,
      height,
      currentSession.slides.map((s) => s.file)
    )

    const nextSession: ProjectSession = {
      ...currentSession,
      slides: [...currentSession.slides, entry],
    }
    await writeSessionJson(activeProject.path, nextSession)

    const thumbUrl = await loadOrBuildThumbnailUrl(
      activeProject.path,
      entry,
      asset,
      [],
      {},
      config.canvas.artboardTheme,
      true
    ).catch(() => '')

    if (get().activeProject?.path !== activeProject.path) return

    set((s) => ({
      session: nextSession,
      baseImages: { ...s.baseImages, [entry.id]: asset },
      thumbnails: thumbUrl ? { ...s.thumbnails, [entry.id]: thumbUrl } : s.thumbnails,
    }))

    await get().selectSlide(entry.id)
  },

  importImagePaths: async (paths) => {
    const { activeProject, session, config } = get()
    if (!activeProject || !session) return

    const imagePaths = paths.filter((p) => isSupportedImageFilename(baseName(p)))
    if (imagePaths.length === 0) {
      get().showToast('Drop PNG, JPG, JPEG, or WebP images to create slides', 'error')
      return
    }

    if (get().slideDirty) {
      await get().flushActiveSlide()
    }

    let nextSlides = [...get().session!.slides]
    const nextBaseImages = { ...get().baseImages }
    const nextThumbs = { ...get().thumbnails }
    let lastAddedId: string | null = null

    for (const srcPath of imagePaths) {
      try {
        const importedName = await invoke<string>('import_image_to_project', {
          sourcePath: srcPath,
          projectDir: activeProject.path,
          targetName: null,
        })
        const asset = await loadBaseImageAsset(activeProject.path, importedName)
        const existingSlide = nextSlides.find(
          (s) => s.baseImage && s.baseImage.toLowerCase() === importedName.toLowerCase()
        )
        if (existingSlide) {
          lastAddedId = existingSlide.id
          continue
        }

        const entry = createImageSlideEntry(
          nextSlides.length,
          importedName,
          asset.width,
          asset.height,
          nextSlides.map((s) => s.file)
        )
        nextSlides.push(entry)
        nextBaseImages[entry.id] = asset
        nextThumbs[entry.id] = await loadOrBuildThumbnailUrl(
          activeProject.path,
          entry,
          asset,
          [],
          {},
          config.canvas.artboardTheme,
          true
        )
        lastAddedId = entry.id
      } catch (err) {
        console.error('[FramePin] Failed to import image:', srcPath, err)
      }
    }

    const nextSession: ProjectSession = {
      ...get().session!,
      slides: nextSlides,
      ignoredFiles: (get().session!.ignoredFiles || []).filter(
        (ignored) => !nextSlides.some((s) => s.baseImage?.toLowerCase() === ignored.toLowerCase())
      ),
    }
    await writeSessionJson(activeProject.path, nextSession)

    set({
      session: nextSession,
      baseImages: nextBaseImages,
      thumbnails: nextThumbs,
    })

    if (lastAddedId) {
      await get().selectSlide(lastAddedId)
      get().showToast(`Added ${imagePaths.length} slide${imagePaths.length > 1 ? 's' : ''}`)
    }
  },

  pasteSlideFromClipboard: async () => {
    try {
      const img = await readImage()
      try {
        const [rgba, size] = await Promise.all([img.rgba(), img.size()])
        if (!rgba || rgba.length === 0 || size.width <= 0 || size.height <= 0) {
          get().showToast('Clipboard has no image to paste as a slide', 'error')
          return
        }
        const pngBytes = await rgbaToPngBytes(rgba, size.width, size.height)
        await get().addImageSlideFromBytes(pngBytes, 'image/png')
        get().showToast(`Pasted ${size.width}x${size.height} slide from clipboard`)
      } finally {
        await img.close().catch(() => {})
      }
    } catch (err) {
      get().showToast('Clipboard does not contain an image', 'error')
      console.warn('[FramePin] pasteSlideFromClipboard:', err)
    }
  },

  reorderSlides: async (fromIndex, toIndex) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const reordered = reorderSlideList(session.slides, fromIndex, toIndex)
    if (reordered === session.slides) return

    const nextSession: ProjectSession = { ...session, slides: reordered }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  duplicateSlide: async (slideId) => {
    const { activeProject, session, baseImages, config } = get()
    if (!activeProject || !session) return
    if (get().slideDirty) {
      await get().flushActiveSlide()
    }

    const latestSession = get().session
    if (get().activeProject?.path !== activeProject.path || !latestSession) return

    const idx = latestSession.slides.findIndex((s) => s.id === slideId)
    if (idx === -1) return
    const source = latestSession.slides[idx]

    const stem = uniqueSlideStem(
      `${slugifySlideTitle(source.title)}_copy`,
      latestSession.slides.map((s) => exportStemForSlide(s))
    )
    const newFile = `${stem}.excalidraw`

    const srcExPath = joinPath(activeProject.path, source.file)
    const srcExExists = await invoke<boolean>('file_exists', {
      filePath: srcExPath,
      allowedBase: activeProject.path,
    }).catch(() => false)

    if (srcExExists) {
      await invoke<string>('copy_file_in_project', {
        projectDir: activeProject.path,
        srcName: source.file,
        dstName: newFile,
      })
    }

    const currentSession = get().session
    if (get().activeProject?.path !== activeProject.path || !currentSession) return
    const currentIdx = currentSession.slides.findIndex((s) => s.id === slideId)
    if (currentIdx === -1) return
    const currentSource = currentSession.slides[currentIdx]

    const cloned: SlideEntry = {
      ...currentSource,
      id: crypto.randomUUID(),
      title: `${currentSource.title} (copy)`,
      file: newFile,
      comments: currentSource.comments.map((c) => ({
        ...c,
        id: crypto.randomUUID(),
      })),
    }

    const updatedSlides = [...currentSession.slides]
    updatedSlides.splice(currentIdx + 1, 0, cloned)
    const renumbered = updatedSlides.map((s, i) => ({ ...s, order: i }))
    const nextSession: ProjectSession = { ...currentSession, slides: renumbered }
    await writeSessionJson(activeProject.path, nextSession)

    const srcAsset = get().baseImages[currentSource.id] || baseImages[currentSource.id] || null
    const strokes = await readExcalidrawStrokes(
      joinPath(activeProject.path, cloned.file),
      activeProject.path
    ).catch(() => ({ elements: [], files: {}, exists: false }))
    const thumbUrl = await loadOrBuildThumbnailUrl(
      activeProject.path,
      cloned,
      srcAsset,
      strokes.elements,
      strokes.files,
      config.canvas.artboardTheme,
      true
    ).catch(() => get().thumbnails[currentSource.id] || '')

    if (get().activeProject?.path !== activeProject.path) return

    set((s) => ({
      session: nextSession,
      baseImages: srcAsset ? { ...s.baseImages, [cloned.id]: srcAsset } : s.baseImages,
      thumbnails: thumbUrl ? { ...s.thumbnails, [cloned.id]: thumbUrl } : s.thumbnails,
    }))

    await get().selectSlide(cloned.id)
  },

  renameSlide: async (slideId, newTitle) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const trimmed = newTitle.trim()
    if (!trimmed) return

    const slide = session.slides.find((s) => s.id === slideId)
    if (!slide || slide.title === trimmed) return

    const oldStem = exportStemForSlide(slide)
    const otherStems = session.slides
      .filter((s) => s.id !== slideId)
      .map((s) => exportStemForSlide(s))
    const newStem = uniqueSlideStem(slugifySlideTitle(trimmed), otherStems)
    const newFile = `${newStem}.excalidraw`

    await invoke('rename_slide_files', {
      projectDir: activeProject.path,
      oldExcalidraw: slide.file,
      newExcalidraw: newFile,
      oldExportStem: oldStem,
      newExportStem: newStem,
    })

    const nextSlides = session.slides.map((s) =>
      s.id === slideId ? { ...s, title: trimmed, file: newFile } : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    await writeSessionJson(activeProject.path, nextSession)
    set({ session: nextSession })
  },

  deleteSlide: async (slideId, deleteBaseImage) => {
    const { activeProject, session, activeSlideId } = get()
    if (!activeProject || !session) return
    const idx = session.slides.findIndex((s) => s.id === slideId)
    if (idx === -1) return

    const target = session.slides[idx]
    const remaining = session.slides.filter((s) => s.id !== slideId)
    const otherUsesBaseImage = Boolean(
      target.baseImage &&
        remaining.some((s) => s.baseImage?.toLowerCase() === target.baseImage?.toLowerCase())
    )

    const shouldDeleteBase = deleteBaseImage && !otherUsesBaseImage
    await invoke('delete_slide_files', {
      projectDir: activeProject.path,
      excalidrawFile: target.file,
      baseImage: target.baseImage || null,
      deleteBaseImage: shouldDeleteBase,
      exportStem: exportStemForSlide(target),
    })

    const nextIgnored = new Set(session.ignoredFiles || [])
    if (target.baseImage && !shouldDeleteBase && !otherUsesBaseImage) {
      nextIgnored.add(target.baseImage)
    }

    const renumbered = remaining.map((s, i) => ({ ...s, order: i }))
    const nextSession: ProjectSession = {
      ...session,
      slides: renumbered,
      ignoredFiles: Array.from(nextIgnored),
    }
    await writeSessionJson(activeProject.path, nextSession)

    set((s) => {
      const nextThumbs = { ...s.thumbnails }
      const nextBase = { ...s.baseImages }
      const nextNotices = { ...s.dimensionNotices }
      delete nextThumbs[slideId]
      delete nextBase[slideId]
      delete nextNotices[slideId]
      return {
        session: nextSession,
        thumbnails: nextThumbs,
        baseImages: nextBase,
        dimensionNotices: nextNotices,
        slideDirty: activeSlideId === slideId ? false : s.slideDirty,
        activeSlideId: activeSlideId === slideId ? null : s.activeSlideId,
        activeUserElements: activeSlideId === slideId ? [] : s.activeUserElements,
        activeUserFiles: activeSlideId === slideId ? {} : s.activeUserFiles,
      }
    })

    if (activeSlideId === slideId && renumbered.length > 0) {
      const nextSlide = renumbered[Math.min(idx, renumbered.length - 1)]
      await get().selectSlide(nextSlide.id)
    }
  },

  toggleSlideExportIncluded: async (slideId) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const nextSlides = session.slides.map((s) =>
      s.id === slideId ? { ...s, includedInExport: s.includedInExport === false } : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  updateSlideNote: async (slideId, note) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const nextSlides = session.slides.map((s) => (s.id === slideId ? { ...s, note } : s))
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  setSlideBackgroundDim: async (slideId, dim) => {
    const { activeProject, session } = get()
    if (!activeProject || !session) return
    const clamped = Math.max(0, Math.min(80, Math.round(dim)))
    const nextSlides = session.slides.map((s) =>
      s.id === slideId ? { ...s, backgroundDim: clamped } : s
    )
    const nextSession: ProjectSession = { ...session, slides: nextSlides }
    set({ session: nextSession })
    await writeSessionJson(activeProject.path, nextSession)
  },

  setPanelDock: (panel, side) => {
    const cfg = get().config
    const layout: PanelLayoutConfig = {
      ...cfg.layout,
      slidesDock: panel === 'slides' ? side : cfg.layout.slidesDock,
      commentsDock: panel === 'comments' ? side : cfg.layout.commentsDock,
      slidesCollapsed: panel === 'slides' ? false : cfg.layout.slidesCollapsed,
      commentsCollapsed: panel === 'comments' ? false : cfg.layout.commentsCollapsed,
    }
    const nextConfig = { ...cfg, layout }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  togglePanelCollapsed: (panel) => {
    const cfg = get().config
    const layout: PanelLayoutConfig = {
      ...cfg.layout,
      slidesCollapsed:
        panel === 'slides' ? !cfg.layout.slidesCollapsed : cfg.layout.slidesCollapsed,
      commentsCollapsed:
        panel === 'comments' ? !cfg.layout.commentsCollapsed : cfg.layout.commentsCollapsed,
    }
    const nextConfig = { ...cfg, layout }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  setDockWidth: (side, width) => {
    const clamped = Math.max(180, Math.min(480, Math.round(width)))
    const cfg = get().config
    const layout: PanelLayoutConfig = {
      ...cfg.layout,
      leftWidth: side === 'left' ? clamped : cfg.layout.leftWidth,
      rightWidth: side === 'right' ? clamped : cfg.layout.rightWidth,
    }
    const nextConfig = { ...cfg, layout }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  setStackSplitRatio: (ratio) => {
    const clamped = Math.max(0.2, Math.min(0.8, Number(ratio.toFixed(3))))
    const cfg = get().config
    const nextConfig = {
      ...cfg,
      layout: { ...cfg.layout, stackSplitRatio: clamped },
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  toggleAlwaysOnTop: async () => {
    const next = !get().config.alwaysOnTop
    try {
      await invoke('set_always_on_top', { alwaysOnTop: next })
      set((s) => ({ config: { ...s.config, alwaysOnTop: next } }))
    } catch (err) {
      get().showToast(`Always on Top failed: ${err}`, 'error')
    }
  },

  setArtboardTheme: (theme) => {
    const cfg = get().config
    const nextConfig = {
      ...cfg,
      canvas: { ...cfg.canvas, artboardTheme: theme },
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  toggleOnionSkin: () => {
    const cfg = get().config
    const nextConfig = {
      ...cfg,
      canvas: { ...cfg.canvas, onionSkinEnabled: !cfg.canvas.onionSkinEnabled },
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  toggleTouchPanOnly: () => {
    const cfg = get().config
    const nextConfig = {
      ...cfg,
      canvas: { ...cfg.canvas, touchPanOnly: !cfg.canvas.touchPanOnly },
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  togglePinMode: () => set((s) => ({ pinModeEnabled: !s.pinModeEnabled })),

  setHotkeysModalOpen: (open) => set({ hotkeysModalOpen: open }),

  setHotkeyBinding: (actionId, combo) => {
    const cfg = get().config
    const nextConfig: FramePinConfig = {
      ...cfg,
      hotkeys: {
        ...(cfg.hotkeys || {}),
        [actionId]: combo,
      },
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  resetHotkeyBinding: (actionId) => {
    const cfg = get().config
    const nextHotkeys = { ...(cfg.hotkeys || {}) }
    delete nextHotkeys[actionId]
    const nextConfig: FramePinConfig = {
      ...cfg,
      hotkeys: nextHotkeys,
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  resetAllHotkeys: () => {
    const cfg = get().config
    const nextConfig: FramePinConfig = {
      ...cfg,
      hotkeys: {},
    }
    set({ config: nextConfig })
    scheduleConfigSave(nextConfig)
  },

  rotateActiveSlide: async (dir) => {
    if (isRotatingSlide) return
    const {
      activeProject,
      session,
      activeSlideId,
      activeUserElements,
      activeUserFiles,
      baseImages,
      config,
    } = get()
    if (!activeProject || !session || !activeSlideId) return
    const slide = session.slides.find((s) => s.id === activeSlideId)
    if (!slide) return

    isRotatingSlide = true
    try {
      if (slideSaveTimer) {
        clearTimeout(slideSaveTimer)
        slideSaveTimer = null
      }

      const newW = slide.height
      const newH = slide.width
      const newRotation = nextSlideRotation(slide.baseImageRotation, dir)
      const rotatedElements = rotateElements90(activeUserElements, slide.width, slide.height, dir)

      let nextBaseAsset: BaseImageAsset | null = baseImages[slide.id] || null
      if (slide.baseImage) {
        nextBaseAsset = await loadBaseImageAsset(
          activeProject.path,
          slide.baseImage,
          (baseImages[slide.id]?.version || 0) + 1,
          newRotation
        )
      }

      const slidePath = joinPath(activeProject.path, slide.file)
      const hasStrokes = rotatedElements.length > 0
      const fileExistsOnDisk = await invoke<boolean>('file_exists', {
        filePath: slidePath,
        allowedBase: activeProject.path,
      }).catch(() => false)

      if (hasStrokes || fileExistsOnDisk || !slide.baseImage) {
        await writeExcalidrawStrokes(
          slidePath,
          rotatedElements,
          activeUserFiles,
          config.canvas.artboardTheme
        )
      }

      const latestSession = get().session
      if (get().activeProject?.path !== activeProject.path || !latestSession) return
      const latestSlide = latestSession.slides.find((s) => s.id === slide.id)
      if (!latestSlide) return

      const freshRotatedComments = rotateComments90(
        latestSlide.comments,
        slide.width,
        slide.height,
        dir
      )

      const updatedSlide: SlideEntry = {
        ...latestSlide,
        width: newW,
        height: newH,
        baseImageRotation: newRotation,
        comments: freshRotatedComments,
        hasUserStrokes: hasStrokes,
      }
      const nextSession: ProjectSession = {
        ...latestSession,
        slides: latestSession.slides.map((s) => (s.id === slide.id ? updatedSlide : s)),
      }
      await writeSessionJson(activeProject.path, nextSession)

      const thumbUrl = await loadOrBuildThumbnailUrl(
        activeProject.path,
        updatedSlide,
        nextBaseAsset,
        rotatedElements,
        activeUserFiles,
        config.canvas.artboardTheme,
        true
      ).catch(() => get().thumbnails[slide.id] || '')

      if (get().activeProject?.path !== activeProject.path) return

      set((s) => ({
        session: nextSession,
        activeUserElements: s.activeSlideId === slide.id ? rotatedElements : s.activeUserElements,
        slideDirty: s.activeSlideId === slide.id ? false : s.slideDirty,
        sceneLoadNonce: s.activeSlideId === slide.id ? s.sceneLoadNonce + 1 : s.sceneLoadNonce,
        baseImages: nextBaseAsset ? { ...s.baseImages, [slide.id]: nextBaseAsset } : s.baseImages,
        thumbnails: thumbUrl ? { ...s.thumbnails, [slide.id]: thumbUrl } : s.thumbnails,
      }))

      get().showToast(`Rotated 90° ${dir === 'cw' ? 'CW' : 'CCW'} (${newW}×${newH})`)
    } catch (err) {
      get().showToast(`Rotate failed: ${err}`, 'error')
    } finally {
      isRotatingSlide = false
    }
  },
}))
