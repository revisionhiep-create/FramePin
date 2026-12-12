import { useEffect, useState } from 'react'
import { Keyboard, RotateCcw, X } from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import { setHotkeyModalRecording } from '../lib/canvasBridge'
import {
  HOTKEY_ACTIONS,
  formatComboForDisplay,
  normalizeKeyEventToCombo,
  resolveHotkeys,
  type HotkeyActionId,
  type HotkeyCategory,
} from '../lib/hotkeys'

const CATEGORIES: HotkeyCategory[] = [
  'Viewport',
  'Brush & Tools',
  'History & Canvas',
  'Slides',
]

export function HotkeysModal() {
  const {
    hotkeysModalOpen,
    config,
    setHotkeysModalOpen,
    setHotkeyBinding,
    resetHotkeyBinding,
    resetAllHotkeys,
  } = useFramePinStore()

  const [recordingId, setRecordingId] = useState<HotkeyActionId | null>(null)
  const resolved = resolveHotkeys(config.hotkeys)

  useEffect(() => {
    setHotkeyModalRecording(recordingId !== null)
    return () => setHotkeyModalRecording(false)
  }, [recordingId])

  useEffect(() => {
    if (!hotkeysModalOpen) {
      setRecordingId(null)
    }
  }, [hotkeysModalOpen])

  useEffect(() => {
    if (!hotkeysModalOpen || recordingId) return
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setHotkeysModalOpen(false)
      }
    }
    window.addEventListener('keydown', onEscape, { capture: true })
    return () => window.removeEventListener('keydown', onEscape, { capture: true })
  }, [hotkeysModalOpen, recordingId, setHotkeysModalOpen])

  useEffect(() => {
    if (!recordingId) return

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()

      if (e.key === 'Escape') {
        setRecordingId(null)
        return
      }

      const combo = normalizeKeyEventToCombo(e)
      if (!combo) return

      setHotkeyBinding(recordingId, combo)
      setRecordingId(null)
    }

    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [recordingId, setHotkeyBinding])

  if (!hotkeysModalOpen) return null

  const hasCustomOverrides = Boolean(
    config.hotkeys && Object.keys(config.hotkeys).length > 0
  )

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setHotkeysModalOpen(false)
        }
      }}
    >
      <div className="w-full max-w-xl max-h-[85vh] rounded-xl bg-[var(--app-panel)] border border-[var(--app-border-strong)] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--app-border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Keyboard size={16} className="text-blue-400" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--app-text)]">
                Hotkeys &amp; TourBox Setup
              </h2>
              <p className="text-[11px] text-[var(--app-text-muted)]">
                Photoshop-ready defaults saved locally in FramePin_data
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHotkeysModalOpen(false)}
            className="p-1.5 rounded-md text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        {/* TourBox Quick Tip */}
        <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-[11px] text-blue-200 leading-relaxed shrink-0">
          <strong>TourBox Tip:</strong> Select your existing <strong>Photoshop</strong> preset in
          TourBox Console to use dials right away (Zoom <code>Ctrl+=/−</code>, Brush{' '}
          <code>[ / ]</code>, Undo <code>Ctrl+Z</code>, Redo <code>Ctrl+Shift+Z</code> /{' '}
          <code>Ctrl+Y</code>). Click any key badge below and press or turn your TourBox control to
          customize it.
        </div>

        {/* Shortcut List */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 space-y-4">
          {CATEGORIES.map((category) => {
            const items = HOTKEY_ACTIONS.filter((a) => a.category === category)
            return (
              <div key={category} className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-subtle)] px-1">
                  {category}
                </div>
                <div className="rounded-lg border border-[var(--app-border)] divide-y divide-[var(--app-border)] overflow-hidden">
                  {items.map((item) => {
                    const currentCombo = resolved[item.id]
                    const isCustom = currentCombo.toLowerCase() !== item.defaultCombo.toLowerCase()
                    const isRecording = recordingId === item.id
                    const conflict = HOTKEY_ACTIONS.find(
                      (other) =>
                        other.id !== item.id &&
                        resolved[other.id].toLowerCase() === currentCombo.toLowerCase()
                    )

                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex items-center justify-between gap-3 bg-[var(--app-panel-strong)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--app-text)] flex items-center gap-1.5">
                            <span>{item.label}</span>
                            {isCustom && (
                              <span className="px-1 py-0.2 rounded bg-blue-500/20 text-blue-300 text-[9px] font-semibold">
                                Custom
                              </span>
                            )}
                            {conflict && (
                              <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-semibold">
                                Also: {conflict.label}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--app-text-subtle)] truncate">
                            {item.description}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => resetHotkeyBinding(item.id)}
                              title={`Reset to default (${item.defaultCombo})`}
                              className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] cursor-pointer"
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setRecordingId(isRecording ? null : item.id)}
                            className={`min-w-[110px] h-7 px-2.5 rounded border text-xs font-mono transition-colors cursor-pointer ${
                              isRecording
                                ? 'bg-blue-600/30 border-blue-400 text-blue-200 animate-pulse'
                                : 'bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border-[var(--app-border-strong)] text-[var(--app-text)]'
                            }`}
                          >
                            {isRecording
                              ? 'Press key...'
                              : formatComboForDisplay(currentCombo)}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[var(--app-border)] flex items-center justify-between gap-2 shrink-0 bg-[var(--app-panel-strong)]">
          <button
            type="button"
            disabled={!hasCustomOverrides}
            onClick={resetAllHotkeys}
            className="h-7 px-2.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] disabled:opacity-40 text-xs text-[var(--app-text-muted)] hover:text-[var(--app-text)] flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={12} />
            <span>Reset All to Photoshop Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => setHotkeysModalOpen(false)}
            className="h-7 px-4 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
