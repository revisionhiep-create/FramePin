import { useEffect } from 'react'
import { useFramePinStore } from '../store/useFramePinStore'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || target.isContentEditable
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDownCapture = (e: KeyboardEvent) => {
      const modKey = e.ctrlKey || e.metaKey

      // Ctrl+Shift+V: Paste clipboard image as a new slide (plain Ctrl+V goes to Excalidraw)
      if (modKey && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault()
        e.stopPropagation()
        void useFramePinStore.getState().pasteSlideFromClipboard()
        return
      }

      // Ctrl+S: Flush active slide & session.json immediately
      if (modKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        e.stopPropagation()
        void useFramePinStore.getState().flushActiveSlide().then(() => {
          useFramePinStore.getState().showToast('Saved slide')
        })
        return
      }

      // Ctrl+0: Fit artboard frame in viewport
      if (modKey && !e.shiftKey && e.key === '0') {
        e.preventDefault()
        e.stopPropagation()
        useFramePinStore.getState().requestFitFrame()
        return
      }

      // PageUp / PageDown: Step between slides when not editing text
      if (!isEditableElement(e.target)) {
        if (e.key === 'PageUp') {
          e.preventDefault()
          void useFramePinStore.getState().selectAdjacentSlide(-1)
        } else if (e.key === 'PageDown') {
          e.preventDefault()
          void useFramePinStore.getState().selectAdjacentSlide(1)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDownCapture, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDownCapture, { capture: true })
  }, [])
}
