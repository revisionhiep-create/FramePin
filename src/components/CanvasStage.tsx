import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Excalidraw } from '@excalidraw/excalidraw'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { ClipboardPaste, ImagePlus, Plus } from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import {
  ARTBOARD_FRAME_ID,
  BASE_IMAGE_ELEMENT_ID,
  BG_DIMMER_ELEMENT_ID,
  artboardToScreen,
  buildRuntimeScene,
  computeFitViewport,
  createBgDimmerElement,
  extractUserStrokes,
  screenToArtboard,
  serializeStrokesSnapshot,
} from '../lib/artboard'
import {
  computeFocusViewportForComment,
  formatCommentCoords,
  formatCoordsOnlyClipboard,
  getSlideExportImagePath,
  normalizeBoxCoords,
  normalizePinCoords,
} from '../lib/comments'
import { registerCanvasController } from '../lib/canvasBridge'
import { computeZoomAroundCenter, stepBrushSize } from '../lib/hotkeys'
import { PinOverlay, type DraftBoxRect } from './PinOverlay'
import { PinPopover, type PopoverSession } from './PinPopover'
import type { ArtboardTheme, BaseImageAsset, CanvasViewport, PinComment, SlideEntry } from '../types'

interface SlideCanvasInstanceProps {
  projectDir: string
  slide: SlideEntry
  previousThumbUrl?: string
  baseImage: BaseImageAsset | null
  initialUserElements: readonly any[]
  initialUserFiles: Record<string, any>
  artboardTheme: ArtboardTheme
  onionSkinEnabled: boolean
  touchPanOnly: boolean
  pinModeEnabled: boolean
  burnPinsOnExport: boolean
  showXyCoords: boolean
  fitRequestCount: number
  viewport: CanvasViewport
  highlightedCommentId: string | null
  focusRequest: { slideId: string; commentId: string; nonce: number } | null
  cursorCoords: { x: number; y: number } | null
  onViewportChange: (viewport: CanvasViewport) => void
  onStrokesChange: (elements: readonly any[], files: Record<string, any>) => void
  onCursorCoordsChange: (coords: { x: number; y: number } | null) => void
  onAddComment: (draft: {
    type: 'pin' | 'box'
    x: number
    y: number
    x2?: number
    y2?: number
    text: string
  }) => Promise<PinComment | null>
  onUpdateCommentText: (commentId: string, text: string) => Promise<void>
  onUpdateCommentGeometry: (
    commentId: string,
    geom: { x: number; y: number; x2?: number; y2?: number }
  ) => Promise<void>
  onDeleteComment: (commentId: string) => Promise<void>
  onExportSlideForClipboard: () => Promise<void>
  onCopySingleComment: (commentId: string) => Promise<void>
  onShowToast: (message: string, kind?: 'info' | 'error') => void
}

function isCanvasTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (
    target.closest('.framepin-popover') ||
    target.closest('.framepin-marker') ||
    target.closest('.layer-ui__wrapper')
  ) {
    return false
  }
  return Boolean(target.closest('.excalidraw__canvas, canvas'))
}

