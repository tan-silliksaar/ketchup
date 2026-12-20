import { describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({ options: undefined as undefined | Record<string, unknown> }))
vi.mock('vite-plugin-pwa', () => ({
  VitePWA: (options: Record<string, unknown>) => {
    captured.options = options
    return []
  },
}))

describe('PWA manifest file handlers', () => {
  it('declares .hew and .skp so an installed app can open those files', async () => {
    const mod = (await import('../vite.config')) as {
      default: (env: { command: string; mode: string }) => unknown
    }
    mod.default({ command: 'build', mode: 'production' })
    const manifest = (captured.options?.manifest ?? {}) as {
      file_handlers?: Array<{ action: string; accept: Record<string, string[]> }>
    }
    expect(manifest.file_handlers).toEqual([
      {
        action: '/',
        accept: {
          'application/x-hew': ['.hew'],
          'application/vnd.sketchup.skp': ['.skp'],
          'application/octet-stream': ['.hew', '.skp'],
        },
      },
    ])
  })
})
