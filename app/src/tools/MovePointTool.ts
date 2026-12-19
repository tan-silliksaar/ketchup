/**
 * MovePointTool — move selected corners of a solid (and drawing points)
 * the way Move translates a selection.
 *
 * Gesture:
 *   1. Click a point to select it. Hold Ctrl to add or remove points.
 *   2. Click a base point (a selected point, or any snap).
 *   3. Move: preview, arrow-key axis lock, typed length.
 *   4. Click the destination, or type a distance and Enter.
 *   5. Esc cancels.
 *
 * A solid corner is a kernel vertex (`elementKind === 'vertex'`). A drawing
 * point is a sketch vertex. Solid points move in 3D; the kernel splits any
 * face the move warps so the solid stays planar and watertight. Drawing
 * points stay on their sketch plane.
 */

import { t } from '@lingui/core/macro'
import * as THREE from 'three'
import type { Tool, Snap, SnapConstraint, OnMeasurement } from './types'
import type { Ray } from '../viewport/math'
import type { Scene as WasmScene } from '../wasm/loader'
import { getDrawingAxes } from './drawingAxes'
import { parseKernelErrorCode, kernelErrorMessage } from '../kernelErrors'
import {
  arrowToAxis,
  editLengthBuffer,
  isLengthInputKey,
  pointAlong,
} from './moveInput'
import { isEntryKey, refusalFor, typeInto } from './typedEntry'
import { formatLength, parseLengthToMeters, getLengthUnit, typedLengthReadout } from '../settings/units'
import { applyAffineToPoint, applyAffineLinear } from './transformMath'
import { buildMeshPreview } from './meshPreview'
import { cueColors } from './FollowMeTool'

const GHOST_COLOR = 0x2266cc
const SELECT_COLOR = 0xffaa00
const GUIDE_HALF_LENGTH = 50
const AXIS_COLOR: Record<0 | 1 | 2, number> = {
  0: 0xff0000,
  1: 0x00aa00,
  2: 0x0000ff,
}

export type OnMovePointCommit = (objectIds: bigint[]) => void
export type OnToast = (message: string, code?: string) => void

type SolidPoint = {
  kind: 'solid'
  object: bigint
  vertex: bigint
  instance: bigint | null
  position: [number, number, number]
}

type SketchPoint = {
  kind: 'sketch'
  sketch: bigint
  vertex: bigint
  position: [number, number, number]
}

type PickedPoint = SolidPoint | SketchPoint

type Stage =
  | { kind: 'idle' }
  | {
      kind: 'base'
      base: [number, number, number]
      dest: [number, number, number]
    }

function pointKey(p: PickedPoint): string {
  return p.kind === 'solid'
    ? `o:${p.object}:${p.vertex}:${p.instance ?? ''}`
    : `s:${p.sketch}:${p.vertex}`
}

function invertAffine3x4(m: ArrayLike<number>): number[] | null {
  const a00 = m[0], a01 = m[1], a02 = m[2]
  const a10 = m[4], a11 = m[5], a12 = m[6]
  const a20 = m[8], a21 = m[9], a22 = m[10]
  const c00 = a11 * a22 - a12 * a21
  const c01 = a02 * a21 - a01 * a22
  const c02 = a01 * a12 - a02 * a11
  const det = a00 * c00 + a10 * c01 + a20 * c02
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null
  const invDet = 1 / det
  const i00 = c00 * invDet
  const i01 = c01 * invDet
  const i02 = c02 * invDet
  const i10 = (a12 * a20 - a10 * a22) * invDet
  const i11 = (a00 * a22 - a02 * a20) * invDet
  const i12 = (a02 * a10 - a00 * a12) * invDet
  const i20 = (a10 * a21 - a11 * a20) * invDet
  const i21 = (a01 * a20 - a00 * a21) * invDet
  const i22 = (a00 * a11 - a01 * a10) * invDet
  const tx = m[3], ty = m[7], tz = m[11]
  return [
    i00, i01, i02, -(i00 * tx + i01 * ty + i02 * tz),
    i10, i11, i12, -(i10 * tx + i11 * ty + i12 * tz),
    i20, i21, i22, -(i20 * tx + i21 * ty + i22 * tz),
  ]
}

