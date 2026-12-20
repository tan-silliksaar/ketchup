import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  installPwaFileLaunch,
  resetPwaFileLaunchForTests,
  subscribePwaFileLaunch,
  takePendingLaunchedFiles,
  waitForPwaLaunch,
} from './pwaFileLaunch'

function fakeHandle(name: string, bytes: number[]): FileSystemFileHandle {
  const file = new File([new Uint8Array(bytes)], name)
  return {
    kind: 'file',
    name,
    getFile: async () => file,
  } as FileSystemFileHandle
}

function installQueue(): { launch: (files: FileSystemFileHandle[]) => void } {
  let consumer: ((params: { files?: FileSystemFileHandle[] }) => void) | null = null
  const win = {
    launchQueue: {
      setConsumer(next: (params: { files?: FileSystemFileHandle[] }) => void) {
        consumer = next
      },
    },
  } as unknown as Window
  installPwaFileLaunch(win)
  return {
    launch(files) {
      consumer?.({ files })
    },
  }
}

afterEach(() => {
  resetPwaFileLaunchForTests()
})

describe('installPwaFileLaunch', () => {
  it('does nothing when the browser has no launchQueue', async () => {
    installPwaFileLaunch({} as Window)
    await waitForPwaLaunch(10)
    expect(takePendingLaunchedFiles()).toEqual([])
  })

  it('holds a launch until the app subscribes', async () => {
    const queue = installQueue()
    queue.launch([fakeHandle('bench.hew', [1, 2, 3])])
    await waitForPwaLaunch(50)
    const seen: string[] = []
    subscribePwaFileLaunch((files) => {
      seen.push(...files.map((file) => file.name))
    })
    expect(seen).toEqual(['bench.hew'])
    expect(takePendingLaunchedFiles()).toEqual([])
  })

  it('delivers a later launch to the subscriber', async () => {
    const queue = installQueue()
    const seen: Array<{ name: string; bytes: number[] }> = []
    subscribePwaFileLaunch((files) => {
      for (const file of files) seen.push({ name: file.name, bytes: [...file.bytes] })
    })
    queue.launch([fakeHandle('house.skp', [9, 8])])
    await vi.waitFor(() => {
      expect(seen).toEqual([{ name: 'house.skp', bytes: [9, 8] }])
    })
  })
})
