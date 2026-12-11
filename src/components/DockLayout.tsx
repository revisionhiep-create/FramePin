import { useRef, useState } from 'react'
import { MessageSquare, Images } from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import type { DockSide } from '../types'

interface DockLayoutProps {
  slidesPanel: React.ReactNode
  commentsPanel: React.ReactNode
  centerCanvas: React.ReactNode
}

type PanelId = 'slides' | 'comments'

export function DockLayout({
  slidesPanel,
  commentsPanel,
  centerCanvas,
}: DockLayoutProps) {
  const {
    config,
    session,
    setDockWidth,
    setStackSplitRatio,
    togglePanelCollapsed,
  } = useFramePinStore()

  const { layout } = config
  const [resizingSide, setResizingSide] = useState<DockSide | null>(null)
  const stackContainerRef = useRef<HTMLDivElement>(null)

  const slidesCount = session?.slides.length ?? 0
  const commentsCount =
    session?.slides.reduce((acc, s) => acc + s.comments.length, 0) ?? 0

  const leftPanels: PanelId[] = []
  const rightPanels: PanelId[] = []
  if (layout.slidesDock === 'left') leftPanels.push('slides')
  else rightPanels.push('slides')
  if (layout.commentsDock === 'left') leftPanels.push('comments')
  else rightPanels.push('comments')

  const isCollapsed = (id: PanelId) =>
    id === 'slides' ? layout.slidesCollapsed : layout.commentsCollapsed

  const startHorizontalResize = (side: DockSide, startEvent: React.PointerEvent) => {
    startEvent.preventDefault()
    setResizingSide(side)
    const startX = startEvent.clientX
    const startWidth = side === 'left' ? layout.leftWidth : layout.rightWidth

    const onMove = (e: PointerEvent) => {
      const delta = side === 'left' ? e.clientX - startX : startX - e.clientX
      setDockWidth(side, startWidth + delta)
    }
    const onUp = () => {
      setResizingSide(null)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startStackResize = (startEvent: React.PointerEvent) => {
    startEvent.preventDefault()
    const container = stackContainerRef.current
    if (!container) return

    const onMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect()
      if (rect.height <= 0) return
      const ratio = (e.clientY - rect.top) / rect.height
      setStackSplitRatio(ratio)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const renderPanelNode = (id: PanelId) =>
    id === 'slides' ? slidesPanel : commentsPanel

  const renderCollapsedStrip = (side: DockSide, collapsedIds: PanelId[]) => {
    if (collapsedIds.length === 0) return null
    return (
      <div
        className={`w-8 bg-[var(--app-panel)] flex flex-col items-center py-2 gap-2 shrink-0 ${
          side === 'left'
            ? 'border-r border-[var(--app-border)]'
            : 'border-l border-[var(--app-border)]'
        }`}
      >
        {collapsedIds.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => togglePanelCollapsed(id)}
            title={`Expand ${id === 'slides' ? 'Slides' : 'Comments'} panel`}
            className="w-6 py-2.5 rounded flex flex-col items-center gap-1.5 text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors"
          >
            {id === 'slides' ? <Images size={14} /> : <MessageSquare size={14} />}
            <span className="text-[10px] font-semibold [writing-mode:vertical-rl] rotate-180 tracking-wider uppercase">
              {id === 'slides' ? `Slides (${slidesCount})` : `Notes (${commentsCount})`}
            </span>
          </button>
        ))}
      </div>
    )
  }

  const renderSideDock = (side: DockSide, panelIds: PanelId[]) => {
    if (panelIds.length === 0) return null

    const expandedIds = panelIds.filter((id) => !isCollapsed(id))
    const collapsedIds = panelIds.filter((id) => isCollapsed(id))
    const width = side === 'left' ? layout.leftWidth : layout.rightWidth

    return (
      <div className="flex h-full shrink-0">
        {side === 'left' && renderCollapsedStrip('left', collapsedIds)}

        {expandedIds.length > 0 && (
          <div
            style={{ width }}
            className={`relative flex flex-col h-full bg-[var(--app-panel)] shrink-0 ${
              side === 'left'
                ? 'border-r border-[var(--app-border)]'
                : 'border-l border-[var(--app-border)]'
            }`}
          >
            {expandedIds.length === 1 ? (
              <div className="flex-1 min-h-0 flex flex-col">
                {renderPanelNode(expandedIds[0])}
              </div>
            ) : (
              <div
                ref={stackContainerRef}
                className="flex-1 min-h-0 flex flex-col"
              >
                <div
                  style={{ height: `${layout.stackSplitRatio * 100}%` }}
                  className="min-h-[120px] flex flex-col overflow-hidden"
                >
                  {renderPanelNode(expandedIds[0])}
                </div>

                <div
                  onPointerDown={startStackResize}
                  className="h-1.5 bg-[var(--app-border)] hover:bg-blue-500/70 cursor-row-resize shrink-0 transition-colors"
                  title="Drag to resize stacked panels"
                />

                <div className="flex-1 min-h-[120px] flex flex-col overflow-hidden">
                  {renderPanelNode(expandedIds[1])}
                </div>
              </div>
            )}

            {/* Horizontal resize handle */}
            <div
              onPointerDown={(e) => startHorizontalResize(side, e)}
              className={`absolute top-0 bottom-0 w-1.5 cursor-col-resize z-30 transition-colors ${
                side === 'left' ? '-right-0.5' : '-left-0.5'
              } ${resizingSide === side ? 'bg-blue-500/80' : 'hover:bg-blue-500/60'}`}
              title="Drag to resize panel"
            />
          </div>
        )}

        {side === 'right' && renderCollapsedStrip('right', collapsedIds)}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {renderSideDock('left', leftPanels)}
      <main className="flex-1 min-w-0 min-h-0 relative flex flex-col bg-[#0e1015]">
        {centerCanvas}
      </main>
      {renderSideDock('right', rightPanels)}
    </div>
  )
}
