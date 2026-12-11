import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  GripVertical,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import { ARTBOARD_PRESETS } from '../lib/artboard'
import { nextSlidePrefix } from '../lib/session'
import { PanelHeader } from './PanelHeader'
import type { SlideEntry } from '../types'

interface DeleteModalState {
  slide: SlideEntry
  deleteBaseImage: boolean
}

export function SlidesGallery() {
  const {
    config,
    activeProject,
    session,
    activeSlideId,
    thumbnails,
    dimensionNotices,
    isDraggingExternalFiles,
    setPanelDock,
    togglePanelCollapsed,
    selectSlide,
    addBlankSlide,
    pasteSlideFromClipboard,
    refreshProjectFolder,
    reorderSlides,
    duplicateSlide,
    renameSlide,
    deleteSlide,
    toggleSlideExportIncluded,
  } = useFramePinStore()

  const slides = session?.slides ?? []
  const currentDock = config.layout.slidesDock
  const otherSide = currentDock === 'left' ? 'right' : 'left'
  const isStacked =
    config.layout.commentsDock === currentDock && !config.layout.commentsCollapsed

  const [blankMenuOpen, setBlankMenuOpen] = useState(false)
  const [customWidth, setCustomWidth] = useState(1920)
  const [customHeight, setCustomHeight] = useState(1080)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [deleteModal, setDeleteModal] = useState<DeleteModalState | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  // Pointer-based drag-to-reorder state (avoids HTML5 drag vs Tauri file-drop conflict)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const blankMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!blankMenuOpen) return
    const handleOutside = (e: PointerEvent) => {
      if (blankMenuRef.current && !blankMenuRef.current.contains(e.target as Node)) {
        setBlankMenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [blankMenuOpen])

  const startCardDrag = (index: number, e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragIndex(index)
    setDropIndex(index)

    let latestTarget = index

    const onMove = (moveEvt: PointerEvent) => {
      const y = moveEvt.clientY
      let found = latestTarget
      for (let i = 0; i < cardRefs.current.length; i++) {
        const el = cardRefs.current[i]
        if (!el) continue
        const rect = el.getBoundingClientRect()
        const mid = rect.top + rect.height / 2
        if (y < mid) {
          found = i
          break
        }
        found = i
      }
      latestTarget = found
      setDropIndex(found)
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (latestTarget !== index) {
        void reorderSlides(index, latestTarget)
      }
      setDragIndex(null)
      setDropIndex(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startRename = (slide: SlideEntry) => {
    setEditingId(slide.id)
    setEditingTitle(slide.title)
  }

  const commitRename = () => {
    if (!editingId) return
    const trimmed = editingTitle.trim()
    if (trimmed) {
      void renameSlide(editingId, trimmed)
    }
    setEditingId(null)
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refreshProjectFolder()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--app-panel)] relative">
      <PanelHeader
        title="Slides"
        badge={slides.length}
        currentDock={currentDock}
        isStacked={isStacked}
        otherSide={otherSide}
        onMoveSide={(side) => setPanelDock('slides', side)}
        onStackWithOther={() => setPanelDock('slides', otherSide)}
        onCollapse={() => togglePanelCollapsed('slides')}
        extraActions={
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="Refresh project folder & import new images"
            className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors"
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
          </button>
        }
      />

      {/* Creation Actions */}
      <div className="p-2 border-b border-[var(--app-border)] flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1" ref={blankMenuRef}>
          <button
            type="button"
            onClick={() => setBlankMenuOpen((v) => !v)}
            className="w-full h-7 px-2 rounded-md bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-xs font-medium text-[var(--app-text)] flex items-center justify-center gap-1 transition-colors"
          >
            <Plus size={13} className="text-blue-400" />
            <span>Blank</span>
          </button>

          {blankMenuOpen && (
            <div className="absolute left-0 top-8 w-56 rounded-lg bg-[var(--app-panel)] border border-[var(--app-border-strong)] shadow-xl p-1.5 z-50 space-y-1">
              <div className="px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-subtle)]">
                Blank Artboard Presets
              </div>
              {ARTBOARD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setBlankMenuOpen(false)
                    void addBlankSlide(preset.width, preset.height)
                  }}
                  className="w-full px-2 py-1.5 rounded text-left flex items-center justify-between text-xs text-[var(--app-text)] hover:bg-[var(--app-surface-hover)]"
                >
                  <span>{preset.label}</span>
                  <span className="text-[10px] font-mono text-[var(--app-text-subtle)]">
                    {preset.width}×{preset.height}
                  </span>
                </button>
              ))}

              <div className="my-1 border-t border-[var(--app-border)]" />

              <div className="px-1.5 pt-1 pb-0.5 space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-subtle)]">
                  Custom Size
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    value={customWidth}
                    onChange={(e) => setCustomWidth(Number(e.target.value))}
                    className="w-full h-6 px-1.5 rounded bg-[var(--app-bg)] border border-[var(--app-border)] text-[11px] font-mono text-[var(--app-text)]"
                  />
                  <span className="text-[10px] text-[var(--app-text-subtle)]">×</span>
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    value={customHeight}
                    onChange={(e) => setCustomHeight(Number(e.target.value))}
                    className="w-full h-6 px-1.5 rounded bg-[var(--app-bg)] border border-[var(--app-border)] text-[11px] font-mono text-[var(--app-text)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBlankMenuOpen(false)
                    void addBlankSlide(customWidth, customHeight)
                  }}
                  className="w-full h-6 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium"
                >
                  Create Custom
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void pasteSlideFromClipboard()}
          title="Paste clipboard screenshot as a new slide (Ctrl+Shift+V)"
          className="flex-1 h-7 px-2 rounded-md bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-xs font-medium text-[var(--app-text)] flex items-center justify-center gap-1 transition-colors"
        >
          <ClipboardPaste size={13} className="text-emerald-400" />
          <span>Paste</span>
        </button>
      </div>

      {/* Gallery List */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 space-y-2">
        {slides.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--app-border)] p-4 text-center text-xs text-[var(--app-text-muted)] space-y-1.5">
            <p className="font-medium text-[var(--app-text)]">No slides yet</p>
            <p className="text-[11px] text-[var(--app-text-subtle)] leading-relaxed">
              Click <strong>+ Blank</strong>, press <strong>Ctrl+Shift+V</strong> to paste a
              screenshot, or drop PNG/JPG/WebP images here.
            </p>
          </div>
        ) : (
          slides.map((slide, index) => {
            const isActive = slide.id === activeSlideId
            const thumbUrl = thumbnails[slide.id]
            const isIncluded = slide.includedInExport !== false
            const notice = dimensionNotices[slide.id]
            const isBeingDragged = dragIndex === index
            const isDropTarget = dropIndex === index && dragIndex !== null && dragIndex !== index

            return (
              <div
                key={slide.id}
                ref={(el) => {
                  cardRefs.current[index] = el
                }}
                onClick={() => void selectSlide(slide.id)}
                className={`group rounded-lg border p-1.5 cursor-pointer transition-all ${
                  isActive
                    ? 'bg-[var(--app-accent-soft)] border-blue-500/70 shadow-sm'
                    : 'bg-[var(--app-surface)] border-[var(--app-border)] hover:border-[var(--app-border-strong)]'
                } ${isBeingDragged ? 'opacity-50 scale-[0.98]' : ''} ${
                  isDropTarget ? 'ring-2 ring-blue-400' : ''
                }`}
              >
                {/* Top Card Row */}
                <div className="flex items-center justify-between gap-1 mb-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span
                      onPointerDown={(e) => startCardDrag(index, e)}
                      onClick={(e) => e.stopPropagation()}
                      title="Drag to reorder"
                      className="p-0.5 rounded text-[var(--app-text-subtle)] hover:text-[var(--app-text)] cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical size={12} />
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        void toggleSlideExportIncluded(slide.id)
                      }}
                      title={
                        isIncluded
                          ? 'Included in Copy All / export (click to exclude)'
                          : 'Excluded from Copy All / export (click to include)'
                      }
                      className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        isIncluded
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-[var(--app-bg)] border-[var(--app-border-strong)] text-transparent'
                      }`}
                    >
                      <Check size={10} strokeWidth={3} />
                    </button>

                    <span className="text-[10px] font-mono font-semibold text-[var(--app-text-muted)] px-1">
                      {nextSlidePrefix(index)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    {notice && (
                      <span
                        title={notice}
                        className="text-amber-400 flex items-center"
                      >
                        <AlertTriangle size={12} />
                      </span>
                    )}
                    {slide.comments.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-red-500 text-white text-[10px] font-bold">
                        {slide.comments.length}
                      </span>
                    )}
                  </div>
                </div>

                {/* Thumbnail */}
                <div className="w-full aspect-video rounded overflow-hidden bg-[#12141a] border border-[var(--app-border)] flex items-center justify-center relative">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={slide.title}
                      draggable={false}
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  ) : (
                    <span className="text-[10px] font-mono text-[var(--app-text-subtle)]">
                      {slide.width}×{slide.height}
                    </span>
                  )}

                  {/* Quick Hover Actions */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-1 right-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity bg-black/75 backdrop-blur-sm rounded p-0.5 border border-white/10"
                  >
                    <button
                      type="button"
                      onClick={() => void duplicateSlide(slide.id)}
                      title="Duplicate slide"
                      className="p-1 rounded text-gray-200 hover:bg-white/15"
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(slide)}
                      title="Rename slide"
                      className="p-1 rounded text-gray-200 hover:bg-white/15"
                    >
                      <Pencil size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteModal({
                          slide,
                          deleteBaseImage: Boolean(
                            slide.baseImage && !activeProject?.isLinked
                          ),
                        })
                      }
                      title="Delete slide"
                      className="p-1 rounded text-red-400 hover:bg-red-500/20"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Title & Resolution */}
                <div className="mt-1 flex items-center justify-between gap-1 px-0.5">
                  {editingId === slide.id ? (
                    <input
                      autoFocus
                      value={editingTitle}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename()
                        if (e.key === 'Escape') setEditingId(null)
                      }}
                      className="flex-1 min-w-0 px-1 py-0.5 rounded bg-[var(--app-bg)] border border-blue-500 text-xs text-[var(--app-text)] outline-none"
                    />
                  ) : (
                    <span
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        startRename(slide)
                      }}
                      title="Double-click to rename"
                      className="text-xs font-medium text-[var(--app-text)] truncate flex-1"
                    >
                      {slide.title}
                    </span>
                  )}

                  <span className="text-[10px] font-mono text-[var(--app-text-subtle)] shrink-0">
                    {slide.width}×{slide.height}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Drag & Drop External File Overlay */}
      {isDraggingExternalFiles && (
        <div className="absolute inset-1.5 rounded-lg border-2 border-dashed border-blue-400 bg-blue-500/15 backdrop-blur-[1px] flex items-center justify-center pointer-events-none z-40">
          <div className="px-3 py-2 rounded-md bg-[var(--app-panel)] border border-blue-400/50 text-xs font-medium text-blue-200 shadow-lg">
            Drop PNG / JPG / WebP to add slides
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div
          className="name-prompt-overlay"
          onClick={() => setDeleteModal(null)}
        >
          <div
            className="name-prompt-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-[var(--app-text)] mb-1.5">
              Delete slide "{deleteModal.slide.title}"?
            </h3>
            <p className="text-xs text-[var(--app-text-muted)] leading-relaxed mb-3">
              This removes the slide from the project gallery along with its `.excalidraw`
              strokes and exported snapshots.
            </p>

            {deleteModal.slide.baseImage && (
              <label className="flex items-start gap-2 p-2 rounded bg-[var(--app-bg)] border border-[var(--app-border)] text-xs text-[var(--app-text)] cursor-pointer mb-3">
                <input
                  type="checkbox"
                  checked={deleteModal.deleteBaseImage}
                  onChange={(e) =>
                    setDeleteModal({
                      ...deleteModal,
                      deleteBaseImage: e.target.checked,
                    })
                  }
                  className="mt-0.5 accent-red-500"
                />
                <span>
                  Also delete source image{' '}
                  <code className="text-[11px] text-amber-300">
                    {deleteModal.slide.baseImage}
                  </code>{' '}
                  from disk
                  {activeProject?.isLinked && (
                    <span className="block text-[10px] text-[var(--app-text-subtle)] mt-0.5">
                      Linked workspace default: keep source image untouched.
                    </span>
                  )}
                </span>
              </label>
            )}

            <div className="name-prompt-actions">
              <button
                type="button"
                className="name-prompt-button"
                onClick={() => setDeleteModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-medium cursor-pointer"
                onClick={() => {
                  const { slide, deleteBaseImage } = deleteModal
                  setDeleteModal(null)
                  void deleteSlide(slide.id, deleteBaseImage)
                }}
              >
                Delete Slide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
