/**
 * Mid-gesture tool shortcuts: pressing the active tool's shortcut again
 * starts that tool over (Esc then the same key), and another tool's
 * shortcut switches to that tool. Drawing tools keep the whole keyboard
 * while a chain or shape is anchored, so those shortcuts would otherwise
 * never reach the keymap. Orbit, Pan, and Zoom borrow the view without
 * cancelling the parked drawing; that tool's shortcut then resumes it.
 *
 * A typed measurement still owns its keys: a digit always starts or
 * continues the entry, and once something is in the buffer a unit letter
 * such as `c` (centimetres, also Circle) stays with the tool.
 */

import { isLengthInputKey } from '../tools/moveInput'
import { toolActionFor } from '../tools/toolActions'

/** Digits and the signs that open a measurement never restart a tool.
 *  Rectangle's `2` is both a shortcut and a typed dimension. */
export function shortcutStartsMeasurement(key: string): boolean {
  return (key >= '0' && key <= '9') || key === '.' || key === '-'
}

/** While a measurement is under way, grammar keys stay with the tool. */
export function shortcutContinuesMeasurement(key: string): boolean {
  if (shortcutStartsMeasurement(key)) return true
  if (isLengthInputKey(key)) return true
  // Polygon side-count `8s`, Scale/array `x` `*` `/`, rectangle `W,D`.
  return key === 's' || key === 'S' || key === 'x' || key === 'X' || key === ',' || key === '*' || key === '/'
}

/** True when `commandId` opens `activeToolName` and `key` is not needed
 *  for a typed measurement. */
export function sameToolShortcutRestarts(opts: {
  commandId: string | undefined
  activeToolName: string | undefined
  key: string
  typedEntryOpen: boolean
}): boolean {
  if (opts.commandId === undefined || opts.activeToolName === undefined) return false
  const action = toolActionFor(opts.commandId)
  if (action === undefined || action.tool !== opts.activeToolName) return false
  if (shortcutStartsMeasurement(opts.key)) return false
  if (opts.typedEntryOpen && shortcutContinuesMeasurement(opts.key)) return false
  return true
}

/** True when a capturing tool should let `key` reach the keymap: its own
 *  shortcut (restart), or another tool's shortcut (switch). Digits stay
 *  with a measurement, and so does a unit letter once typing has begun. */
export function capturingToolYieldsToShortcut(opts: {
  commandId: string | undefined
  activeToolName: string | undefined
  key: string
  typedEntryOpen: boolean
}): boolean {
  if (sameToolShortcutRestarts(opts)) return true
  if (opts.commandId === undefined) return false
  const action = toolActionFor(opts.commandId)
  if (action === undefined) return false
  if (opts.activeToolName !== undefined && action.tool === opts.activeToolName) return false
  if (shortcutStartsMeasurement(opts.key)) return false
  if (opts.typedEntryOpen && shortcutContinuesMeasurement(opts.key)) return false
  return true
}

function nonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value !== ''
}

/** True when the tool is holding a typed measurement. Tools keep that
 *  buffer in `typed`, `buffer`, or `retypeTyped` (Rectangle's idle resize;
 *  Fillet nests it on `c`). TypeScript `private` is compile-time only, so
 *  the fields are readable here. */
export function toolHasTypedEntry(tool: object): boolean {
  const rec = tool as Record<string, unknown>
  if (nonEmptyString(rec.typed) || nonEmptyString(rec.buffer) || nonEmptyString(rec.retypeTyped)) return true
  const nested = rec.c
  if (nested !== null && typeof nested === 'object') {
    const c = nested as Record<string, unknown>
    if (nonEmptyString(c.typed) || nonEmptyString(c.buffer) || nonEmptyString(c.retypeTyped)) return true
    // Fillet keeps an armed size on the stage (`8s` facet counts included).
    const stage = c.stage
    if (stage !== null && typeof stage === 'object') {
      const s = stage as Record<string, unknown>
      if (nonEmptyString(s.typed) || nonEmptyString(s.gripTyped)) return true
    }
  }
  return false
}
