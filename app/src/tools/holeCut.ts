/**
 * Bore a Hole: extrude a circle in the push direction far enough to pass
 * every solid, then subtract that cutter from every object it touches.
 *
 * Push is one direction only — away from the camera, into the drawing
 * plane — so the hole does not also open on the pull side.
 */

import type { Scene as WasmScene } from '../wasm/loader'
import type { V3 } from '../viewport/geoHelpers'
import { parseKernelErrorCode } from '../kernelErrors'
import { subtractThroughPlacement } from '../viewport/placementBoolean'

const IDENTITY: number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
/** Extra length past the farthest solid, meters (1 mm). */
const PAST_END = 0.001
/** Start the cutter a hair on the camera side so the entry face is cut cleanly. */
const ENTRY_PAD = 1e-5

export type HoleCircle = {
  center: V3
  radius: number
  normal: V3
}

export type HoleSource =
  | { kind: 'sketch'; sketch: bigint; region: bigint }
  | { kind: 'face'; object: bigint; face: bigint; instance: bigint | null }

function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function norm(v: V3): V3 {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len < 1e-15) return [0, 0, 1]
  return [v[0] / len, v[1] / len, v[2] / len]
}

/** Unit push direction: into the plane, away from `camera`. */
export function pushDirection(normal: V3, center: V3, camera: V3 | null): V3 {
  const n = norm(normal)
  if (camera === null) return [-n[0], -n[1], -n[2]]
  const toCam: V3 = [camera[0] - center[0], camera[1] - center[1], camera[2] - center[2]]
  const facing = dot(n, toCam) >= 0 ? n : ([-n[0], -n[1], -n[2]] as V3)
  return [-facing[0], -facing[1], -facing[2]]
}

function boundsCorners(b: ArrayLike<number>): V3[] {
  const xs = [b[0], b[3]]
  const ys = [b[1], b[4]]
  const zs = [b[2], b[5]]
  const out: V3[] = []
  for (const x of xs) for (const y of ys) for (const z of zs) out.push([x, y, z])
  return out
}

function planeBasis(normal: V3): { u: V3; v: V3 } {
  const n = norm(normal)
  const helper: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  const u = norm([
    n[1] * helper[2] - n[2] * helper[1],
    n[2] * helper[0] - n[0] * helper[2],
    n[0] * helper[1] - n[1] * helper[0],
  ])
  const v: V3 = [
    n[1] * u[2] - n[2] * u[1],
    n[2] * u[0] - n[0] * u[2],
    n[0] * u[1] - n[1] * u[0],
  ]
  return { u, v }
}

/** True when the axis-aligned box can meet the push half-cylinder. */
export function boundsMeetPush(
  bounds: ArrayLike<number>,
  circle: HoleCircle,
  push: V3,
): boolean {
  const { u, v } = planeBasis(circle.normal)
  let maxAlong = -Infinity
  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity
  for (const p of boundsCorners(bounds)) {
    const rel: V3 = [p[0] - circle.center[0], p[1] - circle.center[1], p[2] - circle.center[2]]
    maxAlong = Math.max(maxAlong, dot(rel, push))
    const pu = dot(rel, u)
    const pv = dot(rel, v)
    minU = Math.min(minU, pu)
    maxU = Math.max(maxU, pu)
    minV = Math.min(minV, pv)
    maxV = Math.max(maxV, pv)
  }
  if (maxAlong <= ENTRY_PAD) return false
  const closestU = Math.min(Math.max(0, minU), maxU)
  const closestV = Math.min(Math.max(0, minV), maxV)
  return Math.hypot(closestU, closestV) <= circle.radius + ENTRY_PAD
}

function farthestPush(scene: WasmScene, circle: HoleCircle, push: V3): number {
  let far = 0
  const consider = (bounds: ArrayLike<number>): void => {
    if (!boundsMeetPush(bounds, circle, push)) return
    for (const p of boundsCorners(bounds)) {
      const along = dot([p[0] - circle.center[0], p[1] - circle.center[1], p[2] - circle.center[2]], push)
      if (along > far) far = along
    }
  }
  for (const id of Array.from(scene.object_ids())) {
    try {
      consider(scene.object_bounds(id))
    } catch {
      /* stale */
    }
  }
  for (const inst of Array.from(scene.instance_ids())) {
    const pose = scene.instance_pose(inst)
    if (pose === undefined) continue
    for (const member of scene.instance_expanded_members(inst)) {
      try {
        consider(scene.object_bounds(member, pose))
      } catch {
        /* stale */
      }
    }
  }
  return far
}

/** Whether any solid sits in the push path of this circle. */
export function holeWouldCut(scene: WasmScene, circle: HoleCircle, camera: V3 | null): boolean {
  const push = pushDirection(circle.normal, circle.center, camera)
  return farthestPush(scene, circle, push) > ENTRY_PAD
}

