import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { TopBar } from './components/TopBar'
import { DockLayout } from './components/DockLayout'
import { SlidesGallery } from './components/SlidesGallery'
import { CommentsPanel } from './components/CommentsPanel'
import { CanvasStage } from './components/CanvasStage'
import { HotkeysModal } from './components/HotkeysModal'
import { useFramePinStore } from './store/useFramePinStore'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { promptForName } from './lib/namePrompt'
import './index.css'

export function App() {
  const {
    initApp,
    activeProject,
    toast,
    clearToast,
    setIsDraggingExternalFiles,
    importImagePaths,
    handleFileSystemEvent,
    flushActiveSlide,
    createProject,
    linkProjectFolder,
    requestFitFrame,
  } = useFramePinStore()

  useKeyboardShortcuts()

  useEffect(() => {
    void initApp()
  }, [initApp])

  // Watch external file changes in active project directory
  useEffect(() => {
    if (!activeProject) return

    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    const pendingPaths = new Set<string>()

    const unlistenPromise = listen<string>('file-system-change', (event) => {
      if (typeof event.payload === 'string') {
        pendingPaths.add(event.payload)
      }
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        const paths = Array.from(pendingPaths)
        pendingPaths.clear()
        for (const p of paths) {
          void handleFileSystemEvent(p)
        }
      }, 280)
    })

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      void unlistenPromise.then((fn) => fn())
    }
  }, [activeProject, handleFileSystemEvent])

  // Handle native OS drag-and-drop image files from Windows Explorer
  useEffect(() => {
    const unlistenPromise = getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload
      if (payload.type === 'enter' || payload.type === 'over') {
        setIsDraggingExternalFiles(true)
      } else if (payload.type === 'leave') {
        setIsDraggingExternalFiles(false)
      } else if (payload.type === 'drop') {
        setIsDraggingExternalFiles(false)
        if (payload.paths && payload.paths.length > 0) {
          void importImagePaths(payload.paths)
        }
      }
    })

    return () => {
      void unlistenPromise.then((fn) => fn())
    }
  }, [importImagePaths, setIsDraggingExternalFiles])

  // Handle native menu bar events if visible
  useEffect(() => {
    const unlistenPromise = listen<{ command: string; data?: { directory?: string } }>(
      'menu-command',
      async (event) => {
        const { command, data } = event.payload
        if (command.startsWith('recent_dir_')) {
          if (data?.directory) {
            await useFramePinStore.getState().openProject(data.directory)
          }
          return
        }

        switch (command) {
          case 'open_directory':
            await linkProjectFolder()
            break
          case 'new_file':
            await useFramePinStore.getState().addBlankSlide(1920, 1080)
            break
          case 'new_folder': {
            const name = await promptForName({
              title: 'New Project Name',
              defaultValue: 'Storyboard',
              confirmLabel: 'Create',
            })
            if (name) await createProject(name)
            break
          }
          case 'save':
            await flushActiveSlide()
            break
          case 'reset_zoom':
            requestFitFrame()
            break
          case 'quit':
          case 'close_window':
            await getCurrentWindow().close()
            break
          case 'minimize':
            await getCurrentWindow().minimize()
            break
          case 'fullscreen': {
            const win = getCurrentWindow()
            await win.setFullscreen(!(await win.isFullscreen()))
            break
          }
          default:
            break
        }
      }
    )

    return () => {
      void unlistenPromise.then((fn) => fn())
    }
  }, [createProject, flushActiveSlide, linkProjectFolder, requestFitFrame])

  // Flush dirty strokes/session cleanly before closing window
  useEffect(() => {
    const unlistenPromise = listen('check-unsaved-before-close', async () => {
      try {
        await flushActiveSlide()
      } finally {
        await invoke('force_close_app')
      }
    })

    return () => {
      void unlistenPromise.then((fn) => fn())
    }
  }, [flushActiveSlide])

  return (
    <div className="app-shell h-screen w-screen flex flex-col overflow-hidden">
      <TopBar />

      <DockLayout
        slidesPanel={<SlidesGallery />}
        commentsPanel={<CommentsPanel />}
        centerCanvas={<CanvasStage />}
      />

      <HotkeysModal />

      {toast && (
        <div
          onClick={clearToast}
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] px-3.5 py-2 rounded-lg text-xs font-medium shadow-xl border cursor-pointer transition-all ${
            toast.kind === 'error'
              ? 'bg-red-950/95 border-red-500/60 text-red-200'
              : 'bg-[var(--app-panel-strong)] border-[var(--app-border-strong)] text-[var(--app-text)]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  )
}

export default App
