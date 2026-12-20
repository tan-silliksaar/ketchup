/**
 * Delete Stray Lines against the real compiled kernel: blue free drawing,
 * orange face drawing, a Follow Me path left behind, and a solid that must
 * stay as it was.
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { Scene } from '../wasm/pkg/wasm_api.js'
import type { Scene as WasmScene } from '../wasm/loader'
import { ctxGround, invalidatePlaneUnits } from './planeUnits'
import { deleteStrayLines, strayLineKeys } from './strayLines'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

beforeAll(async () => {
  const wasmBytes = await readFile(resolve(__dirname, '../wasm/pkg/wasm_api_bg.wasm'))
  await init({ module_or_path: wasmBytes })
})

const ws = (scene: Scene): WasmScene => scene as unknown as WasmScene

function makeBox(scene: Scene, x0 = 0): bigint {
  const sketch = scene.begin_sketch_on_plane(0, 0, 0, 0, 0, 1)
  const c: Array<[number, number]> = [[x0, 0], [x0 + 1, 0], [x0 + 1, 1], [x0, 1]]
  for (let i = 0; i < 4; i++) {
    const a = c[i]
    const b = c[(i + 1) % 4]
    scene.sketch_add_segment(sketch, a[0], a[1], 0, b[0], b[1], 0)
  }
  return scene.extrude_region(sketch, Array.from(scene.sketch_regions(sketch))[0], 1)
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

function sketchEdgeCount(scene: Scene): number {
  let n = 0
  for (const sketch of scene.sketch_ids()) n += scene.sketch_lines(sketch).length / 6
  return n
}

function drawGroundLine(scene: Scene): void {
  const d = scene.draft_begin_ctx(ctxGround(), 'Line')
  scene.draft_add_segment(d, 2, 0, 0, 3, 0, 0).free()
  scene.draft_end(d)
}

function drawOnTop(scene: Scene, box: bigint, loop: Array<[number, number]>, close: boolean): void {
  const top = scene.pick_face(0.5, 0.5, 10, 0, 0, -1)!
  const face = top.face()
  top.free()
  const d = scene.draft_begin_face(box, face, close ? 'Rectangle' : 'Line')
  const n = close ? loop.length : loop.length - 1
  for (let i = 0; i < n; i++) {
    const a = loop[i]
    const b = loop[(i + 1) % loop.length]
    scene.draft_add_segment(d, a[0], a[1], 1, b[0], b[1], 1).free()
  }
  scene.draft_end(d)
}

describe('Delete Stray Lines', () => {
  it('erases a blue ground line and leaves the solid', () => {
    const scene = new Scene()
    const box = makeBox(scene)
    drawGroundLine(scene)
    expect(sketchEdgeCount(scene)).toBe(1)
    const named = deleteStrayLines(ws(scene), 'Delete Stray Lines')
    expect(named).toBeGreaterThan(0)
    expect(sketchEdgeCount(scene)).toBe(0)
    expect(Array.from(scene.object_ids())).toEqual([box])
    expect(scene.object_watertight(box)).toBe(true)
    expect(volume(scene, box)).toBeCloseTo(1, 9)
  })

  it('erases an orange loose line and a closed imprint on a face', () => {
    const scene = new Scene()
    const box = makeBox(scene)
    drawOnTop(scene, box, [[0.2, 0.2], [0.4, 0.4]], false)
    drawOnTop(scene, box, [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]], true)
    expect(strayLineKeys(ws(scene)).size).toBeGreaterThan(0)
    deleteStrayLines(ws(scene), 'Delete Stray Lines')
    invalidatePlaneUnits()
    expect(strayLineKeys(ws(scene)).size).toBe(0)
    expect(Array.from(scene.sketch_ids())).toEqual([])
    expect(Array.from(scene.object_drawing_planes(box))).toEqual([])
    expect(scene.object_watertight(box)).toBe(true)
    expect(volume(scene, box)).toBeCloseTo(1, 9)
  })

  it('erases the path a Follow Me leaves behind', () => {
    const scene = new Scene()
    const ground = scene.begin_sketch_on_plane(0, 0, 0, 0, 0, 1)
    scene.sketch_add_segment(ground, 0, 0, 0, 2, 0, 0)
    scene.sketch_add_segment(ground, 2, 0, 0, 2, 2, 0)
    const profile = scene.begin_sketch_on_plane(0, 0, 0, 1, 0, 0)
    scene.sketch_add_segment(profile, 0, -0.3, 0.5, 0, 0.3, 0.5)
    scene.sketch_add_segment(profile, 0, 0.3, 0.5, 0, 0.3, 1.1)
    scene.sketch_add_segment(profile, 0, 0.3, 1.1, 0, -0.3, 1.1)
    scene.sketch_add_segment(profile, 0, -0.3, 1.1, 0, -0.3, 0.5)
    const region = Array.from(scene.sketch_regions(profile))[0]
    const path = Array.from(scene.sketch_edge_list(ground))
    const solid = scene.follow_me_along_edges(profile, region, ground, path, undefined, undefined)
    expect(scene.object_watertight(solid)).toBe(true)
    // Follow Me consumes the profile and leaves the path drawn.
    expect(sketchEdgeCount(scene)).toBe(2)
    // Hundreds of leftover facets, as a dense Follow Me path leaves them.
    const extras = scene.draft_begin_ctx(ctxGround(), 'Line')
    for (let i = 0; i < 120; i++) {
      scene.draft_add_segment(extras, 4, i * 0.01, 0, 4.2, i * 0.01, 0).free()
    }
    scene.draft_end(extras)
    expect(sketchEdgeCount(scene)).toBe(122)
    const vol = volume(scene, solid)
    deleteStrayLines(ws(scene), 'Delete Stray Lines')
    expect(sketchEdgeCount(scene)).toBe(0)
    expect(Array.from(scene.object_ids())).toEqual([solid])
    expect(scene.object_watertight(solid)).toBe(true)
    expect(volume(scene, solid)).toBeCloseTo(vol, 9)
  })

  it('records one undo step and a no-op records none', () => {
    const scene = new Scene()
    makeBox(scene)
    drawGroundLine(scene)
    const depth = scene.undo_depth()
    deleteStrayLines(ws(scene), 'Delete Stray Lines')
    expect(scene.undo_depth()).toBe(depth + 1)
    scene.scene_undo().free()
    expect(sketchEdgeCount(scene)).toBe(1)
    scene.scene_redo().free()
    expect(sketchEdgeCount(scene)).toBe(0)
    const after = scene.undo_depth()
    expect(deleteStrayLines(ws(scene), 'Delete Stray Lines')).toBe(0)
    expect(scene.undo_depth()).toBe(after)
  })
})
