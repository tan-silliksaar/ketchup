/**
 * Installed-PWA file launches (`file_handlers` in the web manifest).
 *
 * The OS opens a `.hew` or `.skp` by launching the installed app and
 * delivering `FileSystemFileHandle`s through `window.launchQueue`. The
 * consumer is installed at boot so a cold start does not lose the launch
 * before React mounts. The app then reads the handles and opens them the
 * same way as File ▸ Open.
 */

export interface LaunchedFile {
  name: string
  bytes: Uint8Array
  handle: FileSystemFileHandle
}

type LaunchConsumer = (params: { files?: FileSystemFileHandle[] }) => void

interface LaunchQueueLike {
  setConsumer: (consumer: LaunchConsumer) => void
}

type Listener = (files: LaunchedFile[]) => void

let pending: LaunchedFile[] = []
let listener: Listener | null = null
let installed = false
let firstLaunchSettled: Promise<void> = Promise.resolve()
let settleFirstLaunch: (() => void) | null = null

function launchQueueOf(win: Window): LaunchQueueLike | null {
  const queue = (win as Window & { launchQueue?: LaunchQueueLike }).launchQueue
  return queue ?? null
}

async function readLaunchedFiles(handles: readonly FileSystemFileHandle[]): Promise<LaunchedFile[]> {
  const out: LaunchedFile[] = []
  for (const handle of handles) {
    const file = await handle.getFile()
    out.push({
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      handle,
    })
  }
  return out
}

function deliver(files: LaunchedFile[]): void {
  if (files.length === 0) return
  if (listener !== null) listener(files)
  else pending.push(...files)
}

/** Start listening for OS file launches. Safe to call more than once. */
export function installPwaFileLaunch(win: Window = window): void {
  if (installed) return
  const queue = launchQueueOf(win)
  if (queue === null) return
  installed = true
  firstLaunchSettled = new Promise((resolve) => {
    settleFirstLaunch = resolve
  })
  queue.setConsumer((params) => {
    const handles = params.files ?? []
    void readLaunchedFiles(handles)
      .then(deliver)
      .catch(() => {
        /* a handle the OS revoked is reported when the app tries to open it */
      })
      .finally(() => {
        settleFirstLaunch?.()
        settleFirstLaunch = null
      })
  })
}

/**
 * Resolves when the first launch has been read, or when `timeoutMs` passes.
 * A browser that never calls the consumer must not block startup.
 */
export function waitForPwaLaunch(timeoutMs = 1000): Promise<void> {
  if (!installed) return Promise.resolve()
  return Promise.race([
    firstLaunchSettled,
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs)
    }),
  ])
}

/** Files that arrived before the app subscribed. */
export function takePendingLaunchedFiles(): LaunchedFile[] {
  const files = pending
  pending = []
  return files
}

/** Receive later launches. Returns an unsubscribe function. */
export function subscribePwaFileLaunch(next: Listener): () => void {
  listener = next
  const waiting = takePendingLaunchedFiles()
  if (waiting.length > 0) next(waiting)
  return () => {
    if (listener === next) listener = null
  }
}

/** Test-only: drop installed state between cases. */
export function resetPwaFileLaunchForTests(): void {
  pending = []
  listener = null
  installed = false
  firstLaunchSettled = Promise.resolve()
  settleFirstLaunch = null
}
