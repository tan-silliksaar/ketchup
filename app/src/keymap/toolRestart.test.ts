import { describe, expect, it } from 'vitest'
import { capturingToolYieldsToShortcut, sameToolShortcutRestarts, toolHasTypedEntry } from './toolRestart'

describe('sameToolShortcutRestarts', () => {
  it('restarts Line on L while that tool is active', () => {
    expect(sameToolShortcutRestarts({
      commandId: 'tool-line',
      activeToolName: 'Line',
      key: 'l',
      typedEntryOpen: false,
    })).toBe(true)
  })

  it('does not restart a different tool', () => {
    expect(sameToolShortcutRestarts({
      commandId: 'tool-rectangle',
      activeToolName: 'Line',
      key: 'r',
      typedEntryOpen: false,
    })).toBe(false)
  })

  it('lets a digit start a measurement instead of restarting Rectangle', () => {
    expect(sameToolShortcutRestarts({
      commandId: 'tool-rectangle',
      activeToolName: 'Rectangle',
      key: '2',
      typedEntryOpen: false,
    })).toBe(false)
  })

  it('restarts Circle on C with an empty buffer, and keeps C as centimetres once typing', () => {
    expect(sameToolShortcutRestarts({
      commandId: 'tool-circle',
      activeToolName: 'Circle',
      key: 'c',
      typedEntryOpen: false,
    })).toBe(true)
    expect(sameToolShortcutRestarts({
      commandId: 'tool-circle',
      activeToolName: 'Circle',
      key: 'c',
      typedEntryOpen: true,
    })).toBe(false)
  })

  it('still restarts Line on L while a length is being typed', () => {
    expect(sameToolShortcutRestarts({
      commandId: 'tool-line',
      activeToolName: 'Line',
      key: 'l',
      typedEntryOpen: true,
    })).toBe(true)
  })
})

describe('capturingToolYieldsToShortcut', () => {
  it('lets another tool shortcut through while Line holds the keyboard', () => {
    expect(capturingToolYieldsToShortcut({
      commandId: 'tool-circle',
      activeToolName: 'Line',
      key: 'c',
      typedEntryOpen: false,
    })).toBe(true)
    expect(capturingToolYieldsToShortcut({
      commandId: 'tool-orbit',
      activeToolName: 'Line',
      key: 'o',
      typedEntryOpen: false,
    })).toBe(true)
  })

  it('keeps a digit with a measurement instead of switching tools', () => {
    expect(capturingToolYieldsToShortcut({
      commandId: 'tool-rectangle',
      activeToolName: 'Line',
      key: '2',
      typedEntryOpen: false,
    })).toBe(false)
  })

  it('keeps C with a typed Circle length', () => {
    expect(capturingToolYieldsToShortcut({
      commandId: 'tool-circle',
      activeToolName: 'Circle',
      key: 'c',
      typedEntryOpen: true,
    })).toBe(false)
  })
})

describe('toolHasTypedEntry', () => {
  it('reads the buffers tools keep for a typed measurement', () => {
    expect(toolHasTypedEntry({ typed: '' })).toBe(false)
    expect(toolHasTypedEntry({ typed: '5' })).toBe(true)
    expect(toolHasTypedEntry({ buffer: '2' })).toBe(true)
    expect(toolHasTypedEntry({ retypeTyped: '3,4' })).toBe(true)
    expect(toolHasTypedEntry({ c: { retypeTyped: '1' } })).toBe(true)
    expect(toolHasTypedEntry({ c: { stage: { kind: 'armed', typed: '8' } } })).toBe(true)
    expect(toolHasTypedEntry({ c: { stage: { kind: 'armed', typed: '', gripTyped: '2' } } })).toBe(true)
  })
})

describe('capturingToolYieldsToShortcut facet counts', () => {
  it('keeps s with a typed Fillet size instead of switching to Scale', () => {
    expect(capturingToolYieldsToShortcut({
      commandId: 'tool-scale',
      activeToolName: 'Fillet',
      key: 's',
      typedEntryOpen: true,
    })).toBe(false)
  })
})
