export type DockSide = 'left' | 'right'
export type ArtboardTheme = 'light' | 'dark'

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

export interface PanelLayoutConfig {
  slidesDock: DockSide
  commentsDock: DockSide
  slidesCollapsed: boolean
  commentsCollapsed: boolean
  leftWidth: number
  rightWidth: number
  stackSplitRatio: number
}

export interface CanvasDefaults {
  artboardTheme: ArtboardTheme
  defaultWidth: number
  defaultHeight: number
  onionSkinEnabled: boolean
  touchPanOnly: boolean
}

export interface ProjectRef {
  name: string
  path: string
  isLinked: boolean
}

export interface FramePinConfig {
  version: number
  window: WindowBounds | null
  layout: PanelLayoutConfig
  canvas: CanvasDefaults
  activeProjectPath: string | null
  recentProjects: ProjectRef[]
  linkedProjects: ProjectRef[]
  burnPinsOnExport: boolean
  alwaysOnTop: boolean
  showXyCoords: boolean
  theme: string
  sidebarVisible: boolean
  showDecorations: boolean
  hotkeys?: Record<string, string>
}

export interface PortablePaths {
  dataDir: string
  configPath: string
  projectsDir: string
  defaultProjectDir: string
}

export interface ProjectAssetsPayload {
  images: string[]
  excalidrawFiles: string[]
}

export interface PinComment {
  id: string
  number: number
  type: 'pin' | 'box'
  x: number
  y: number
  x2?: number
  y2?: number
  text: string
  createdAt: string
}

export type SlideRotation = 0 | 90 | 180 | 270

export interface SlideEntry {
  id: string
  order: number
  title: string
  file: string
  baseImage?: string
  baseImageRotation?: SlideRotation
  width: number
  height: number
  note: string
  backgroundDim: number
  comments: PinComment[]
  includedInExport?: boolean
  hasUserStrokes?: boolean
}

export interface ProjectSession {
  version: 1
  projectName: string
  slides: SlideEntry[]
  ignoredFiles?: string[]
}

export interface CanvasViewport {
  scrollX: number
  scrollY: number
  zoom: number
}

export interface ArtboardPreset {
  id: string
  label: string
  width: number
  height: number
}

export interface BaseImageAsset {
  dataUrl: string
  width: number
  height: number
  mimeType: string
  version: number
}

// Legacy upstream types kept only if any helper still references them
export interface ExcalidrawFile {
  name: string
  path: string
  modified: boolean
}

export interface FileTreeNode {
  name: string
  path: string
  is_directory: boolean
  modified: boolean
  children?: FileTreeNode[]
}

export interface Preferences {
  lastDirectory: string | null
  recentDirectories: string[]
  theme: 'light' | 'dark' | 'system'
  sidebarVisible: boolean
  showDecorations: boolean
}
