/**
 * HoleTool — draw a circle, then bore it through every solid it meets.
 *
 * The gesture is Circle's: click the center, click or type the radius.
 * The commit pushes that circle (never pulls) far enough to pass every
 * object in that one direction, and subtracts the cutter from each solid
 * it touches. One undo step.
 */

import { t } from '@lingui/core/macro'
import * as THREE from 'three'
import type { Tool, Snap, SnapConstraint, EditContext, OnMeasurement } from './types'
import type { Ray } from '../viewport/math'
import type { Scene as WasmScene } from '../wasm/loader'
import type { V3 } from '../viewport/geoHelpers'
import { CircleTool, type CircleCommitResult } from './CircleTool'
import type { FaceEligible } from './faceDraw'
import { boreHole, holeWouldCut, type HoleCircle, type HoleSource } from './holeCut'
import { inHistoryBracket } from './transformSelection'
import { parseKernelErrorCode, kernelErrorMessage } from '../kernelErrors'

export type OnHoleCommit = (objectIds: bigint[]) => void
export type OnToast = (message: string, code?: string) => void

export class HoleTool implements Tool {
  readonly followsViewPlane = true
  readonly name = 'Hole'
  readonly dragCommits = true

  private readonly wasmScene: WasmScene
  private readonly circle: CircleTool
  private readonly onCommit: OnHoleCommit
  private readonly onToast: OnToast
  private readonly onMeasurement: OnMeasurement
  private camera: V3 | null = null
  private lastCircle: HoleCircle | null = null
  private pendingSource: HoleSource | null = null
  private holed = false

  constructor(
    wasmScene: WasmScene,
    previewGroup: THREE.Group,
    onCommit: OnHoleCommit,
    onToast: OnToast,
    onMeasurement: OnMeasurement = () => { /* no-op */ },
  ) {
    this.wasmScene = wasmScene
    this.onCommit = onCommit
    this.onToast = onToast
    this.onMeasurement = onMeasurement
    this.circle = new CircleTool(
      wasmScene,
      previewGroup,
      (result) => this._onSketch(result),
      onToast,
      (objectId) => this._onFace(objectId),
      (text, opts) => this._report(text, opts),
    )
  }

  lastSnap: Snap | null = null

  updateCamera(camera: THREE.Camera): void {
    this.circle.updateCamera(camera)
    this.camera = [camera.position.x, camera.position.y, camera.position.z]
  }

  updateDiskScale(camera: THREE.Camera, worldPerPixel: (dist: number) => number): void {
    this.circle.updateDiskScale(camera, worldPerPixel)
  }

  activate(): void {
    this.circle.activate()
  }

  onPointerLeave(): void {
    this.circle.onPointerLeave()
  }

  setEditContext(ctx: EditContext): void {
    this.circle.setEditContext(ctx)
  }

  setFaceEligibility(pred: FaceEligible | null): void {
    this.circle.setFaceEligibility(pred)
  }

  snapConstraint(ray: Ray): SnapConstraint | null {
    return this.circle.snapConstraint(ray)
  }

  snapProjected(): boolean {
    return this.circle.snapProjected()
  }

  drawPlaneState() {
    return this.circle.drawPlaneState()
  }

  togglePlanePin(): void {
    this.circle.togglePlanePin()
  }

  pinnablePlane() {
    return this.circle.pinnablePlane()
  }

  customPipPlane() {
    return this.circle.customPipPlane()
  }

  pinCustomCandidate(): void {
    this.circle.pinCustomCandidate()
  }

  customPipTtl(): number | null {
    return this.circle.customPipTtl()
  }

  planeKeyReleases(key: string): boolean {
    return this.circle.planeKeyReleases(key)
  }

  capturingInput(): boolean {
    return this.circle.capturingInput()
  }

  hasArmedGesture(): boolean {
    return this.circle.hasArmedGesture()
  }

  capturesKey(key: string): boolean {
    return this.circle.capturesKey(key)
  }

  disarmRetype(): void {
    this.circle.disarmRetype()
  }

  endRetype(): void {
    this.circle.endRetype()
  }

  onDocumentReset(): void {
    this.circle.onDocumentReset()
  }

  toggleDetached(): void {
    this.circle.toggleDetached()
  }

