import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  currentInstallOffer,
  installPwaInstallCapture,
  isRunningInstalled,
  promptPwaInstall,
  resetPwaInstallForTests,
} from './pwaInstall'

function fakeWindow(partial: {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  standalone?: boolean
  displayMode?: string
  install?: () => Promise<void>
}): Window {
  const listeners = new Map<string, Set<EventListener>>()
  const win = {
    navigator: {
      userAgent: partial.userAgent,
      platform: partial.platform ?? 'Win32',
      maxTouchPoints: partial.maxTouchPoints ?? 0,
      standalone: partial.standalone,
      install: partial.install,
    },
    matchMedia: (query: string) => ({
      matches: partial.displayMode !== undefined && query === `(display-mode: ${partial.displayMode})`,
    }),
    addEventListener: (type: string, listener: EventListener) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    dispatch: (type: string, event: Event) => {
      for (const listener of listeners.get(type) ?? []) listener(event)
    },
  }
  return win as unknown as Window
}

afterEach(() => {
  resetPwaInstallForTests()
})

describe('isRunningInstalled', () => {
  it('is true in a standalone window', () => {
    expect(isRunningInstalled(fakeWindow({
      userAgent: 'Chrome',
      displayMode: 'standalone',
    }))).toBe(true)
  })

  it('is true on an iOS home-screen app', () => {
    expect(isRunningInstalled(fakeWindow({
      userAgent: 'iPhone',
      standalone: true,
    }))).toBe(true)
  })
})

describe('currentInstallOffer', () => {
  it('hides in the desktop shell and when already installed', () => {
    const win = fakeWindow({ userAgent: 'Chrome/120' })
    expect(currentInstallOffer({ desktopShell: true, win })).toEqual({ kind: 'hidden' })
    expect(currentInstallOffer({
      desktopShell: false,
      win: fakeWindow({ userAgent: 'Chrome/120', displayMode: 'standalone' }),
    })).toEqual({ kind: 'hidden' })
  })

  it('offers a prompt when navigator.install exists', () => {
    const win = fakeWindow({
      userAgent: 'Chrome/158',
      install: async () => undefined,
    })
    expect(currentInstallOffer({ desktopShell: false, win })).toEqual({ kind: 'prompt' })
  })

  it('offers Safari and Firefox instructions for those browsers', () => {
    expect(currentInstallOffer({
      desktopShell: false,
      win: fakeWindow({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
      }),
    })).toEqual({ kind: 'ios' })
    expect(currentInstallOffer({
      desktopShell: false,
      win: fakeWindow({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        platform: 'MacIntel',
      }),
    })).toEqual({ kind: 'safari-mac' })
    expect(currentInstallOffer({
      desktopShell: false,
      win: fakeWindow({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0',
      }),
    })).toEqual({ kind: 'firefox' })
  })

  it('falls back to the address-bar hint on Chromium before a prompt arrives', () => {
    expect(currentInstallOffer({
      desktopShell: false,
      win: fakeWindow({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      }),
    })).toEqual({ kind: 'chromium-manual' })
  })
})

describe('promptPwaInstall', () => {
  it('uses a captured beforeinstallprompt event', async () => {
    const win = fakeWindow({ userAgent: 'Chrome/120' })
    installPwaInstallCapture(win)
    const prompt = vi.fn(async () => undefined)
    const event = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
      preventDefault: () => void
    }
    event.prompt = prompt
    event.userChoice = Promise.resolve({ outcome: 'accepted' })
    ;(win as unknown as { dispatch: (type: string, event: Event) => void }).dispatch('beforeinstallprompt', event)
    expect(currentInstallOffer({ desktopShell: false, win })).toEqual({ kind: 'prompt' })
    await expect(promptPwaInstall(win)).resolves.toBe(true)
    expect(prompt).toHaveBeenCalledOnce()
    expect(currentInstallOffer({ desktopShell: false, win })).toEqual({ kind: 'hidden' })
  })
})
