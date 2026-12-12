import type { CanvasViewport } from '../types'

export type HotkeyActionId =
  | 'zoomIn'
  | 'zoomOut'
  | 'fitFrame'
  | 'zoom100'
  | 'brushSmaller'
  | 'brushLarger'
  | 'toolBrush'
  | 'toolEraser'
  | 'toolSelect'
  | 'toolHand'
  | 'undo'
  | 'redo'
  | 'rotateCw'
  | 'rotateCcw'
  | 'prevSlide'
  | 'nextSlide'

export type HotkeyCategory = 'Viewport' | 'Brush & Tools' | 'History & Canvas' | 'Slides'

export interface HotkeyActionDef {
  id: HotkeyActionId
  label: string
  category: HotkeyCategory
  defaultCombo: string
  description: string
}

export const HOTKEY_ACTIONS: HotkeyActionDef[] = [
  {
    id: 'zoomIn',
    label: 'Zoom In',
    category: 'Viewport',
    defaultCombo: 'Ctrl+=',
    description: 'Zoom in around canvas center (also Ctrl+Shift+=)',
  },
  {
    id: 'zoomOut',
    label: 'Zoom Out',
    category: 'Viewport',
    defaultCombo: 'Ctrl+-',
    description: 'Zoom out around canvas center',
  },
  {
    id: 'fitFrame',
    label: 'Fit Frame to Screen',
    category: 'Viewport',
    defaultCombo: 'Ctrl+0',
    description: 'Center and fit the entire artboard in view',
  },
  {
    id: 'zoom100',
    label: 'Zoom to 100%',
    category: 'Viewport',
    defaultCombo: 'Ctrl+1',
    description: 'Reset zoom to 1:1 pixels centered on artboard',
  },
  {
    id: 'brushSmaller',
    label: 'Brush Size Smaller',
    category: 'Brush & Tools',
    defaultCombo: '[',
    description: 'Step down stroke width for the next stroke',
  },
  {
    id: 'brushLarger',
    label: 'Brush Size Larger',
    category: 'Brush & Tools',
    defaultCombo: ']',
    description: 'Step up stroke width for the next stroke',
  },
  {
    id: 'toolBrush',
    label: 'Brush Tool',
    category: 'Brush & Tools',
    defaultCombo: 'B',
    description: 'Switch to freehand brush drawing',
  },
  {
    id: 'toolEraser',
    label: 'Eraser Tool',
    category: 'Brush & Tools',
    defaultCombo: 'E',
    description: 'Switch to stroke eraser',
  },
  {
    id: 'toolSelect',
    label: 'Move / Select Tool',
    category: 'Brush & Tools',
    defaultCombo: 'V',
    description: 'Switch to selection & transform tool',
  },
  {
    id: 'toolHand',
    label: 'Hand (Pan) Tool',
    category: 'Brush & Tools',
    defaultCombo: 'H',
    description: 'Switch to canvas pan tool',
  },
  {
    id: 'undo',
    label: 'Undo',
    category: 'History & Canvas',
    defaultCombo: 'Ctrl+Z',
    description: 'Undo last stroke or canvas change (also Ctrl+Alt+Z)',
  },
  {
    id: 'redo',
    label: 'Redo',
    category: 'History & Canvas',
    defaultCombo: 'Ctrl+Shift+Z',
    description: 'Redo last undone canvas change (also Ctrl+Y)',
  },
  {
    id: 'rotateCw',
    label: 'Rotate Slide 90° CW',
    category: 'History & Canvas',
    defaultCombo: 'Ctrl+Shift+]',
    description: 'Rotate entire slide, strokes, and pins 90° clockwise',
  },
  {
    id: 'rotateCcw',
    label: 'Rotate Slide 90° CCW',
    category: 'History & Canvas',
    defaultCombo: 'Ctrl+Shift+[',
    description: 'Rotate entire slide, strokes, and pins 90° counter-clockwise',
  },
  {
    id: 'prevSlide',
    label: 'Previous Slide',
    category: 'Slides',
    defaultCombo: 'PageUp',
    description: 'Jump to the previous slide in the gallery',
  },
  {
    id: 'nextSlide',
    label: 'Next Slide',
    category: 'Slides',
    defaultCombo: 'PageDown',
    description: 'Jump to the next slide in the gallery',
  },
]

export const DEFAULT_HOTKEYS: Record<HotkeyActionId, string> = HOTKEY_ACTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item.defaultCombo
    return acc
  },
  {} as Record<HotkeyActionId, string>
)

export function resolveHotkeys(overrides?: Record<string, string>): Record<HotkeyActionId, string> {
  const resolved = { ...DEFAULT_HOTKEYS }
  if (!overrides) return resolved
  for (const action of HOTKEY_ACTIONS) {
    const custom = overrides[action.id]
    if (typeof custom === 'string' && custom.trim().length > 0) {
      resolved[action.id] = custom.trim()
    }
  }
  return resolved
}