function signedDistance(circle: HoleCircle, push: V3, length: number): number {
  return dot(push, norm(circle.normal)) >= 0 ? length : -length
}

function duplicateObject(scene: WasmScene, id: bigint): bigint {
  return scene.duplicate_node(0, id, IDENTITY).id
}

function objectAlive(scene: WasmScene, id: bigint): boolean {
  return Array.from(scene.object_ids()).includes(id)
}

function trySubtract(scene: WasmScene, host: bigint, cutter: bigint): boolean {
  try {
    scene.boolean(1, host, cutter)
    return true
  } catch (err) {
    const code = parseKernelErrorCode(err)
    if (code === 'NothingRemoved') return false
    throw err
  }
}

function trySubtractInstance(scene: WasmScene, instance: bigint, cutter: bigint): boolean {
  try {
    subtractThroughPlacement(scene, instance, cutter, 'all')
    return true
  } catch (err) {
    const code = parseKernelErrorCode(err)
    if (code === 'NothingRemoved') return false
    throw err
  }
}

function deleteIfAlive(scene: WasmScene, id: bigint): void {
  if (objectAlive(scene, id)) scene.delete_node(0, id)
}

/**
 * Extrude `source` as a cutter and subtract it from every solid the push
 * cylinder meets. Returns the ids of world objects that were cut (result
 * handles after subtract). Throws if nothing was cut.
 */
export function boreHole(
  scene: WasmScene,
  source: HoleSource,
  circle: HoleCircle,
  camera: V3 | null,
): bigint[] {
  const push = pushDirection(circle.normal, circle.center, camera)
  const reach = farthestPush(scene, circle, push)
  if (reach <= ENTRY_PAD) {
    throw new Error('NothingRemoved: the hole misses every solid')
  }
  const length = reach + PAST_END + ENTRY_PAD
  const distance = signedDistance(circle, push, length)

  const cutter =
    source.kind === 'sketch'
      ? scene.extrude_region(source.sketch, source.region, distance)
      : source.instance === null
        ? scene.extrude_face_as_new_object(source.object, source.face, distance)
        : scene.extrude_face_as_new_object_in_instance(source.instance, source.object, source.face, distance)

  // Shift the cutter a hair toward the camera so a coplanar entry face is
  // fully inside the cut. The pad is 0.01 mm.
  const pull: V3 = [-push[0] * ENTRY_PAD, -push[1] * ENTRY_PAD, -push[2] * ENTRY_PAD]
  const shifted = scene.duplicate_node(0, cutter, [1, 0, 0, pull[0], 0, 1, 0, pull[1], 0, 0, 1, pull[2]]).id
  scene.delete_node(0, cutter)

  const cut: bigint[] = []
  const world = Array.from(scene.object_ids()).filter((id) => id !== shifted)
  const hits = world.filter((id) => {
    try {
      return boundsMeetPush(scene.object_bounds(id), circle, push)
    } catch {
      return false
    }
  })

  let remaining = shifted
  for (let i = 0; i < hits.length; i++) {
    const host = hits[i]
    if (!objectAlive(scene, host)) continue
    const lastWorld = i === hits.length - 1
    const piece = lastWorld && scene.instance_ids().length === 0 ? remaining : duplicateObject(scene, remaining)
    const before = new Set(Array.from(scene.object_ids()))
    if (trySubtract(scene, host, piece)) {
      for (const id of Array.from(scene.object_ids())) {
        if (!before.has(id)) cut.push(id)
      }
    } else {
      deleteIfAlive(scene, piece)
    }
  }

  const cutDefs = new Set<string>()
  for (const inst of Array.from(scene.instance_ids())) {
    const pose = scene.instance_pose(inst)
    if (pose === undefined) continue
    let meets = false
    for (const member of scene.instance_expanded_members(inst)) {
      try {
        if (boundsMeetPush(scene.object_bounds(member, pose), circle, push)) {
          meets = true
          break
        }
      } catch {
        /* stale */
      }
    }
    if (!meets) continue
    const def = scene.instance_def(inst)
    const key = def === undefined ? `i${inst}` : `d${def}`
    if (cutDefs.has(key)) continue
    const piece = duplicateObject(scene, remaining)
    if (trySubtractInstance(scene, inst, piece)) {
      cutDefs.add(key)
      cut.push(inst)
    } else {
      deleteIfAlive(scene, piece)
    }
  }

  deleteIfAlive(scene, remaining)

  if (source.kind === 'sketch') {
    try {
      if (scene.sketch_regions(source.sketch).length === 0) scene.delete_sketch(source.sketch)
    } catch {
      /* sketch already gone */
    }
  }

  if (cut.length === 0) {
    throw new Error('NothingRemoved: the hole misses every solid')
  }
  return cut
}
