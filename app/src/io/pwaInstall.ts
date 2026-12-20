/**
 * In-page PWA install offer for the welcome screen.
 *
 * Chromium can install from a click (`navigator.install()` or a captured
 * `beforeinstallprompt`). Safari cannot, so the same button reveals the
 * Share / Add to Dock steps for that OS. The offer stays hidden when the
 * app is already running as an installed window, and in the desktop shell.
 */

export type InstallOffer =
  | { kind: 'hidden' }
  | { kind: 'prompt' }
  | { kind: 'chromium-manual' }
  | { kind: 'ios' }
  | { kind: 'safari-mac' }
  | { kind: 'firefox' }

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface NavigatorInstall {
  install?: () => Promise<void>
  standalone?: boolean
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

export function subscribePwaInstall(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Capture the Chromium install event as soon as the page loads. */
export function installPwaInstallCapture(win: Window = window): void {
  win.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    notify()
  })
  win.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installed = true
    notify()
  })
}

export function isRunningInstalled(win: Window = window): boolean {
  if (installed) return true
  const nav = win.navigator as Navigator & NavigatorInstall
  if (nav.standalone === true) return true
  if (typeof win.matchMedia !== 'function') return false
  return ['standalone', 'minimal-ui', 'window-controls-overlay']
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- CSS media query, not copy
    .some((mode) => win.matchMedia(`(display-mode: ${mode})`).matches)
}

function ua(win: Window): string {
  return win.navigator.userAgent
}

export function isIos(win: Window = window): boolean {
  const agent = ua(win)
  if (/iPhone|iPad|iPod/.test(agent)) return true
  return win.navigator.platform === 'MacIntel' && win.navigator.maxTouchPoints > 1
}

export function isSafari(win: Window = window): boolean {
  const agent = ua(win)
  return /Safari/.test(agent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(agent)
}

export function isFirefox(win: Window = window): boolean {
  return /Firefox|FxiOS/.test(ua(win))
}

export function isChromium(win: Window = window): boolean {
  return /Chrome|Chromium|CriOS|Edg|OPR/.test(ua(win)) && !isFirefox(win)
}

export function canPromptInstall(win: Window = window): boolean {
  const nav = win.navigator as Navigator & NavigatorInstall
  return typeof nav.install === 'function' || deferredPrompt !== null
}

export function currentInstallOffer(opts: {
  desktopShell: boolean
  win?: Window
}): InstallOffer {
  const win = opts.win ?? window
  if (opts.desktopShell || isRunningInstalled(win)) return { kind: 'hidden' }
  if (canPromptInstall(win)) return { kind: 'prompt' }
  if (isIos(win)) return { kind: 'ios' }
  if (isSafari(win)) return { kind: 'safari-mac' }
  if (isFirefox(win)) return { kind: 'firefox' }
  if (isChromium(win)) return { kind: 'chromium-manual' }
  return { kind: 'hidden' }
}

/** Run the browser install dialog. Resolves true when the user accepts. */
export async function promptPwaInstall(win: Window = window): Promise<boolean> {
  const nav = win.navigator as Navigator & NavigatorInstall
  if (typeof nav.install === 'function') {
    await nav.install()
    installed = true
    notify()
    return true
  }
  const event = deferredPrompt
  if (event === null) return false
  deferredPrompt = null
  notify()
  await event.prompt()
  const choice = await event.userChoice
  if (choice.outcome === 'accepted') {
    installed = true
    notify()
    return true
  }
  return false
}

/** Test-only: drop captured prompt state. */
export function resetPwaInstallForTests(): void {
  deferredPrompt = null
  installed = false
}