function SlideCanvasInstance({
  projectDir,
  slide,
  previousThumbUrl,
  baseImage,
  initialUserElements,
  initialUserFiles,
  artboardTheme,
  onionSkinEnabled,
  touchPanOnly,
  pinModeEnabled,
  burnPinsOnExport,
  showXyCoords,
  fitRequestCount,
  viewport,
  highlightedCommentId,
  focusRequest,
  cursorCoords,
  onViewportChange,
  onStrokesChange,
  onCursorCoordsChange,
  onAddComment,
  onUpdateCommentText,
  onUpdateCommentGeometry,
  onDeleteComment,
  onExportSlideForClipboard,
  onCopySingleComment,
  onShowToast,
}: SlideCanvasInstanceProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<any>(null)
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 800 })
  const lastSavedSnapshotRef = useRef<string>(
    serializeStrokesSnapshot(initialUserElements, initialUserFiles)
  )
  const lastNonHandToolRef = useRef<any>({ type: 'freedraw' })
  const isTrackingChangesRef = useRef(false)
  const lastViewportRef = useRef<CanvasViewport>(viewport)
  const suppressNextContextMenuRef = useRef(false)
  const lastHandledFocusNonceRef = useRef<number>(0)

  const [draftBox, setDraftBox] = useState<DraftBoxRect | null>(null)
  const [popover, setPopover] = useState<PopoverSession | null>(null)
  const [hudBadge, setHudBadge] = useState<string | null>(null)
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showHud = useCallback((label: string) => {
    setHudBadge(label)
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current)
    hudTimerRef.current = setTimeout(() => {
      setHudBadge(null)
    }, 900)
  }, [])

  useEffect(() => {
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current)
    }
  }, [])

  const initialData = useMemo(() => {
    const built = buildRuntimeScene(
      slide,
      initialUserElements,
      initialUserFiles,
      baseImage,
      artboardTheme
    )
    const fit = computeFitViewport(
      containerSize.width,
      containerSize.height,
      slide.width,
      slide.height
    )
    return {
      elements: built.elements,
      files: built.files,
      appState: {
        ...built.appState,
        scrollX: fit.scrollX,
        scrollY: fit.scrollY,
        zoom: { value: fit.zoom as any },
      },
    }
    // Intentionally computed once per mounted SlideCanvasInstance key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Measure container size for Fit Frame, Popover clamping & SVG outer matte
  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return
    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height })
      }
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const applyViewport = useCallback(
    (next: CanvasViewport) => {
      const api = apiRef.current
      if (!api) return
      lastViewportRef.current = next
      onViewportChange(next)
      api.updateScene({
        appState: {
          scrollX: next.scrollX,
          scrollY: next.scrollY,
          zoom: { value: next.zoom as any },
        },
      })
    },
    [onViewportChange]
  )

  const applyFitToFrame = useCallback(() => {
    const el = wrapperRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const fit = computeFitViewport(rect.width, rect.height, slide.width, slide.height, 48)
    applyViewport(fit)
  }, [applyViewport, slide.height, slide.width])

  useEffect(() => {
    if (fitRequestCount > 0) {
      applyFitToFrame()
    }
  }, [applyFitToFrame, fitRequestCount])

  // Expose imperative CanvasController for Photoshop / TourBox hotkeys
  useEffect(() => {
    const zoomByFactor = (factor: number) => {
      const el = wrapperRef.current
      if (!el || !apiRef.current) return
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const next = computeZoomAroundCenter(
        lastViewportRef.current,
        rect.width,
        rect.height,
        factor
      )
      applyViewport(next)
      showHud(`Zoom ${Math.round(next.zoom * 100)}%`)
    }

    const triggerExcalidrawHistory = (kind: 'undo' | 'redo') => {
      const root = wrapperRef.current
      if (!root) return
      const selector =
        kind === 'undo'
          ? '.undo-button-container button, button[aria-label="Undo"]'
          : '.redo-button-container button, button[aria-label="Redo"]'
      const btn = root.querySelector<HTMLButtonElement>(selector)
      if (btn && !btn.disabled) {
        btn.click()
        showHud(kind === 'undo' ? 'Undo' : 'Redo')
      }
    }

    registerCanvasController({
      zoomIn: () => zoomByFactor(1.15),
      zoomOut: () => zoomByFactor(1 / 1.15),
      zoom100: () => {
        const el = wrapperRef.current
        if (!el || !apiRef.current) return
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        applyViewport({
          scrollX: (rect.width - slide.width) / 2,
          scrollY: (rect.height - slide.height) / 2,
          zoom: 1,
        })
        showHud('Zoom 100%')
      },
      fitFrame: () => {
        applyFitToFrame()
        showHud('Fit Frame')
      },
      stepBrushSize: (direction) => {
        const api = apiRef.current
        if (!api) return
        const curWidth = api.getAppState?.()?.currentItemStrokeWidth ?? 2
        const nextWidth = stepBrushSize(curWidth, direction)
        api.updateScene({
          appState: {
            currentItemStrokeWidth: nextWidth,
          },
        })
        showHud(`Brush: ${nextWidth}px`)
      },
      setTool: (tool) => {
        const api = apiRef.current
        if (!api) return
        if (tool !== 'hand') {
          lastNonHandToolRef.current = { type: tool }
        }
        api.setActiveTool({ type: tool })
        const labelMap = {
          freedraw: 'Tool: Brush',
          eraser: 'Tool: Eraser',
          selection: 'Tool: Select',
          hand: 'Tool: Hand',
        } as const
        showHud(labelMap[tool])
      },
      undo: () => triggerExcalidrawHistory('undo'),
      redo: () => triggerExcalidrawHistory('redo'),
    })

    return () => registerCanvasController(null)
  }, [applyFitToFrame, applyViewport, showHud, slide.height, slide.width])

  // Focus viewport on a specific comment when "Go" is clicked
  const applyFocusRequest = useCallback(
    (req: { slideId: string; commentId: string; nonce: number } | null) => {
      if (!req || req.slideId !== slide.id || req.nonce === lastHandledFocusNonceRef.current) {
        return false
      }
      const comment = slide.comments.find((c) => c.id === req.commentId)
      const el = wrapperRef.current
      if (!comment || !el || !apiRef.current) return false

      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false

      lastHandledFocusNonceRef.current = req.nonce
      const targetVp = computeFocusViewportForComment(
        comment,
        rect.width,
        rect.height,
        lastViewportRef.current.zoom,
        slide.width,
        slide.height
      )
      applyViewport(targetVp)
      return true
    },
    [applyViewport, slide.comments, slide.height, slide.id, slide.width]
  )

  useEffect(() => {
    applyFocusRequest(focusRequest)
  }, [applyFocusRequest, focusRequest])

  const effectiveExcalidrawTheme = !baseImage && artboardTheme === 'dark' ? 'dark' : 'light'

  // Live update Artboard Frame & Excalidraw viewBackgroundColor without remounting
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    const currentElements: readonly any[] = api.getSceneElementsIncludingDeleted?.() || []
    if (currentElements.length === 0) return

    const targetBg = baseImage ? 'transparent' : '#ffffff'
    const nextElements = currentElements.map((el) =>
      el.id === ARTBOARD_FRAME_ID ? { ...el, backgroundColor: targetBg } : el
    )
    api.updateScene({
      elements: nextElements,
      appState: {
        viewBackgroundColor: effectiveExcalidrawTheme === 'dark' ? '#ffffff' : '#111318',
      },
    })
  }, [baseImage, effectiveExcalidrawTheme])

  // Live update Background Dimmer element without remounting Excalidraw
  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    const currentElements: readonly any[] = api.getSceneElementsIncludingDeleted?.() || []
    if (currentElements.length === 0) return

    const withoutDimmer = currentElements.filter((el) => el.id !== BG_DIMMER_ELEMENT_ID)
    let nextElements = withoutDimmer

    if (slide.backgroundDim > 0) {
      const dimmer = createBgDimmerElement(slide.width, slide.height, slide.backgroundDim)
      const insertAfterIdx = withoutDimmer.findIndex((el) => el.id === BASE_IMAGE_ELEMENT_ID)
      const anchorIdx =
        insertAfterIdx !== -1
          ? insertAfterIdx + 1
          : Math.min(
              withoutDimmer.length,
              withoutDimmer.findIndex((el) => el.id === ARTBOARD_FRAME_ID) + 1
            )
      nextElements = [
        ...withoutDimmer.slice(0, anchorIdx),
        dimmer,
        ...withoutDimmer.slice(anchorIdx),
      ]
    }

    api.updateScene({ elements: nextElements })
  }, [slide.backgroundDim, slide.height, slide.width])

  // Capture-phase Right-Click Pin/Box + Pin Mode + Touch Palm Rejection
  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return

    const onContextMenuCapture = (e: MouseEvent) => {
      if (suppressNextContextMenuRef.current) {
        suppressNextContextMenuRef.current = false
        e.preventDefault()
        e.stopPropagation()
        return
      }
      // Always block browser context menu if right-clicking non-shift on canvas
      if (!e.shiftKey && isCanvasTarget(e.target)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onPointerDownCapture = (e: PointerEvent) => {
      if (!isCanvasTarget(e.target)) return

      const isRightClickPin = e.button === 2 && !e.shiftKey
      const isPinModePrimary =
        pinModeEnabled &&
        e.button === 0 &&
        !(touchPanOnly && e.pointerType === 'touch')

      if (isRightClickPin || isPinModePrimary) {
        if (isRightClickPin) {
          suppressNextContextMenuRef.current = true
        }
        e.preventDefault()
        e.stopPropagation()

        const rect = el.getBoundingClientRect()
        const vp = lastViewportRef.current
        const startClientX = e.clientX
        const startClientY = e.clientY
        const startScene = screenToArtboard(startClientX, startClientY, rect, vp)
        let cancelled = false
        let isDraggingBox = false

        const cleanupListeners = () => {
          window.removeEventListener('pointermove', onWindowMove, true)
          window.removeEventListener('pointerup', onWindowUp, true)
          window.removeEventListener('keydown', onEscapeKey, true)
        }

        const onEscapeKey = (keyEvt: KeyboardEvent) => {
          if (keyEvt.key === 'Escape') {
            cancelled = true
            setDraftBox(null)
            cleanupListeners()
          }
        }

        const onWindowMove = (moveEvt: PointerEvent) => {
          if (cancelled) return
          const dist = Math.hypot(
            moveEvt.clientX - startClientX,
            moveEvt.clientY - startClientY
          )
          if (dist >= 5) {
            isDraggingBox = true
            const curRect = el.getBoundingClientRect()
            const curScene = screenToArtboard(
              moveEvt.clientX,
              moveEvt.clientY,
              curRect,
              lastViewportRef.current
            )
            const box = normalizeBoxCoords(
              startScene.x,
              startScene.y,
              curScene.x,
              curScene.y,
              slide.width,
              slide.height
            )
            setDraftBox(box)
          }
        }

        const onWindowUp = (upEvt: PointerEvent) => {
          cleanupListeners()
          setDraftBox(null)
          if (cancelled) return

          const curRect = el.getBoundingClientRect()
          const curVp = lastViewportRef.current
          const endScene = screenToArtboard(upEvt.clientX, upEvt.clientY, curRect, curVp)
          const nextNum = slide.comments.length + 1

          if (isDraggingBox) {
            const box = normalizeBoxCoords(
              startScene.x,
              startScene.y,
              endScene.x,
              endScene.y,
              slide.width,
              slide.height
            )
            const anchor = artboardToScreen(box.x2, box.y2, curVp)
            setPopover({
              mode: 'create',
              number: nextNum,
              type: 'box',
              ...box,
              initialText: '',
              anchorLeft: anchor.left,
              anchorTop: anchor.top,
            })
          } else {
            const pt = normalizePinCoords(startScene.x, startScene.y, slide.width, slide.height)
            const anchor = artboardToScreen(pt.x, pt.y, curVp)
            setPopover({
              mode: 'create',
              number: nextNum,
              type: 'pin',
              ...pt,
              initialText: '',
              anchorLeft: anchor.left,
              anchorTop: anchor.top,
            })
          }
        }

        window.addEventListener('pointermove', onWindowMove, { capture: true })
        window.addEventListener('pointerup', onWindowUp, { capture: true })
        window.addEventListener('keydown', onEscapeKey, { capture: true })
        return
      }

      // Palm Rejection when not pinning: touch uses Hand tool, pen/mouse restores drawing tool
      if (!touchPanOnly || !apiRef.current) return
      const api = apiRef.current
      const appState = api.getAppState?.()
      const activeTool = appState?.activeTool

      if (e.pointerType === 'touch') {
        if (activeTool && activeTool.type !== 'hand') {
          lastNonHandToolRef.current = { type: activeTool.type }
          api.setActiveTool({ type: 'hand' })
        }
      } else if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
        if (activeTool?.type === 'hand' && lastNonHandToolRef.current?.type !== 'hand') {
          api.setActiveTool(lastNonHandToolRef.current)
        }
      }
    }

    el.addEventListener('contextmenu', onContextMenuCapture, { capture: true })
    el.addEventListener('pointerdown', onPointerDownCapture, { capture: true })
    return () => {
      el.removeEventListener('contextmenu', onContextMenuCapture, { capture: true })
      el.removeEventListener('pointerdown', onPointerDownCapture, { capture: true })
    }
  }, [pinModeEnabled, slide.comments.length, slide.height, slide.width, touchPanOnly])

  const syncViewport = useCallback(
    (scrollX: number, scrollY: number, zoomVal: number) => {
      const prev = lastViewportRef.current
      if (
        Math.abs(prev.scrollX - scrollX) < 0.01 &&
        Math.abs(prev.scrollY - scrollY) < 0.01 &&
        Math.abs(prev.zoom - zoomVal) < 0.0001
      ) {
        return
      }
      const next = { scrollX, scrollY, zoom: zoomVal }
      lastViewportRef.current = next
      onViewportChange(next)
    },
    [onViewportChange]
  )

  const handleChange = useCallback(
    (elements: readonly any[], appState: any, files: Record<string, any>) => {
      if (appState?.zoom?.value) {
        syncViewport(appState.scrollX ?? 0, appState.scrollY ?? 0, appState.zoom.value)
      }
      if (appState?.activeTool?.type && appState.activeTool.type !== 'hand') {
        lastNonHandToolRef.current = { type: appState.activeTool.type }
      }

      if (!isTrackingChangesRef.current) return

      const extracted = extractUserStrokes(elements, files)
      const snapshot = serializeStrokesSnapshot(extracted.elements, extracted.files)
      if (snapshot === lastSavedSnapshotRef.current) {
        return
      }
      lastSavedSnapshotRef.current = snapshot
      onStrokesChange(extracted.elements, extracted.files)
    },
    [onStrokesChange, syncViewport]
  )

  const handlePointerMoveForXY = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!showXyCoords || !wrapperRef.current) return
    const rect = wrapperRef.current.getBoundingClientRect()
    const pt = screenToArtboard(e.clientX, e.clientY, rect, lastViewportRef.current)
    onCursorCoordsChange(normalizePinCoords(pt.x, pt.y, slide.width, slide.height))
  }

  const handleEditComment = (comment: PinComment, anchorLeft: number, anchorTop: number) => {
    setPopover({
      mode: 'edit',
      commentId: comment.id,
      number: comment.number,
      type: comment.type,
      x: comment.x,
      y: comment.y,
      x2: comment.x2,
      y2: comment.y2,
      initialText: comment.text,
      anchorLeft,
      anchorTop,
    })
  }

  const handlePopoverCoordsOnly = async (draft: {
    type: 'pin' | 'box'
    x: number
    y: number
    x2?: number
    y2?: number
  }) => {
    await onExportSlideForClipboard()
    const imgPath = getSlideExportImagePath(projectDir, slide, burnPinsOnExport)
    const text = formatCoordsOnlyClipboard(draft, slide, imgPath)
    await writeText(text)
    setPopover(null)
    onShowToast('Exported & copied coordinates to clipboard')
  }

  const handlePopoverSave = async (text: string, copyAfter: boolean) => {
    if (!popover) return
    if (popover.mode === 'create') {
      const created = await onAddComment({
        type: popover.type,
        x: popover.x,
        y: popover.y,
        x2: popover.x2,
        y2: popover.y2,
        text,
      })
      setPopover(null)
      if (copyAfter && created) {
        await onCopySingleComment(created.id)
      }
    } else if (popover.commentId) {
      await onUpdateCommentText(popover.commentId, text)
      const cid = popover.commentId
      setPopover(null)
      if (copyAfter) {
        await onCopySingleComment(cid)
      }
    }
  }

  const frameOrigin = artboardToScreen(0, 0, viewport)
  const frameWidth = slide.width * viewport.zoom
  const frameHeight = slide.height * viewport.zoom
  const maskId = `artboard-matte-${slide.id}`

  return (
    <div
      ref={wrapperRef}
      onPointerMove={handlePointerMoveForXY}
      onPointerLeave={() => {
        if (showXyCoords) onCursorCoordsChange(null)
      }}
      className="flex-1 min-h-0 relative overflow-hidden canvas-touch-surface framepin-excalidraw-host"
    >
      <Excalidraw
        initialData={initialData}
        excalidrawAPI={(api) => {
          apiRef.current = api
          requestAnimationFrame(() => {
            if (!applyFocusRequest(focusRequest)) {
              applyFitToFrame()
            }
            setTimeout(() => {
              isTrackingChangesRef.current = true
            }, 60)
          })
        }}
        onChange={handleChange}
        onScrollChange={(scrollX, scrollY, zoom) => {
          syncViewport(scrollX, scrollY, zoom.value)
        }}
        theme={effectiveExcalidrawTheme}
        aiEnabled={false}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            saveAsImage: false,
            export: false,
            toggleTheme: false,
            changeViewBackgroundColor: false,
            clearCanvas: false,
          },
        }}
      />

      {/* Onion Skin Overlay (20% previous slide aligned to artboard) */}
      {onionSkinEnabled && previousThumbUrl && (
        <img
          src={previousThumbUrl}
          alt=""
          draggable={false}
          style={{
            left: `${frameOrigin.left}px`,
            top: `${frameOrigin.top}px`,
            width: `${frameWidth}px`,
            height: `${frameHeight}px`,
          }}
          className="absolute pointer-events-none opacity-20 object-fill z-10"
        />
      )}

      {/* Darkened Outer Matte + Crisp Artboard Frame Border */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none z-10"
        width={containerSize.width}
        height={containerSize.height}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            <rect
              x={frameOrigin.left}
              y={frameOrigin.top}
              width={Math.max(0, frameWidth)}
              height={Math.max(0, frameHeight)}
              fill="black"
            />
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(9, 11, 16, 0.72)"
          mask={`url(#${maskId})`}
        />
        <rect
          x={frameOrigin.left}
          y={frameOrigin.top}
          width={Math.max(0, frameWidth)}
          height={Math.max(0, frameHeight)}
          fill="none"
          stroke="rgba(148, 163, 184, 0.45)"
          strokeWidth={1}
        />
      </svg>

      {/* Artboard Resolution Label */}
      <div
        style={{
          left: `${Math.max(8, frameOrigin.left)}px`,
          top: `${Math.max(8, frameOrigin.top - 22)}px`,
        }}
        className="absolute pointer-events-none z-10 px-1.5 py-0.5 rounded bg-black/70 border border-white/10 text-[10px] font-mono text-slate-300"
      >
        {slide.title} · {slide.width}×{slide.height}
      </div>

      {/* Synced Pin & Bounding Box Overlay */}
      <PinOverlay
        slide={slide}
        viewport={viewport}
        highlightedCommentId={highlightedCommentId}
        draftBox={draftBox}
        wrapperRef={wrapperRef}
        onUpdateGeometry={(commentId, geom) => void onUpdateCommentGeometry(commentId, geom)}
        onEditComment={handleEditComment}
      />

      {/* Inline Pin/Box Comment Popover */}
      {popover && (
        <PinPopover
          popover={popover}
          slide={slide}
          containerWidth={containerSize.width}
          containerHeight={containerSize.height}
          onCancel={() => setPopover(null)}
          onCoordsOnly={(draft) => void handlePopoverCoordsOnly(draft)}
          onSave={(text, copyAfter) => void handlePopoverSave(text, copyAfter)}
          onDelete={(commentId) => {
            setPopover(null)
            void onDeleteComment(commentId)
          }}
        />
      )}

      {/* Live XY Coordinate Readout */}
      {showXyCoords && cursorCoords && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-30 px-2 py-1 rounded bg-black/80 border border-white/15 text-[11px] font-mono text-emerald-300 shadow">
          {formatCommentCoords(
            { type: 'pin', x: cursorCoords.x, y: cursorCoords.y },
            slide.width,
            slide.height
          )}
        </div>
      )}

      {/* Brief Hotkey / Dial HUD Feedback Pill */}
      {hudBadge && (
        <div className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/85 border border-white/15 text-xs font-mono font-semibold text-white shadow-lg">
          {hudBadge}
        </div>
      )}
    </div>
  )
}

