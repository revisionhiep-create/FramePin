import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  FolderOpen,
  FolderPlus,
  Hand,
  Keyboard,
  Layers,
  Maximize2,
  Moon,
  Pin,
  PinOff,
  Plus,
  Sun,
  Crosshair,
} from 'lucide-react'
import { useFramePinStore } from '../store/useFramePinStore'
import { pathsEqual } from '../lib/session'
import { promptForName } from '../lib/namePrompt'

export function TopBar() {
  const {
    projects,
    activeProject,
    session,
    activeSlideId,
    config,
    pinModeEnabled,
    openProject,
    createProject,
    linkProjectFolder,
    openProjectInExplorer,
    toggleOnionSkin,
    setSlideBackgroundDim,
    setArtboardTheme,
    requestFitFrame,
    togglePinMode,
    toggleTouchPanOnly,
    toggleAlwaysOnTop,
    setHotkeysModalOpen,
  } = useFramePinStore()

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const activeSlide = session?.slides.find((s) => s.id === activeSlideId) || null
  const bgDim = activeSlide?.backgroundDim ?? 0

  useEffect(() => {
    if (!menuOpen) return
    const handleOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [menuOpen])

  const handleNewProject = async () => {
    setMenuOpen(false)
    const name = await promptForName({
      title: 'New Project Name',
      defaultValue: 'Storyboard',
      confirmLabel: 'Create Project',
    })
    if (name) {
      await createProject(name)
    }
  }

  return (
    <header className="h-10 px-2.5 flex items-center justify-between gap-2 bg-[var(--app-panel)] border-b border-[var(--app-border)] select-none shrink-0 z-40">
      {/* Left: Brand & Project Switcher */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1.5 pr-1">
          <div className="w-5 h-5 rounded bg-red-500/90 flex items-center justify-center text-[11px] font-bold text-white shadow-sm">
            F
          </div>
          <span className="text-xs font-semibold tracking-tight text-[var(--app-text)] hidden sm:inline">
            FramePin
          </span>
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] border border-[var(--app-border)] text-xs text-[var(--app-text)] max-w-[260px] transition-colors"
            title={activeProject?.path || 'Select project'}
          >
            <span className="truncate font-medium">
              {activeProject?.name || 'Loading...'}
            </span>
            {activeProject?.isLinked && (
              <span className="px-1 py-0.2 text-[9px] font-semibold uppercase rounded bg-blue-500/20 text-blue-300 border border-blue-500/30 shrink-0">
                Linked
              </span>
            )}
            <ChevronDown size={13} className="text-[var(--app-text-muted)] shrink-0" />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-8 w-72 rounded-lg bg-[var(--app-panel)] border border-[var(--app-border-strong)] shadow-xl py-1 z-50">
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--app-text-subtle)]">
                Projects
              </div>
              <div className="max-h-60 overflow-y-auto custom-scrollbar">
                {projects.map((proj) => {
                  const isActive = pathsEqual(proj.path, activeProject?.path)
                  return (
                    <button
                      key={proj.path}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false)
                        void openProject(proj.path)
                      }}
                      className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-[var(--app-accent-soft)] text-blue-300'
                          : 'text-[var(--app-text)] hover:bg-[var(--app-surface-hover)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{proj.name}</div>
                        <div className="text-[10px] text-[var(--app-text-subtle)] truncate">
                          {proj.path}
                        </div>
                      </div>
                      {proj.isLinked && (
                        <span className="px-1.5 py-0.5 text-[9px] rounded bg-blue-500/15 text-blue-300 shrink-0">
                          Linked
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="my-1 border-t border-[var(--app-border)]" />

              <button
                type="button"
                onClick={handleNewProject}
                className="w-full px-2.5 py-1.5 text-left flex items-center gap-2 text-xs text-[var(--app-text)] hover:bg-[var(--app-surface-hover)]"
              >
                <Plus size={13} className="text-blue-400" />
                <span>New Project...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  void linkProjectFolder()
                }}
                className="w-full px-2.5 py-1.5 text-left flex items-center gap-2 text-xs text-[var(--app-text)] hover:bg-[var(--app-surface-hover)]"
              >
                <FolderPlus size={13} className="text-emerald-400" />
                <span>Link Folder...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  void openProjectInExplorer()
                }}
                disabled={!activeProject}
                className="w-full px-2.5 py-1.5 text-left flex items-center gap-2 text-xs text-[var(--app-text)] hover:bg-[var(--app-surface-hover)] disabled:opacity-40"
              >
                <FolderOpen size={13} className="text-amber-400" />
                <span>Open Folder in Explorer</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Canvas & Tablet Quick Toggles */}
      <div className="flex items-center gap-1.5">
        {/* Onion Skin */}
        <button
          type="button"
          onClick={toggleOnionSkin}
          title="Onion Skin (20% previous slide overlay)"
          className={`flex items-center gap-1 h-7 px-2 rounded text-xs border transition-colors ${
            config.canvas.onionSkinEnabled
              ? 'bg-[var(--app-accent-soft)] border-blue-500/50 text-blue-300'
              : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
          }`}
        >
          <Layers size={13} />
          <span className="hidden md:inline">Onion Skin</span>
        </button>

        {/* Background Dimmer */}
        <div
          className={`flex items-center gap-1.5 h-7 px-2 rounded bg-[var(--app-surface)] border border-[var(--app-border)] ${
            !activeSlide ? 'opacity-40 pointer-events-none' : ''
          }`}
          title="Dim base image so strokes & pins stand out (0–80%)"
        >
          <span className="text-[11px] text-[var(--app-text-muted)] whitespace-nowrap">
            Dim {bgDim}%
          </span>
          <input
            type="range"
            min={0}
            max={80}
            step={5}
            value={bgDim}
            disabled={!activeSlide}
            onChange={(e) => {
              if (activeSlide) {
                void setSlideBackgroundDim(activeSlide.id, Number(e.target.value))
              }
            }}
            className="w-16 accent-blue-500 cursor-pointer"
          />
        </div>

        {/* Light / Dark Artboard Toggle */}
        <button
          type="button"
          onClick={() =>
            setArtboardTheme(config.canvas.artboardTheme === 'light' ? 'dark' : 'light')
          }
          title={
            config.canvas.artboardTheme === 'dark'
              ? 'Blank slide view: Dark (visual only; exports white for AI)'
              : 'Blank slide view: Light'
          }
          className="flex items-center gap-1 h-7 px-2 rounded text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] transition-colors"
        >
          {config.canvas.artboardTheme === 'light' ? <Sun size={13} /> : <Moon size={13} />}
        </button>

        {/* Fit Frame */}
        <button
          type="button"
          onClick={requestFitFrame}
          disabled={!activeSlide}
          title="Reset View / Fit Frame (Ctrl+0)"
          className="flex items-center gap-1 h-7 px-2 rounded text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] disabled:opacity-40 transition-colors"
        >
          <Maximize2 size={13} />
          <span className="hidden lg:inline">Fit Frame</span>
        </button>

        {/* Tablet Pin/Box Mode */}
        <button
          type="button"
          onClick={togglePinMode}
          title="Pin/Box Mode (for pen tablets without right-click)"
          className={`flex items-center gap-1 h-7 px-2 rounded text-xs border transition-colors ${
            pinModeEnabled
              ? 'bg-red-500/20 border-red-500/60 text-red-300'
              : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
          }`}
        >
          <Crosshair size={13} />
          <span className="hidden xl:inline">Pin Mode</span>
        </button>

        {/* Touch = Pan Palm Rejection */}
        <button
          type="button"
          onClick={toggleTouchPanOnly}
          title="Touch = Pan/Zoom only (palm rejection for screen tablets; stylus still draws)"
          className={`flex items-center gap-1 h-7 px-2 rounded text-xs border transition-colors ${
            config.canvas.touchPanOnly
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
              : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
          }`}
        >
          <Hand size={13} />
          <span className="hidden xl:inline">Palm Reject</span>
        </button>

        {/* Hotkeys & TourBox Setup */}
        <button
          type="button"
          onClick={() => setHotkeysModalOpen(true)}
          title="Hotkeys & TourBox Setup"
          className="flex items-center gap-1 h-7 px-2 rounded text-xs bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)] transition-colors cursor-pointer"
        >
          <Keyboard size={13} />
          <span className="hidden xl:inline">Hotkeys</span>
        </button>

        {/* Always on Top */}
        <button
          type="button"
          onClick={() => void toggleAlwaysOnTop()}
          title={config.alwaysOnTop ? 'Always on Top: ON' : 'Always on Top: OFF'}
          className={`flex items-center gap-1 h-7 px-2 rounded text-xs border transition-colors ${
            config.alwaysOnTop
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
              : 'bg-[var(--app-surface)] border-[var(--app-border)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
          }`}
        >
          {config.alwaysOnTop ? <Pin size={13} /> : <PinOff size={13} />}
        </button>
      </div>
    </header>
  )
}
