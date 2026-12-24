/**
 * Last File ▸ Export format — persisted so the next Export opens on it,
 * including after the app is closed and opened again.
 */

import { EXPORT_FORMATS, type ExportFormat } from '../io/savePanel'

const STORAGE_KEY = 'hew.settings.lastExportFormat'
const DEFAULT_FORMAT: ExportFormat = 'glb'

const KNOWN = new Set<string>(EXPORT_FORMATS.map((entry) => entry.format))

function isExportFormat(value: string): value is ExportFormat {
  return KNOWN.has(value)
}

/** The format Export should start on (the last one used, else glTF). */
export function getLastExportFormat(): ExportFormat {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw !== null && isExportFormat(raw)) return raw
  } catch {
    /* storage unavailable — fall through to the default */
  }
  return DEFAULT_FORMAT
}

/** Remember the format of an Export the person just started. */
export function setLastExportFormat(format: ExportFormat): void {
  try {
    localStorage.setItem(STORAGE_KEY, format)
  } catch {
    /* storage unavailable — the choice lasts until the window closes */
  }
}

/** Test seam: drop the stored format so the next read is the default. */
export function clearLastExportFormatForTest(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* storage unavailable */
  }
}
