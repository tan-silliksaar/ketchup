/**
 * Ketchup branding — the only place the fork's display name lives.
 *
 * Upstream Hew strings stay in source and catalogs so rebases stay small.
 * The running app rewrites user-facing "Hew" to this name when catalogs
 * load. Internal identifiers, the `.hew` file format, and crate names stay
 * as they are.
 */

/* oxlint-disable lingui/no-unlocalized-strings -- brand names used to rewrite Hew catalogs; not UI copy */
export const APP_NAME = 'Ketchup'
export const APP_NAME_BETA = 'Ketchup Beta'
export const UPSTREAM_APP_NAME = 'Hew'

/** Rewrite a user-facing string from the upstream app name to Ketchup. */
export function brandText(text: string): string {
  return text
    .split(`${UPSTREAM_APP_NAME} Beta`).join(APP_NAME_BETA)
    .split(`${UPSTREAM_APP_NAME}'s`).join(`${APP_NAME}'s`)
    .split(`${UPSTREAM_APP_NAME}’s`).join(`${APP_NAME}’s`)
    .replace(/\bHew\b/g, APP_NAME)
}

/** Walk a Lingui catalog (strings and ICU arrays) and brand every string. */
export function brandMessages<T>(messages: T): T {
  return brandValue(messages) as T
}

function brandValue(value: unknown): unknown {
  if (typeof value === 'string') return brandText(value)
  if (Array.isArray(value)) return value.map(brandValue)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = brandValue(nested)
    }
    return out
  }
  return value
}