export class MovePointTool implements Tool {
  readonly name = 'Move Point'
  readonly dragCommits = true

  private wasmScene: WasmScene
  private preview: THREE.Group
  private onCommit: OnMovePointCommit
  private onToast: OnToast
  private onMeasurementCb: OnMeasurement

  private selected: PickedPoint[] = []
  private addMode = false
  private stage: Stage = { kind: 'idle' }
  private lockAxis: 0 | 1 | 2 | null = null
  private shiftAxisLock = false
  private typed = ''
  private blocked: string | null = null
  private markers: THREE.Group | null = null
  private ghost: THREE.Object3D | null = null
  private guideLine: THREE.LineSegments | null = null

  constructor(
    wasmScene: WasmScene,
    previewGroup: THREE.Group,
    onCommit: OnMovePointCommit,
    onToast: OnToast,
    onMeasurement: OnMeasurement = () => { /* no-op */ },
  ) {
    this.wasmScene = wasmScene
    this.preview = previewGroup
    this.onCommit = onCommit
    this.onToast = onToast
    this.onMeasurementCb = onMeasurement
  }

  setAddMode(on: boolean): void {
    this.addMode = on
  }

  statusHint(): string {
    if (this.stage.kind === 'base') {
      return t`Click the destination — type an exact distance, arrow keys lock an axis.`
    }
    if (this.selected.length === 0) {
      return t`Click a point to select it. Hold Ctrl to select more points.`
    }
    return t`Click a base point to start the move. Hold Ctrl to add or remove points.`
  }

  hoverHint(): string | null {
    return this.blocked
  }

  snapConstraint(): SnapConstraint | null {
    if (this.stage.kind !== 'base') return null
    const result: SnapConstraint = { anchor: this.stage.base }
    if (this.lockAxis !== null) result.lockAxis = this.lockAxis
    const plane = this._sketchPlane()
    if (plane !== null) result.constraintPlane = plane
    return result
  }

  capturingInput(): boolean {
    return this.stage.kind === 'base' || this.typed !== ''
  }

  gestureInFlight(): boolean {
    return this.stage.kind === 'base'
  }

  hasArmedGesture(): boolean {
    return this.stage.kind === 'base' || this.selected.length > 0
  }

  setShiftHeld(held: boolean): void {
    if (this.stage.kind !== 'base') return
    if (held) {
      if (this.lockAxis !== null) return
      const axis = this._dominantAxis()
      if (axis === null) return
      this.lockAxis = axis
      this.shiftAxisLock = true
      this._updateGuideLine()
    } else if (this.shiftAxisLock) {
      this.lockAxis = null
      this.shiftAxisLock = false
      this._updateGuideLine()
    }
  }

  onPointerMove(snap: Snap | null, _ray: Ray): void {
    if (this.stage.kind !== 'base' || snap === null) return
    const dest: [number, number, number] = [snap.x, snap.y, snap.z]
    this.stage.dest = dest
    this._updatePreview(dest)
    this._reportMeasurement(this.stage.base, dest)
  }

  onPointerDown(snap: Snap | null, ray: Ray): void {
    if (this.stage.kind === 'idle') {
      const hit = this._pickPoint(snap, ray)
      if (this.addMode) {
        if (hit !== null) {
          this._toggleSelect(hit)
          this._drawMarkers()
        }
        return
      }
      if (this.selected.length === 0) {
        if (hit !== null) {
          this._toggleSelect(hit)
          this._drawMarkers()
          return
        }
        this.onToast(t`Click a point to move`)
        return
      }
      if (snap === null) return
      this.stage = {
        kind: 'base',
        base: [snap.x, snap.y, snap.z],
        dest: [snap.x, snap.y, snap.z],
      }
      this._updateGuideLine()
      return
    }

    if (snap === null) return
    if (this.blocked !== null) return
    const { base } = this.stage
    const tx = snap.x - base[0]
    const ty = snap.y - base[1]
    const tz = snap.z - base[2]
    if (Math.abs(tx) < 1e-9 && Math.abs(ty) < 1e-9 && Math.abs(tz) < 1e-9) {
      this._resetMove()
      return
    }
    this._commitDelta(tx, ty, tz)
  }

  onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      this.cancel()
      return
    }
    if (this.stage.kind !== 'base') return

    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      const requested = arrowToAxis(ev.key)
      if (requested === null || requested === this.lockAxis) this.lockAxis = null
      else this.lockAxis = requested
      this.shiftAxisLock = false
      this._updateGuideLine()
      this._reportMeasurement(this.stage.base, this.stage.dest)
      return
    }

    if (ev.key === 'Enter') {
      const meters = parseLengthToMeters(this.typed)
      if (meters !== null) this._commitFromTyped(meters)
      else if (this.typed !== '') {
        const refusal = refusalFor(this.typed)
        if (refusal !== null) this.onToast(refusal)
      }
      return
    }

    if (isEntryKey(this.typed, ev.key, isLengthInputKey)) {
      this.typed = typeInto(this.typed, ev.key, (b, k) => editLengthBuffer(b, k, getLengthUnit()))
      this.onMeasurementCb(typedLengthReadout(this.typed))
    }
  }

  cancel(): void {
    this.selected = []
    this._resetMove()
    this._clearMarkers()
  }

  private _toggleSelect(hit: PickedPoint): void {
    const key = pointKey(hit)
    const at = this.selected.findIndex((p) => pointKey(p) === key)
    if (this.addMode) {
      if (at >= 0) this.selected.splice(at, 1)
      else this.selected.push(hit)
      return
    }
    this.selected = [hit]
  }

  private _pickPoint(snap: Snap | null, ray: Ray): PickedPoint | null {
    if (snap !== null && snap.elementKind === 'vertex' && snap.object !== undefined && snap.element !== undefined) {
      return {
        kind: 'solid',
        object: snap.object,
        vertex: snap.element,
        instance: snap.instance ?? null,
        position: [snap.x, snap.y, snap.z],
      }
    }
    const pick = this.wasmScene.pick_sketch_vertex(
      ray.origin[0], ray.origin[1], ray.origin[2],
      ray.direction[0], ray.direction[1], ray.direction[2],
    )
    if (pick === undefined) return null
    try {
      return {
        kind: 'sketch',
        sketch: pick.sketch(),
        vertex: pick.vertex(),
        position: [pick.x(), pick.y(), pick.z()],
      }
    } finally {
      pick.free()
    }
  }

  private _sketchPlane(): { point: [number, number, number]; normal: [number, number, number] } | null {
    if (this.selected.length === 0) return null
    if (this.selected.some((p) => p.kind === 'solid')) return null
    const first = this.selected[0]
    if (first.kind !== 'sketch') return null
    const plane = this.wasmScene.sketch_plane(first.sketch)
    if (plane === undefined || plane.length < 6) return null
    for (const p of this.selected) {
      if (p.kind !== 'sketch' || p.sketch !== first.sketch) return null
    }
    return {
      point: [plane[0], plane[1], plane[2]],
      normal: [plane[3], plane[4], plane[5]],
    }
  }

  private _worldDeltaToLocal(
    instance: bigint | null,
    dx: number,
    dy: number,
    dz: number,
  ): [number, number, number] | null {
    if (instance === null) return [dx, dy, dz]
    const pose = this.wasmScene.instance_pose(instance)
    if (pose === undefined) return null
    const inv = invertAffine3x4(pose)
    if (inv === null) return null
    return applyAffineLinear(inv, [dx, dy, dz])
  }

  private _groups(): { object: bigint; instance: bigint | null; vertices: bigint[] }[] {
    const map = new Map<string, { object: bigint; instance: bigint | null; vertices: bigint[] }>()
    for (const p of this.selected) {
      if (p.kind !== 'solid') continue
      const key = `${p.object}:${p.instance ?? ''}`
      const g = map.get(key) ?? { object: p.object, instance: p.instance, vertices: [] }
      if (!g.vertices.includes(p.vertex)) g.vertices.push(p.vertex)
      map.set(key, g)
    }
    return [...map.values()]
  }

  private _updatePreview(dest: [number, number, number]): void {
    if (this.stage.kind !== 'base') return
    const { base } = this.stage
    const dx = dest[0] - base[0]
    const dy = dest[1] - base[1]
    const dz = dest[2] - base[2]
    this._clearGhost()
    this.blocked = null
    const groups = this._groups()
    const color = GHOST_COLOR
    for (const g of groups) {
      const local = this._worldDeltaToLocal(g.instance, dx, dy, dz)
      if (local === null) {
        this.blocked = t`This placement cannot move those points.`
        continue
      }
      try {
        const mesh = this.wasmScene.move_object_points_preview(g.object, new BigUint64Array(g.vertices), local[0], local[1], local[2])
        const built = buildMeshPreview(mesh, color)
        if (built !== null) {
          if (g.instance !== null) {
            const pose = this.wasmScene.instance_pose(g.instance)
            if (pose !== undefined) {
              const m = new THREE.Matrix4()
              m.set(
                pose[0], pose[1], pose[2], pose[3],
                pose[4], pose[5], pose[6], pose[7],
                pose[8], pose[9], pose[10], pose[11],
                0, 0, 0, 1,
              )
              built.applyMatrix4(m)
            }
          }
          this.preview.add(built)
          this.ghost = built
        }
      } catch (err) {
        const code = parseKernelErrorCode(err)
        this.blocked = kernelErrorMessage(code ?? 'Unknown', err instanceof Error ? err.message : String(err))
        this._drawIncidentGhost(dx, dy, dz, cueColors().blocked)
        return
      }
    }
    this._drawIncidentGhost(dx, dy, dz, this.blocked !== null ? cueColors().blocked : GHOST_COLOR)
    this._drawMarkers()
  }

  private _drawIncidentGhost(dx: number, dy: number, dz: number, color: number): void {
    const positions: number[] = []
    for (const p of this.selected) {
      const dest: [number, number, number] = [p.position[0] + dx, p.position[1] + dy, p.position[2] + dz]
      if (p.kind === 'solid') {
        const packed = this.wasmScene.object_vertex_neighbors(p.object, p.vertex)
        for (let i = 0; i + 2 < packed.length; i += 3) {
          let nx = packed[i], ny = packed[i + 1], nz = packed[i + 2]
          if (p.instance !== null) {
            const pose = this.wasmScene.instance_pose(p.instance)
            if (pose !== undefined) {
              ;[nx, ny, nz] = applyAffineToPoint(pose, [nx, ny, nz])
            }
          }
          positions.push(nx, ny, nz, dest[0], dest[1], dest[2])
        }
      }
    }
    if (positions.length === 0) return
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color }))
    this.preview.add(line)
  }

  private _drawMarkers(): void {
    this._clearMarkers()
    if (this.selected.length === 0) return
    const group = new THREE.Group()
    for (const p of this.selected) {
      const geo = new THREE.SphereGeometry(0.02, 12, 12)
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: SELECT_COLOR, depthTest: false }))
      mesh.position.set(p.position[0], p.position[1], p.position[2])
      mesh.renderOrder = 10
      group.add(mesh)
    }
    this.preview.add(group)
    this.markers = group
  }

  private _clearMarkers(): void {
    if (this.markers === null) return
    this.preview.remove(this.markers)
    this.markers.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
    this.markers = null
  }

  private _clearGhost(): void {
    if (this.ghost !== null) {
      this.preview.remove(this.ghost)
      this._disposeTree(this.ghost)
      this.ghost = null
    }
    const extra = this.preview.children.filter((c) => c !== this.markers && c !== this.guideLine)
    for (const c of extra) {
      this.preview.remove(c)
      this._disposeTree(c)
    }
  }

  private _disposeTree(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Line) {
        o.geometry.dispose()
        const mat = o.material
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat.dispose()
      }
    })
  }

  private _commitFromTyped(dist: number): void {
    if (this.stage.kind !== 'base') return
    const { base, dest } = this.stage
    let dir: [number, number, number]
    if (this.lockAxis !== null) {
      const lockedDir = this._axisDir(this.lockAxis)
      const dotSign = (dest[0] - base[0]) * lockedDir[0]
        + (dest[1] - base[1]) * lockedDir[1]
        + (dest[2] - base[2]) * lockedDir[2]
      const sign = dotSign < 0 ? -1 : 1
      dir = [lockedDir[0] * sign, lockedDir[1] * sign, lockedDir[2] * sign]
    } else {
      dir = [dest[0] - base[0], dest[1] - base[1], dest[2] - base[2]]
    }
    const endpoint = pointAlong(base, dir, dist)
    const tx = endpoint[0] - base[0]
    const ty = endpoint[1] - base[1]
    const tz = endpoint[2] - base[2]
    if (Math.abs(tx) < 1e-9 && Math.abs(ty) < 1e-9 && Math.abs(tz) < 1e-9) {
      if (dist !== 0) {
        this.onToast(t`Move the cursor the way it should go, or lock an axis with an arrow key, then type the distance.`)
      }
      return
    }
    if (this.blocked !== null) return
    this._commitDelta(tx, ty, tz)
  }

  private _commitDelta(dx: number, dy: number, dz: number): void {
    const objects: bigint[] = []
    try {
      for (const g of this._groups()) {
        const local = this._worldDeltaToLocal(g.instance, dx, dy, dz)
        if (local === null) {
          this.onToast(t`This placement cannot move those points.`)
          return
        }
        this.wasmScene.move_object_points(g.object, new BigUint64Array(g.vertices), local[0], local[1], local[2])
        objects.push(g.object)
      }
      for (const p of this.selected) {
        if (p.kind !== 'sketch') continue
        this.wasmScene.move_sketch_vertex(
          p.sketch,
          p.vertex,
          p.position[0] + dx,
          p.position[1] + dy,
          p.position[2] + dz,
        )
      }
    } catch (err) {
      const code = parseKernelErrorCode(err)
      this.onToast(
        kernelErrorMessage(code ?? 'Unknown', err instanceof Error ? err.message : String(err)),
        code ?? undefined,
      )
      return
    }
    this.selected = []
    this._resetMove()
    this._clearMarkers()
    this.onCommit(objects)
  }

  private _resetMove(): void {
    this.stage = { kind: 'idle' }
    this.lockAxis = null
    this.shiftAxisLock = false
    this.typed = ''
    this.blocked = null
    this._clearGhost()
    this._clearGuideLine()
    this.onMeasurementCb('')
    this._drawMarkers()
  }

  private _axisDir(axis: 0 | 1 | 2): [number, number, number] {
    const f = getDrawingAxes(this.wasmScene)
    return axis === 0 ? f.x : axis === 1 ? f.y : f.z
  }

  private _dominantAxis(): 0 | 1 | 2 | null {
    if (this.stage.kind !== 'base') return null
    const { base, dest } = this.stage
    const d: [number, number, number] = [dest[0] - base[0], dest[1] - base[1], dest[2] - base[2]]
    const f = getDrawingAxes(this.wasmScene)
    const dots: [number, number, number] = [
      Math.abs(d[0] * f.x[0] + d[1] * f.x[1] + d[2] * f.x[2]),
      Math.abs(d[0] * f.y[0] + d[1] * f.y[1] + d[2] * f.y[2]),
      Math.abs(d[0] * f.z[0] + d[1] * f.z[1] + d[2] * f.z[2]),
    ]
    const max = Math.max(dots[0], dots[1], dots[2])
    if (max < 1e-9) return null
    if (max === dots[0]) return 0
    if (max === dots[1]) return 1
    return 2
  }

  private _reportMeasurement(base: [number, number, number], dest: [number, number, number]): void {
    const len = Math.hypot(dest[0] - base[0], dest[1] - base[1], dest[2] - base[2])
    this.onMeasurementCb(formatLength(len))
  }

  private _updateGuideLine(): void {
    this._clearGuideLine()
    if (this.stage.kind !== 'base' || this.lockAxis === null) return
    const dir = this._axisDir(this.lockAxis)
    const b = this.stage.base
    const positions = [
      b[0] - dir[0] * GUIDE_HALF_LENGTH, b[1] - dir[1] * GUIDE_HALF_LENGTH, b[2] - dir[2] * GUIDE_HALF_LENGTH,
      b[0] + dir[0] * GUIDE_HALF_LENGTH, b[1] + dir[1] * GUIDE_HALF_LENGTH, b[2] + dir[2] * GUIDE_HALF_LENGTH,
    ]
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: AXIS_COLOR[this.lockAxis] }))
    this.preview.add(line)
    this.guideLine = line
  }

  private _clearGuideLine(): void {
    if (this.guideLine === null) return
    this.preview.remove(this.guideLine)
    this.guideLine.geometry.dispose()
    ;(this.guideLine.material as THREE.Material).dispose()
    this.guideLine = null
  }
}