  statusHint(): string {
    if (this.circle.capturingInput()) {
      return t`Click to set the radius — or type an exact radius. The hole is pushed through every solid it meets.`
    }
    return t`Click the hole's center — on the ground plane or any face or sketch.`
  }

  onPointerMove(snap: Snap | null, ray: Ray): void {
    this.circle.onPointerMove(snap, ray)
    this.lastSnap = this.circle.lastSnap
    this._syncBlocked()
  }

  onPointerDown(snap: Snap | null, ray: Ray): void {
    const pending = this.circle.pendingCircle()
    if (pending !== null && !holeWouldCut(this.wasmScene, pending, this.camera)) {
      this._reportBlocked()
      return
    }
    if (pending !== null) {
      this.lastCircle = pending
      this._commitHole(() => this.circle.onPointerDown(snap, ray))
      return
    }
    this.circle.onPointerDown(snap, ray)
  }

  onKey(ev: KeyboardEvent): void {
    const pending = this.circle.pendingCircle()
    const commitKey = ev.key === 'Enter' && pending !== null
    if (commitKey && pending !== null && !holeWouldCut(this.wasmScene, pending, this.camera)) {
      this._reportBlocked()
      return
    }
    if (commitKey && pending !== null) {
      this.lastCircle = pending
      this._commitHole(() => this.circle.onKey(ev))
      return
    }
    this.circle.onKey(ev)
  }

  cancel(): void {
    this.circle.cancel()
  }

  park(): void {
    this.circle.park()
  }

  private _commitHole(draw: () => void): void {
    this.holed = false
    this.pendingSource = null
    try {
      inHistoryBracket(this.wasmScene, t`Hole`, () => {
        draw()
        if (!this.holed) {
          throw new Error('NothingRemoved: the hole misses every solid')
        }
      })
    } catch (err) {
      const code = parseKernelErrorCode(err)
      const rawMsg = err instanceof Error ? err.message : String(err)
      this.onToast(kernelErrorMessage(code ?? 'Unknown', rawMsg), code ?? undefined)
    }
    this.circle.disarmRetype()
    this.circle.cancel()
  }

  private _onSketch(result: CircleCommitResult): void {
    const circle = this.lastCircle
    if (circle === null) return
    const region = result.regionsCreated[0] ?? Array.from(this.wasmScene.sketch_regions(result.sketchHandle))[0]
    if (region === undefined) return
    this.pendingSource = { kind: 'sketch', sketch: result.sketchHandle, region }
    this._bore(this.pendingSource, circle)
  }

  private _onFace(objectId: bigint): void {
    const circle = this.lastCircle
    if (circle === null) return
    const n = circle.normal
    const origin: V3 = [
      circle.center[0] + n[0] * 1e-4,
      circle.center[1] + n[1] * 1e-4,
      circle.center[2] + n[2] * 1e-4,
    ]
    const pick = this.wasmScene.pick_face(origin[0], origin[1], origin[2], -n[0], -n[1], -n[2])
    if (pick === undefined) {
      const back = this.wasmScene.pick_face(origin[0], origin[1], origin[2], n[0], n[1], n[2])
      if (back === undefined) return
      this.pendingSource = { kind: 'face', object: back.object(), face: back.face(), instance: back.instance() ?? null }
    } else {
      this.pendingSource = { kind: 'face', object: pick.object(), face: pick.face(), instance: pick.instance() ?? null }
    }
    void objectId
    this._bore(this.pendingSource, circle)
  }

  private _bore(source: HoleSource, circle: HoleCircle): void {
    const cut = boreHole(this.wasmScene, source, circle, this.camera)
    this.holed = true
    this.onCommit(cut)
  }

  private _syncBlocked(): void {
    const pending = this.circle.pendingCircle()
    if (pending === null) return
    if (!holeWouldCut(this.wasmScene, pending, this.camera)) this._reportBlocked()
  }

  private _reportBlocked(): void {
    this.onMeasurement(t`The hole misses every solid.`)
  }

  private _report(text: string, opts?: Parameters<OnMeasurement>[1]): void {
    const pending = this.circle.pendingCircle()
    if (pending !== null && !holeWouldCut(this.wasmScene, pending, this.camera)) {
      this._reportBlocked()
      return
    }
    this.onMeasurement(text, opts)
  }
}
