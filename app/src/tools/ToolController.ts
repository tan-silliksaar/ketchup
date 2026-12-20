/**
 * ToolController — owns pointer event routing and esc handling.
 *
 * One active tool at a time. Camera controls (middle-drag orbit, right-drag
 * pan, wheel dolly) are NOT a tool — they're always live and handled by
 * OrbitControls separately.
 */

import type { Tool } from './types'
import { SelectTool } from './SelectTool'
import type { OnSelect } from './SelectTool'
import type { Scene as WasmScene } from '../wasm/loader'

/** Callback invoked when the active tool name changes */
export type ToolChangeListener = (toolName: string) => void

export class ToolController {
  private _activeTool: Tool
  /** The model tool parked while Orbit, Pan, or Zoom borrows the camera. */
  private _suspended: Tool | null = null
  private _listeners: ToolChangeListener[] = []
  private _wasmScene: WasmScene
  private _onSelect: OnSelect

  constructor(wasmScene: WasmScene, onSelect: OnSelect) {
    this._wasmScene = wasmScene
    this._onSelect = onSelect
    this._activeTool = new SelectTool(wasmScene, onSelect)
  }


  get activeTool(): Tool {
    return this._activeTool
  }

  get activeToolName(): string {
    return this._activeTool.name
  }

  get suspendedTool(): Tool | null {
    return this._suspended
  }

  setTool(tool: Tool): void {
    this.discardSuspended()
    this._activeTool.cancel()
    this._activeTool = tool
    // Let a tool draw its at-rest overlay AFTER the outgoing tool's cancel()
    // has cleared the shared preview group — otherwise the outgoing cancel
    // wipes anything the incoming tool set up in its constructor. Only the
    // Scale tool's always-on grip gizmo needs this today; feature-detected so
    // every other tool is unaffected.
    if ('activate' in tool && typeof (tool as { activate?: unknown }).activate === 'function') {
      (tool as { activate(): void }).activate()
    }
    this._notifyListeners()
  }

  resetToSelect(): void {
    this.setTool(new SelectTool(this._wasmScene, this._onSelect))
  }

  /** Park the current model tool without cancelling it, and put Select
   *  under the camera. Returns false when there is nothing to park. */
  parkForView(): boolean {
    if (this._suspended !== null) {
      if (this._activeTool.name !== 'Select') {
        this._activeTool.cancel()
        this._activeTool = new SelectTool(this._wasmScene, this._onSelect)
        this._notifyListeners()
      }
      return true
    }
    if (this._activeTool.name === 'Select') return false
    this._suspended = this._activeTool
    this._suspended.park?.()
    this._activeTool = new SelectTool(this._wasmScene, this._onSelect)
    this._notifyListeners()
    return true
  }

  /** Restore the parked tool when `name` is that tool. */
  resumeIfSuspended(name: string): boolean {
    if (this._suspended === null || this._suspended.name !== name) return false
    const tool = this._suspended
    this._suspended = null
    this._activeTool.cancel()
    this._activeTool = tool
    if ('activate' in tool && typeof (tool as { activate?: unknown }).activate === 'function') {
      (tool as { activate(): void }).activate()
    }
    this._notifyListeners()
    return true
  }

  /** Drop a parked tool, cancelling its unfinished gesture. */
  discardSuspended(): void {
    if (this._suspended === null) return
    this._suspended.cancel()
    this._suspended = null
  }

  onToolChange(listener: ToolChangeListener): () => void {
    this._listeners.push(listener)
    return () => {
      this._listeners = this._listeners.filter((l) => l !== listener)
    }
  }

  private _notifyListeners(): void {
    for (const l of this._listeners) {
      l(this._activeTool.name)
    }
  }
}
