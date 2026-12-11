import {
  ChevronRight,
  Layers,
  PanelLeft,
  PanelRight,
  PanelRightClose,
} from 'lucide-react'
import type { DockSide } from '../types'

interface PanelHeaderProps {
  title: string
  badge?: string | number
  currentDock: DockSide
  isStacked: boolean
  otherSide: DockSide
  onMoveSide: (side: DockSide) => void
  onStackWithOther: () => void
  onCollapse: () => void
  extraActions?: React.ReactNode
}

export function PanelHeader({
  title,
  badge,
  currentDock,
  isStacked,
  otherSide,
  onMoveSide,
  onStackWithOther,
  onCollapse,
  extraActions,
}: PanelHeaderProps) {
  return (
    <div className="flex items-center justify-between px-2.5 h-9 border-b border-[var(--app-border)] bg-[var(--app-panel-strong)] select-none shrink-0">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-xs font-semibold tracking-wide uppercase text-[var(--app-text)] truncate">
          {title}
        </span>
        {badge !== undefined && (
          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-[var(--app-surface)] text-[var(--app-text-muted)] border border-[var(--app-border)]">
            {badge}
          </span>
        )}
      </div>

      <div className="flex items-center gap-0.5">
        {extraActions}

        <button
          type="button"
          onClick={() => onMoveSide(currentDock === 'left' ? 'right' : 'left')}
          title={`Move panel to ${currentDock === 'left' ? 'Right' : 'Left'}`}
          className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors"
        >
          {currentDock === 'left' ? <PanelRight size={13} /> : <PanelLeft size={13} />}
        </button>

        {!isStacked && (
          <button
            type="button"
            onClick={onStackWithOther}
            title={`Stack with panel on ${otherSide === 'left' ? 'Left' : 'Right'}`}
            className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors"
          >
            <Layers size={13} />
          </button>
        )}

        <button
          type="button"
          onClick={onCollapse}
          title="Collapse panel"
          className="p-1 rounded text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] transition-colors"
        >
          {currentDock === 'left' ? (
            <PanelRightClose size={13} className="rotate-180" />
          ) : (
            <ChevronRight size={13} />
          )}
        </button>
      </div>
    </div>
  )
}
