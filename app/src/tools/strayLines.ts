/**
 * Delete Stray Lines — every orange or blue drawing edge that can leave
 * without changing a solid.
 *
 * Blue drawing belongs to no solid (free and detached sketches). Orange
 * drawing is part of a solid's face: object-owned sketches, and the
 * topology edges a shape drawn on that face left behind. Imported drawing
 * wears the plain edge ink, so it stays. A solid's own boundary edges are
 * not in these listings.
 *
 * Each plane is erased through the drafting engine, the same path Delete
 * uses. If a plane's erase would drop a solid, open one, or change its
 * volume, that plane is left as it was and the rest still go.
 */

import type { Scene as WasmScene } from '../wasm/loader'
import { runDraft } from './draftCommit'
import {
  ctxOfSketchUnits,
  drawingCtxsOfObject,
  invalidatePlaneUnits,
  keysToArray,
  readPlaneUnits,
  type PlaneEdge,
} from './planeUnits'
import { inHistoryBracket } from './transformSelection'

/** Making-scale slack on a solid's volume: 0.01 mm on a 1 m cube is far
 *  below this, and a real change of the solid is far above it. */
const VOLUME_EPS = 1e-9

interface SolidPrint {
  id: bigint
  watertight: boolean
  volume: number
}

function importedSketch(scene: WasmScene, sketch: bigint): boolean {
  const fn = (scene as { sketch_is_imported?: (s: bigint) => boolean }).sketch_is_imported
  return fn !== undefined && fn.call(scene, sketch)
}

function importedObject(scene: WasmScene, object: bigint): boolean {
  const fn = (scene as { object_is_imported?: (o: bigint) => boolean }).object_is_imported
  return fn !== undefined && fn.call(scene, object)
}

/** Whether this listed edge draws orange or blue and is not imported ink. */
export function isStrayEdge(scene: WasmScene, edge: PlaneEdge): boolean {
  if (edge.store.kind === 'free') return !importedSketch(scene, edge.store.sketch)
  if (edge.store.kind === 'owned') {
    return !importedSketch(scene, edge.store.sketch) && !importedObject(scene, edge.store.object)
  }
  return !importedObject(scene, edge.store.object)
}

function addCtx(ctxs: string[], seen: Set<string>, ctx: string | null): void {
  if (ctx === null || seen.has(ctx)) return
  seen.add(ctx)
  ctxs.push(ctx)
}

/** Every drafting context that can hold orange or blue drawing. */
export function strayLineContexts(scene: WasmScene): string[] {
  const ctxs: string[] = []
  const seen = new Set<string>()
  for (const sketch of Array.from(scene.sketch_ids())) {
    addCtx(ctxs, seen, ctxOfSketchUnits(scene, sketch))
  }
  for (const object of Array.from(scene.object_ids())) {
    for (const ctx of drawingCtxsOfObject(scene, object)) addCtx(ctxs, seen, ctx)
  }
  const instances = (scene as { instance_ids?: () => ArrayLike<bigint> }).instance_ids
  if (instances === undefined) return ctxs
  for (const instance of Array.from(instances.call(scene))) {
    const def = scene.instance_def(instance)
    const pose = scene.instance_pose(instance)
    if (def === undefined || pose === undefined) continue
    for (const object of Array.from(scene.component_member_objects(def))) {
      for (const ctx of drawingCtxsOfObject(scene, object, instance, pose)) addCtx(ctxs, seen, ctx)
    }
    for (const sketch of Array.from(scene.component_member_sketches(def))) {
      addCtx(ctxs, seen, ctxOfSketchUnits(scene, sketch, instance))
    }
  }
  return ctxs
}

/** Orange and blue edge keys, grouped by the plane context Delete uses. */
export function strayLineKeys(scene: WasmScene): Map<string, Set<string>> {
  invalidatePlaneUnits()
  const byCtx = new Map<string, Set<string>>()
  for (const ctx of strayLineContexts(scene)) {
    const listing = readPlaneUnits(scene, ctx)
    if (listing === null) continue
    const keys = new Set<string>()
    for (const unit of listing.units) {
      for (const edge of unit.edges) {
        if (isStrayEdge(scene, edge)) keys.add(edge.key)
      }
    }
    if (keys.size > 0) byCtx.set(ctx, keys)
  }
  return byCtx
}

function meshVolume(scene: WasmScene, object: bigint): number {
  const mesh = scene.object_mesh(object)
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

function printSolids(scene: WasmScene): SolidPrint[] {
  return Array.from(scene.object_ids())
    .map((id) => ({
      id,
      watertight: scene.object_watertight(id),
      volume: meshVolume(scene, id),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

function solidsUnchanged(before: readonly SolidPrint[], after: readonly SolidPrint[]): boolean {
  if (before.length !== after.length) return false
  for (let i = 0; i < before.length; i++) {
    const a = before[i]
    const b = after[i]
    if (a.id !== b.id || a.watertight !== b.watertight) return false
    const scale = Math.max(1, Math.abs(a.volume), Math.abs(b.volume))
    if (Math.abs(a.volume - b.volume) > VOLUME_EPS * scale) return false
  }
  return true
}

function dropEmptySketches(scene: WasmScene): void {
  for (const sketch of Array.from(scene.sketch_ids())) {
    try {
      if (scene.sketch_lines(sketch).length === 0) scene.delete_sketch(sketch)
    } catch {
      /* a sketch the erase already consumed is gone */
    }
  }
}

/**
 * Erase every stray line that can leave without changing a solid.
 * Returns how many edges were named for deletion. One undo step when
 * anything changed; a no-op records nothing.
 */
export function deleteStrayLines(scene: WasmScene, label: string): number {
  invalidatePlaneUnits()
  const first = strayLineKeys(scene)
  if (first.size === 0) return 0
  const named = [...first.values()].reduce((n, keys) => n + keys.size, 0)
  const before = printSolids(scene)
  inHistoryBracket(scene, label, () => {
    const skipped = new Set<string>()
    for (;;) {
      invalidatePlaneUnits()
      const pending = [...strayLineKeys(scene)].filter(([ctx]) => !skipped.has(ctx))
      if (pending.length === 0) break
      const [ctx, keys] = pending[0]
      const snap = printSolids(scene)
      try {
        runDraft(scene, { kind: 'ctx', ctx }, label, (d) => {
          scene.draft_remove_edges(d, keysToArray([...keys]))
        })
      } catch {
        skipped.add(ctx)
        continue
      }
      if (!solidsUnchanged(snap, printSolids(scene))) {
        scene.scene_undo().free()
        skipped.add(ctx)
      }
    }
    dropEmptySketches(scene)
    if (!solidsUnchanged(before, printSolids(scene))) {
      throw new Error('Delete Stray Lines would change a solid')
    }
  })
  invalidatePlaneUnits()
  return named
}
