/**
 * Hole cut against the real compiled kernel: a circle on a box top, pushed
 * through, subtracts from every solid it meets in that one direction.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import type { Scene as WasmScene } from '../wasm/loader'
import { boreHole, boundsMeetPush, holeWouldCut, pushDirection } from './holeCut'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

const ws = (scene: Scene): WasmScene => scene as unknown as WasmScene

function makeBox(scene: Scene, z0: number, z1: number, x0 = 0): bigint {
  const sketch = scene.begin_sketch_on_plane(0, 0, z0, 0, 0, 1)
  const c: Array<[number, number]> = [[x0, 0], [x0 + 1, 0], [x0 + 1, 1], [x0, 1]]
  for (let i = 0; i < 4; i++) {
    const a = c[i]
    const b = c[(i + 1) % 4]
    scene.sketch_add_segment(sketch, a[0], a[1], z0, b[0], b[1], z0)
  }
  return scene.extrude_region(sketch, Array.from(scene.sketch_regions(sketch))[0], z1 - z0)
}

function circleOn(scene: Scene, z: number, cx: number, cy: number, r: number): { sketch: bigint; region: bigint } {
  const sketch = scene.begin_sketch_on_plane(0, 0, z, 0, 0, 1)
  const n = 24
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2
    const a1 = ((i + 1) / n) * Math.PI * 2
    scene.sketch_add_segment(
      sketch,
      cx + r * Math.cos(a0),
      cy + r * Math.sin(a0),
      z,
      cx + r * Math.cos(a1),
      cy + r * Math.sin(a1),
      z,
    )
  }
  return { sketch, region: Array.from(scene.sketch_regions(sketch))[0] }
}

function volume(scene: Scene, id: bigint): number {
  const mesh = scene.object_mesh(id)
  try {
    const p = mesh.positions()
    const idx = mesh.indices()
    let v = 0
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = idx[i] * 3
      const b = idx[i + 1] * 3
      const c = idx[i + 2] * 3
      v +=
        p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
        p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])
    }
    return v / 6
  } finally {
    mesh.free()
  }
}

describe('pushDirection', () => {
  it('pushes away from the camera', () => {
    const push = pushDirection([0, 0, 1], [0, 0, 0], [0, 0, 5])
    expect(push[0]).toBeCloseTo(0)
    expect(push[1]).toBeCloseTo(0)
    expect(push[2]).toBeCloseTo(-1)
  })
})

describe('boundsMeetPush', () => {
  it('hits a box under the circle and misses one beside it', () => {
    const circle = { center: [0.5, 0.5, 1] as [number, number, number], radius: 0.2, normal: [0, 0, 1] as [number, number, number] }
    const push: [number, number, number] = [0, 0, -1]
    expect(boundsMeetPush([0, 0, 0, 1, 1, 1], circle, push)).toBe(true)
    expect(boundsMeetPush([3, 0, 0, 4, 1, 1], circle, push)).toBe(false)
  })
})

describe('boreHole', () => {
  it('pushes a hole through a box and leaves no cutter behind', () => {
    const scene = new Scene()
    const box = makeBox(scene, 0, 1)
    const before = volume(scene, box)
    const { sketch, region } = circleOn(scene, 1, 0.5, 0.5, 0.2)
    const camera: [number, number, number] = [0.5, 0.5, 10]
    expect(holeWouldCut(ws(scene), { center: [0.5, 0.5, 1], radius: 0.2, normal: [0, 0, 1] }, camera)).toBe(true)
    const cut = boreHole(
      ws(scene),
      { kind: 'sketch', sketch, region },
      { center: [0.5, 0.5, 1], radius: 0.2, normal: [0, 0, 1] },
      camera,
    )
    expect(cut.length).toBeGreaterThan(0)
    const ids = Array.from(scene.object_ids())
    expect(ids).toHaveLength(1)
    const after = volume(scene, ids[0])
    expect(after).toBeLessThan(before - 0.05)
    expect(after).toBeGreaterThan(before - 0.2)
  })

  it('bores from a circle imprinted on a face', () => {
    const scene = new Scene()
    const box = makeBox(scene, 0, 1)
    const before = volume(scene, box)
    const top = scene.pick_face(0.5, 0.5, 10, 0, 0, -1)!
    const face = top.face()
    top.free()
    const d = scene.draft_begin_face(box, face, 'Circle')
    const n = 24
    const r = 0.2
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2
      const a1 = ((i + 1) / n) * Math.PI * 2
      scene.draft_add_segment(
        d,
        0.5 + r * Math.cos(a0),
        0.5 + r * Math.sin(a0),
        1,
        0.5 + r * Math.cos(a1),
        0.5 + r * Math.sin(a1),
        1,
      ).free()
    }
    scene.draft_end(d)
    const disk = scene.pick_face(0.5, 0.5, 10, 0, 0, -1)!
    const diskFace = disk.face()
    const diskObject = disk.object()
    disk.free()
    boreHole(
      ws(scene),
      { kind: 'face', object: diskObject, face: diskFace, instance: null },
      { center: [0.5, 0.5, 1], radius: 0.2, normal: [0, 0, 1] },
      [0.5, 0.5, 10],
    )
    const ids = Array.from(scene.object_ids())
    expect(ids).toHaveLength(1)
    expect(volume(scene, ids[0])).toBeLessThan(before - 0.05)
  })

  it('cuts every stacked box the push meets', () => {
    const scene = new Scene()
    makeBox(scene, 0, 1)
    makeBox(scene, 1, 2)
    const { sketch, region } = circleOn(scene, 2, 0.5, 0.5, 0.2)
    boreHole(
      ws(scene),
      { kind: 'sketch', sketch, region },
      { center: [0.5, 0.5, 2], radius: 0.2, normal: [0, 0, 1] },
      [0.5, 0.5, 10],
    )
    const ids = Array.from(scene.object_ids())
    expect(ids).toHaveLength(2)
    for (const id of ids) {
      expect(volume(scene, id)).toBeLessThan(0.95)
    }
  })

  it('does not cut a box that sits only on the pull side', () => {
    const scene = new Scene()
    const above = makeBox(scene, 1, 2)
    const before = volume(scene, above)
    const { sketch, region } = circleOn(scene, 1, 0.5, 0.5, 0.2)
    expect(() =>
      boreHole(
        ws(scene),
        { kind: 'sketch', sketch, region },
        { center: [0.5, 0.5, 1], radius: 0.2, normal: [0, 0, 1] },
        [0.5, 0.5, 10],
      ),
    ).toThrow(/NothingRemoved/)
    expect(volume(scene, above)).toBeCloseTo(before, 5)
  })
})