export function CanvasStage() {
  const {
    activeProject,
    session,
    activeSlideId,
    baseImages,
    thumbnails,
    activeUserElements,
    activeUserFiles,
    sceneLoadNonce,
    config,
    viewport,
    fitRequestCount,
    pinModeEnabled,
    isDraggingExternalFiles,
    highlightedCommentId,
    focusRequest,
    cursorArtboardCoords,
    setViewport,
    updateActiveSlideStrokes,
    setCursorArtboardCoords,
    addBlankSlide,
    pasteSlideFromClipboard,
    addComment,
    updateCommentText,
    updateCommentGeometry,
    deleteComment,
    exportSlideForClipboard,
    copySingleCommentToClipboard,
    showToast,
  } = useFramePinStore()

  const slides = session?.slides ?? []
  const activeIndex = slides.findIndex((s) => s.id === activeSlideId)
  const activeSlide = activeIndex >= 0 ? slides[activeIndex] : null
  const previousSlide = activeIndex > 0 ? slides[activeIndex - 1] : null
  const activeBaseImage = activeSlide ? baseImages[activeSlide.id] || null : null

  if (!activeSlide || !activeProject) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 relative">
        <div className="max-w-md w-full rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-6 text-center space-y-4 shadow-xl">
          <div className="w-11 h-11 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center mx-auto text-red-400">
            <ImagePlus size={22} />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--app-text)]">
              Start Your Storyboard
            </h2>
            <p className="text-xs text-[var(--app-text-muted)] leading-relaxed">
              Create a blank artboard, paste a screenshot with{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--app-surface)] border border-[var(--app-border)] font-mono text-[10px]">
                Ctrl+Shift+V
              </kbd>
              , or drag &amp; drop PNG/JPG/WebP renders from Windows Explorer.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void addBlankSlide(1920, 1080)}
              className="h-8 px-3 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Plus size={14} />
              <span>Blank 16:9</span>
            </button>
            <button
              type="button"
              onClick={() => void pasteSlideFromClipboard()}
              className="h-8 px-3 rounded-md bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-xs font-medium text-[var(--app-text)] flex items-center gap-1.5 transition-colors"
            >
              <ClipboardPaste size={14} className="text-emerald-400" />
              <span>Paste Slide</span>
            </button>
          </div>
        </div>

        {isDraggingExternalFiles && (
          <div className="absolute inset-4 rounded-xl border-2 border-dashed border-blue-400 bg-blue-500/10 flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2.5 rounded-lg bg-[var(--app-panel)] border border-blue-400/50 text-xs font-medium text-blue-200 shadow-lg">
              Drop images anywhere to import as slides
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <SlideCanvasInstance
      key={`${activeSlide.id}:${activeBaseImage?.version ?? 0}:${sceneLoadNonce}`}
      projectDir={activeProject.path}
      slide={activeSlide}
      previousThumbUrl={previousSlide ? thumbnails[previousSlide.id] : undefined}
      baseImage={activeBaseImage}
      initialUserElements={activeUserElements}
      initialUserFiles={activeUserFiles}
      artboardTheme={config.canvas.artboardTheme}
      onionSkinEnabled={config.canvas.onionSkinEnabled}
      touchPanOnly={config.canvas.touchPanOnly}
      pinModeEnabled={pinModeEnabled}
      burnPinsOnExport={config.burnPinsOnExport}
      showXyCoords={config.showXyCoords}
      fitRequestCount={fitRequestCount}
      viewport={viewport}
      highlightedCommentId={highlightedCommentId}
      focusRequest={focusRequest}
      cursorCoords={cursorArtboardCoords}
      onViewportChange={setViewport}
      onStrokesChange={updateActiveSlideStrokes}
      onCursorCoordsChange={setCursorArtboardCoords}
      onAddComment={(draft) => addComment(activeSlide.id, draft)}
      onUpdateCommentText={(cid, text) => updateCommentText(activeSlide.id, cid, text)}
      onUpdateCommentGeometry={(cid, geom) => updateCommentGeometry(activeSlide.id, cid, geom)}
      onDeleteComment={(cid) => deleteComment(activeSlide.id, cid)}
      onExportSlideForClipboard={() => exportSlideForClipboard(activeSlide.id)}
      onCopySingleComment={(cid) => copySingleCommentToClipboard(activeSlide.id, cid)}
      onShowToast={showToast}
    />
  )
}