const MODIFIER_ONLY_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'NumLock'])

const CODE_KEY_MAP: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  NumpadAdd: '=',
  Minus: '-',
  NumpadSubtract: '-',
  Comma: ',',
  Period: '.',
  NumpadDecimal: '.',
  Slash: '/',
  NumpadDivide: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Space: 'Space',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Home: 'Home',
  End: 'End',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
}

const KEY_FALLBACK_MAP: Record<string, string> = {
  '+': '=',
  Add: '=',
  _: '-',
  Subtract: '-',
  '{': '[',
  '}': ']',
}

function keyFromEvent(
  e: Pick<KeyboardEvent, 'key' | 'code'>
): string | null {
  if (!e.key && !e.code) return null
  if (MODIFIER_ONLY_KEYS.has(e.key)) return null

  const code = e.code || ''
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase()
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5)
  }
  if (code.startsWith('Numpad') && code.length === 7 && code[6] >= '0' && code[6] <= '9') {
    return code.slice(6)
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) {
    return code
  }
  if (CODE_KEY_MAP[code]) {
    return CODE_KEY_MAP[code]
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) {
    return e.key
  }
  if (KEY_FALLBACK_MAP[e.key]) {
    return KEY_FALLBACK_MAP[e.key]
  }
  if (e.key === ' ') return 'Space'
  if (e.key.length === 1) return e.key.toUpperCase()
  return e.key
}

export function normalizeKeyEventToCombo(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>
): string | null {
  const baseKey = keyFromEvent(e)
  if (!baseKey) return null

  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  parts.push(baseKey)
  return parts.join('+')
}

export function matchHotkeyAction(
  combo: string,
  hotkeys: Record<HotkeyActionId, string>,
  customOverrides?: Record<string, string>
): HotkeyActionId | null {
  const target = combo.toLowerCase()
  const boundLower = new Map<string, HotkeyActionId>()

  // First honor explicit custom overrides so rebinding to an existing default key wins
  if (customOverrides) {
    for (const def of HOTKEY_ACTIONS) {
      const custom = customOverrides[def.id]?.trim()
      if (custom && custom.toLowerCase() === target) {
        return def.id
      }
    }
  }

  for (const def of HOTKEY_ACTIONS) {
    const binding = (hotkeys[def.id] || def.defaultCombo).toLowerCase()
    boundLower.set(binding, def.id)
    if (binding === target) {
      return def.id
    }
  }

  // Built-in Photoshop / TourBox aliases only active when primary binding is default & alias isn't reassigned
  if (!boundLower.has(target)) {
    if (target === 'ctrl+y' && hotkeys.redo.toLowerCase() === 'ctrl+shift+z') {
      return 'redo'
    }
    if (target === 'ctrl+alt+z' && hotkeys.undo.toLowerCase() === 'ctrl+z') {
      return 'undo'
    }
    if (target === 'ctrl+shift+=' && hotkeys.zoomIn.toLowerCase() === 'ctrl+=') {
      return 'zoomIn'
    }
  }

  return null
}

export function formatComboForDisplay(combo: string): string {
  return combo.split('+').join(' + ')
}

export const BRUSH_SIZE_STEPS = [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32] as const

export function stepBrushSize(currentWidth: number, direction: -1 | 1): number {
  const safeCurrent = Number.isFinite(currentWidth) && currentWidth > 0 ? currentWidth : 2
  if (direction === 1) {
    const next = BRUSH_SIZE_STEPS.find((s) => s > safeCurrent + 0.001)
    return next ?? BRUSH_SIZE_STEPS[BRUSH_SIZE_STEPS.length - 1]
  }
  for (let i = BRUSH_SIZE_STEPS.length - 1; i >= 0; i -= 1) {
    if (BRUSH_SIZE_STEPS[i] < safeCurrent - 0.001) {
      return BRUSH_SIZE_STEPS[i]
    }
  }
  return BRUSH_SIZE_STEPS[0]
}

export function computeZoomAroundCenter(
  viewport: CanvasViewport,
  containerW: number,
  containerH: number,
  factor: number
): CanvasViewport {
  const oldZoom = viewport.zoom || 1
  const nextZoom = Number(Math.max(0.1, Math.min(8, oldZoom * factor)).toFixed(4))

  const centerSceneX = containerW / (2 * oldZoom) - viewport.scrollX
  const centerSceneY = containerH / (2 * oldZoom) - viewport.scrollY

  return {
    scrollX: containerW / (2 * nextZoom) - centerSceneX,
    scrollY: containerH / (2 * nextZoom) - centerSceneY,
    zoom: nextZoom,
  }
}
