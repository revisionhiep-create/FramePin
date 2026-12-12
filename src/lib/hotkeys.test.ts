import { describe, expect, it } from 'vitest'
import {
  DEFAULT_HOTKEYS,
  computeZoomAroundCenter,
  matchHotkeyAction,
  normalizeKeyEventToCombo,
  resolveHotkeys,
  stepBrushSize,
} from './hotkeys'

describe('hotkeys helpers', () => {
  it('normalizes keyboard events consistently using physical key codes', () => {
    expect(
      normalizeKeyEventToCombo({
        key: '{',
        code: 'BracketLeft',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      })
    ).toBe('Ctrl+Shift+[')

    expect(
      normalizeKeyEventToCombo({
        key: '+',
        code: 'Equal',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
    ).toBe('Ctrl+=')

    expect(
      normalizeKeyEventToCombo({
        key: 'b',
        code: 'KeyB',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
    ).toBe('B')

    expect(
      normalizeKeyEventToCombo({
        key: 'Control',
        code: 'ControlLeft',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
    ).toBeNull()
  })

  it('matches Photoshop defaults and built-in secondary aliases without overriding custom bindings', () => {
    expect(matchHotkeyAction('Ctrl+Y', DEFAULT_HOTKEYS)).toBe('redo')
    expect(matchHotkeyAction('Ctrl+Alt+Z', DEFAULT_HOTKEYS)).toBe('undo')
    expect(matchHotkeyAction('Ctrl+Shift+=', DEFAULT_HOTKEYS)).toBe('zoomIn')

    const custom = resolveHotkeys({ redo: 'F15', toolBrush: 'Ctrl+Y' })
    expect(matchHotkeyAction('Ctrl+Y', custom)).toBe('toolBrush')
    expect(matchHotkeyAction('F15', custom)).toBe('redo')
  })

  it('handles synthetic hardware macro events without e.code and prioritizes custom overrides over defaults', () => {
    const zoomCombo = normalizeKeyEventToCombo({
      key: '+',
      code: '',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    })
    expect(zoomCombo).toBe('Ctrl+=')
    expect(matchHotkeyAction(zoomCombo!, DEFAULT_HOTKEYS)).toBe('zoomIn')

    const rotateCombo = normalizeKeyEventToCombo({
      key: '}',
      code: '',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: true,
    })
    expect(rotateCombo).toBe('Ctrl+Shift+]')
    expect(matchHotkeyAction(rotateCombo!, DEFAULT_HOTKEYS)).toBe('rotateCw')

    // Rebinding rotateCw (later in list) to B should take priority over toolBrush's default B
    const overrides = { rotateCw: 'B' }
    const resolved = resolveHotkeys(overrides)
    expect(matchHotkeyAction('B', resolved, overrides)).toBe('rotateCw')
  })

  it('steps brush size across preset increments and clamps cleanly', () => {
    expect(stepBrushSize(2, 1)).toBe(3)
    expect(stepBrushSize(2, -1)).toBe(1.5)
    expect(stepBrushSize(5, 1)).toBe(6)
    expect(stepBrushSize(5, -1)).toBe(4)
    expect(stepBrushSize(32, 1)).toBe(32)
    expect(stepBrushSize(0.5, -1)).toBe(0.5)
  })

  it('zooms smoothly around the center of the viewport', () => {
    const start = { scrollX: -100, scrollY: -50, zoom: 1 }
    const containerW = 1200
    const containerH = 800
    const beforeCenterX = containerW / (2 * start.zoom) - start.scrollX
    const beforeCenterY = containerH / (2 * start.zoom) - start.scrollY

    const zoomed = computeZoomAroundCenter(start, containerW, containerH, 1.5)
    const afterCenterX = containerW / (2 * zoomed.zoom) - zoomed.scrollX
    const afterCenterY = containerH / (2 * zoomed.zoom) - zoomed.scrollY

    expect(zoomed.zoom).toBe(1.5)
    expect(afterCenterX).toBeCloseTo(beforeCenterX, 5)
    expect(afterCenterY).toBeCloseTo(beforeCenterY, 5)
  })
})
