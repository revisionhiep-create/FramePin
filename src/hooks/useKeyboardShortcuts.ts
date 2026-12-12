import { useEffect } from 'react'
import { useFramePinStore } from '../store/useFramePinStore'
import { getCanvasController, isHotkeyModalRecording } from '../lib/canvasBridge'
import {
  matchHotkeyAction,
  normalizeKeyEventToCombo,
  resolveHotkeys,
} from '../lib/hotkeys'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || target.isContentEditable
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDownCapture = (e: KeyboardEvent) => {
      if (isHotkeyModalRecording() || useFramePinStore.getState().hotkeysModalOpen) {
        return
      }

      const modKey = e.ctrlKey || e.metaKey

      // Fixed global shortcut: Ctrl+Shift+V pastes clipboard image as a new slide
      if (modKey && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault()
        e.stopPropagation()
        void useFramePinStore.getState().pasteSlideFromClipboard()
        return
      }

      // Fixed global shortcut: Ctrl+S flushes active slide & session.json immediately
      if (modKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopPropagation()
        void useFramePinStore.getState().flushActiveSlide().then(() => {
          useFramePinStore.getState().showToast('Saved slide')
        })
        return
      }

      if (isEditableElement(e.target)) {
        return
      }

      const combo = normalizeKeyEventToCombo(e)
      if (!combo) return

      const state = useFramePinStore.getState()
      const activeHotkeys = resolveHotkeys(state.config.hotkeys)
      const action = matchHotkeyAction(combo, activeHotkeys, state.config.hotkeys)
      if (!action) return

      e.preventDefault()
      e.stopPropagation()

      const controller = getCanvasController()

      switch (action) {
        case 'zoomIn':
          controller?.zoomIn()
          break
        case 'zoomOut':
          controller?.zoomOut()
          break
        case 'fitFrame':
          if (controller) controller.fitFrame()
          else state.requestFitFrame()
          break
        case 'zoom100':
          controller?.zoom100()
          break
        case 'brushSmaller':
          controller?.stepBrushSize(-1)
          break
        case 'brushLarger':
          controller?.stepBrushSize(1)
          break
        case 'toolBrush':
          controller?.setTool('freedraw')
          break
        case 'toolEraser':
          controller?.setTool('eraser')
          break
        case 'toolSelect':
          controller?.setTool('selection')
          break
        case 'toolHand':
          controller?.setTool('hand')
          break
        case 'undo':
          controller?.undo()
          break
        case 'redo':
          controller?.redo()
          break
        case 'rotateCw':
          if (!e.repeat) void state.rotateActiveSlide('cw')
          break
        case 'rotateCcw':
          if (!e.repeat) void state.rotateActiveSlide('ccw')
          break
        case 'prevSlide':
          void state.selectAdjacentSlide(-1)
          break
        case 'nextSlide':
          void state.selectAdjacentSlide(1)
          break
      }
    }

    window.addEventListener('keydown', handleKeyDownCapture, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDownCapture, { capture: true })
  }, [])
}
