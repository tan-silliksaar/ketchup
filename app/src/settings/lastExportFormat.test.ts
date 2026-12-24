import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getLastExportFormat, setLastExportFormat, clearLastExportFormatForTest } from './lastExportFormat'

const STORAGE_KEY = 'hew.settings.lastExportFormat'

class FakeStorage {
  private store = new Map<string, string>()
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
  removeItem(key: string): void {
    this.store.delete(key)
  }
  clear(): void {
    this.store.clear()
  }
}

let originalLocalStorage: unknown

beforeEach(() => {
  originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage
  ;(globalThis as { localStorage?: unknown }).localStorage = new FakeStorage()
  clearLastExportFormatForTest()
})

afterEach(() => {
  ;(globalThis as { localStorage?: unknown }).localStorage = originalLocalStorage
})

describe('last Export format', () => {
  it('defaults to glTF when nothing is stored', () => {
    expect(getLastExportFormat()).toBe('glb')
  })

  it('returns the format that was last exported', () => {
    setLastExportFormat('stl')
    expect(getLastExportFormat()).toBe('stl')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('stl')
  })

  it('ignores a stored value that is not an Export format', () => {
    localStorage.setItem(STORAGE_KEY, 'obj')
    expect(getLastExportFormat()).toBe('glb')
  })
})
