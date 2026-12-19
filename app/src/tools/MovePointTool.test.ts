/**
 * MovePointTool: pick solid corners (Ctrl adds), then move them the way
 * Move translates a selection — two clicks, arrow-key axis lock, typed length.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import * as THREE from 'three'
import { MovePointTool } from './MovePointTool'
import type { Snap } from './types'
import { setLengthUnit, getLengthUnit, setPrecision, DEFAULT_PRECISION } from '../settings/units'
import type { Scene as WasmScene } from '../wasm/loader'
import type { Ray } from '../viewport/math'

const RAY: Ray = { origin: [0, 0, 5], direction: [0, 0, -1] }

function makeSnap(overrides: Partial<Snap> = {}): Snap {
  return { x: 0, y: 0, z: 0, kind: 'ground', ...overrides }
}

function vertexSnap(x: number, y: number, z: number, object: bigint, vertex: bigint): Snap {
  return makeSnap({ x, y, z, kind: 'endpoint', object, element: vertex, elementKind: 'vertex' })
}

function makeKeyEvent(key: string): KeyboardEvent {
  return { key, preventDefault: () => { /* no-op */ } } as unknown as KeyboardEvent
}

function fakeMesh() {
  return {
    positions: () => new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: () => new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: () => new Uint32Array([0, 1, 2]),
    edge_positions: () => new Float32Array([0, 0, 0, 1, 0, 0]),
    free: vi.fn(),
  }
}

function makeWasmScene(opts: { previewThrows?: string } = {}): WasmScene {
  return {
    axes: vi.fn(() => new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1])),
    pick_sketch_vertex: vi.fn(() => undefined),
    move_object_points: vi.fn(),
    move_object_points_preview: vi.fn(() => {
      if (opts.previewThrows !== undefined) throw new Error(opts.previewThrows)
      return fakeMesh()
    }),
    object_vertex_neighbors: vi.fn(() => new Float64Array([0, 0, 0])),
    instance_pose: vi.fn(() => undefined),
    sketch_plane: vi.fn(() => undefined),
    move_sketch_vertex: vi.fn(),
  } as unknown as WasmScene
}

function makeTool(scene: WasmScene) {
  const preview = new THREE.Group()
  const onCommit = vi.fn()
  const onToast = vi.fn()
  const onMeasurement = vi.fn()
  const tool = new MovePointTool(scene, preview, onCommit, onToast, onMeasurement)
  return { tool, preview, onCommit, onToast, onMeasurement }
}

describe('MovePointTool', () => {
  let priorUnit: ReturnType<typeof getLengthUnit>
  beforeAll(() => {
    priorUnit = getLengthUnit()
    setLengthUnit('m')
    setPrecision(DEFAULT_PRECISION.m, 'm')
  })
  afterAll(() => {
    setLengthUnit(priorUnit)
  })

  it('selects a solid corner, then moves it like Move', () => {
    const scene = makeWasmScene()
    const { tool, onCommit } = makeTool(scene)
    tool.onPointerDown(vertexSnap(1, 1, 1, 7n, 3n), RAY)
    expect(tool.statusHint()).toMatch(/base point/)
    tool.onPointerDown(makeSnap({ x: 1, y: 1, z: 1 }), RAY)
    expect(tool.capturingInput()).toBe(true)
    tool.onPointerMove(makeSnap({ x: 1.4, y: 1, z: 1 }), RAY)
    expect(scene.move_object_points_preview).toHaveBeenCalled()
    tool.onPointerDown(makeSnap({ x: 1.4, y: 1, z: 1 }), RAY)
    expect(scene.move_object_points).toHaveBeenCalledTimes(1)
    const args = (scene.move_object_points as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(args[0]).toBe(7n)
    expect(Array.from(args[1] as BigUint64Array)).toEqual([3n])
    expect(args[2]).toBeCloseTo(0.4)
    expect(args[3]).toBeCloseTo(0)
    expect(args[4]).toBeCloseTo(0)
    expect(onCommit).toHaveBeenCalledWith([7n])
  })

  it('Ctrl adds a second corner and moves both', () => {
    const scene = makeWasmScene()
    const { tool } = makeTool(scene)
    tool.onPointerDown(vertexSnap(0, 0, 1, 7n, 1n), RAY)
    tool.setAddMode(true)
    tool.onPointerDown(vertexSnap(1, 0, 1, 7n, 2n), RAY)
    tool.setAddMode(false)
    tool.onPointerDown(makeSnap({ x: 0, y: 0, z: 1 }), RAY)
    tool.onPointerDown(makeSnap({ x: 0, y: 0, z: 1.5 }), RAY)
    const args = (scene.move_object_points as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(Array.from(args[1] as BigUint64Array).sort()).toEqual([1n, 2n])
    expect(args[4]).toBeCloseTo(0.5)
  })

  it('locks to an axis with an arrow key and commits a typed length', () => {
    const scene = makeWasmScene()
    const { tool } = makeTool(scene)
    tool.onPointerDown(vertexSnap(0, 0, 0, 7n, 1n), RAY)
    tool.onPointerDown(makeSnap({ x: 0, y: 0, z: 0 }), RAY)
    tool.onPointerMove(makeSnap({ x: 0.2, y: 0.1, z: 0 }), RAY)
    tool.onKey(makeKeyEvent('ArrowRight'))
    tool.onKey(makeKeyEvent('2'))
    tool.onKey(makeKeyEvent('Enter'))
    const args = (scene.move_object_points as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(args[2]).toBeCloseTo(2)
    expect(args[3]).toBeCloseTo(0)
    expect(args[4]).toBeCloseTo(0)
  })

  it('shows a blocked hover hint when the kernel preview refuses', () => {
    const scene = makeWasmScene({ previewThrows: 'SelfIntersecting: folds' })
    const { tool } = makeTool(scene)
    tool.onPointerDown(vertexSnap(1, 1, 1, 7n, 3n), RAY)
    tool.onPointerDown(makeSnap({ x: 1, y: 1, z: 1 }), RAY)
    tool.onPointerMove(makeSnap({ x: 2, y: 2, z: 2 }), RAY)
    expect(tool.hoverHint()).toBeTruthy()
    tool.onPointerDown(makeSnap({ x: 2, y: 2, z: 2 }), RAY)
    expect(scene.move_object_points).not.toHaveBeenCalled()
  })
})
