export interface CanvasController {
  zoomIn: () => void
  zoomOut: () => void
  zoom100: () => void
  fitFrame: () => void
  stepBrushSize: (direction: -1 | 1) => void
  setTool: (tool: 'freedraw' | 'eraser' | 'selection' | 'hand') => void
  undo: () => void
  redo: () => void
}

let activeController: CanvasController | null = null
let modalRecording = false

export function registerCanvasController(controller: CanvasController | null): void {
  activeController = controller
}

export function getCanvasController(): CanvasController | null {
  return activeController
}

export function setHotkeyModalRecording(recording: boolean): void {
  modalRecording = recording
}

export function isHotkeyModalRecording(): boolean {
  return modalRecording
}
