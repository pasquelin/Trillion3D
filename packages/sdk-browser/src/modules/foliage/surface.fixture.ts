// What the tests of the surfaces share: a tile's surface as the compiler writes it
// (`physics_cook/surface.rs`), the cook of a model of one floor collider served to the page, and
// the world's queries at once over a world's modules.
import type { TestContext } from 'node:test'
import { JOLT_COMMIT } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { worldSceneMethods } from '../../session/world/sceneMethods.ts'
import type { createWorldModules } from '../../session/world/worldModules.ts'
import type { Guides } from '../guides/engine.ts'

/** The world's queries at once over `modules`, as the world makes them (`worldMethods`), over a
 *  scene of no model: whether the foliage runs is the modules' own word (`WorldModules.runs`). */
export function queriesOver(modules: ReturnType<typeof createWorldModules>) {
  const runtime = {
    moveNamed: () => {},
    explorer: null,
    models: new Set<LoadedModel>(),
    opened: async () => false,
    leftBehind: () => undefined,
  }
  return worldSceneMethods(
    () => ({}) as never,
    {} as HTMLCanvasElement,
    () => null,
    runtime,
    () => undefined,
    {} as Guides,
    modules.page,
    () => modules.runs('foliage'),
  )
}

/** The bytes of a surface as the compiler writes them: its head, its floats, its ranks. */
export function surfaceBytes(
  positions: readonly number[],
  indices: readonly number[],
  version = 1,
) {
  const view = new DataView(new ArrayBuffer(16 + 4 * (positions.length + indices.length)))
  ;[0x46533354, version, positions.length / 3, indices.length / 3].forEach((word, k) =>
    view.setUint32(4 * k, word, true),
  )
  positions.forEach((value, k) => view.setFloat32(16 + 4 * k, value, true))
  indices.forEach((rank, k) => view.setUint32(16 + 4 * (positions.length + k), rank, true))
  return new Uint8Array(view.buffer)
}

/** A 2 × 2 m floor at y 0, over x and z from -1 to 1. */
export const FLOOR = [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]
export const FLOOR_TRIANGLES = [0, 1, 2, 0, 2, 3]

/** Node `node` placing the floor collider `y` up, `scale` times as wide along x and z. */
export const floorAt = (node: number, y: number, scale: number) => ({
  ...{ node, collider: 0, position: [0, y, 0] },
  ...{ rotation: [0, 0, 0, 1], scale: [scale, 1, scale] },
})

/** What a test serves: its tile's surface, the nodes placing its collider, how late a tile's file
 *  comes. */
type Served = { surface?: object | null; instances?: ReturnType<typeof floorAt>[]; delay?: number }

/** The surface a tile names by default: its address, its digest, its size. */
const SURFACE = { url: 'objects/floor-surface.bin', sha256: 'b'.repeat(64), bytes: 88 }

/** The cook of a model whose one floor collider `instances` place — by default node 3 2 up, node 4
 *  4 up and twice as wide —, its tile's `surface` as given (`null`: none), each tile's file served
 *  `delay` ms after it is asked; the files served, those fetched counted. */
export function served(t: TestContext, options: Served = {}) {
  const { surface = SURFACE, instances = [floorAt(3, 2, 1), floorAt(4, 4, 2)], delay = 0 } = options
  const tile = {
    ...{ url: 'objects/floor.bin', sha256: 'a'.repeat(64), bytes: 64, triangles: 2 },
    bounds: [-1, 0, -1, 1, 0, 1],
    ...(surface && { surface }),
  }
  const collider = { kind: 'mesh', primitive: 0, material: 7, tolerance: 0, hausdorff: 0 }
  const physics = {
    ...{ formatVersion: 2, jolt: JOLT_COMMIT },
    colliders: [{ ...collider, triangles: 2, tiles: [tile] }],
    instances,
  }
  const fetched: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    fetched.push(url.split('/').pop()!)
    if (url.endsWith('physics.json')) return new Response(JSON.stringify(physics))
    if (delay) await new Promise((done) => setTimeout(done, delay))
    return new Response(surfaceBytes(FLOOR, FLOOR_TRIANGLES).slice())
  })
  return fetched
}
