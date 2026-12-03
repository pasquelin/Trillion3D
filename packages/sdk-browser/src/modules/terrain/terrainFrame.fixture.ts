import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Terrain, stateOf, type TerrainOptions } from './terrain.ts'
import { terrainFrame, type TerrainSources } from './frame.ts'
import { positionKeys, sideVertices } from './terrain.fixture.ts'
import type { HeldComponent } from './component.ts'
import { collapseSide, levelLists } from './levelMesh.ts'
import { createFrameBudget, type FrameBudget } from '../../geometry/integration/frameBudget.ts'

/** What a mesh `waiting` on its hand-over is drawn from, and every other. */
const BEFORE = { drawn: 'the level it wore' },
  WORN = { drawn: 'the level it wears' }

/** A budget no build waits on. */
const UNBOUNDED = createFrameBudget(Infinity)

/** The views' eyes alone: a terrain no page's source streams. */
export const VIEWS_ONLY: TerrainSources = { views: true, points: [], count: 0 }

/** A terrain of `options` with no world: a mesh in `waiting` is drawn from the level it wore, any
 *  other from the one it wears; `frame` chooses its levels for an eye at `eye` at `scale`, its
 *  builds spending `budget`, streamed by `sources` — the eye alone by default. */
export function bareTerrain(options: TerrainOptions) {
  const waiting = new Set<Mesh>()
  const terrain = new Terrain(options, (mesh) => (waiting.has(mesh) ? BEFORE : WORN))
  const frame = (
    eye: [number, number, number],
    scale = 1000,
    perspective = true,
    budget: FrameBudget = UNBOUNDED,
    sources: TerrainSources = VIEWS_ONLY,
  ) => terrainFrame(stateOf(terrain), [{ eye, scale, perspective }], sources, budget)
  return { terrain, waiting, frame, state: stateOf(terrain) }
}

/** The side of a component `(x, z)` facing each neighbour, and the side facing back. */
const ACROSS = [
  [0, -1, 0, 2],
  [1, 0, 1, 3],
  [0, 1, 2, 0],
  [-1, 0, 3, 1],
] as const

/** The points on side `side` of each level `held` may draw now, as sets of keys: each vertex's
 *  position and normal. */
function sideKeys(held: HeldComponent, side: number, quad: number, grain: number): Set<string>[] {
  const sets: Set<string>[] = [],
    corner = [held.x * grain * quad, held.z * grain * quad] as const
  for (const level of [held.level, held.previous]) {
    const kept = level >= 0 ? held.kept[level] : undefined
    if (!kept) continue
    const vertices = sideVertices(kept.lists.positions, side, corner, grain * quad)
    const normals = positionKeys(kept.lists.normals, vertices)
    sets.push(
      new Set(positionKeys(kept.lists.positions, vertices).map((at, k) => `${at}|${normals[k]}`)),
    )
  }
  return sets
}

/** Asserts every kept level of `state` holds the lists a build anew makes, its sides collapsed as
 *  they are: positions and normals, bit for bit. */
export function assertFresh(state: ReturnType<typeof bareTerrain>['state']) {
  for (const held of state.held)
    for (const kept of held?.kept ?? []) {
      if (!kept) continue
      const fresh = levelLists(state.data, held!.x, held!.z, kept.level)
      kept.edges.forEach(
        (edge, side) => edge >= 0 && collapseSide(state.data, fresh, kept.place, side, edge),
      )
      const where = `${held!.x},${held!.z} level ${kept.level}`
      assert.deepEqual(kept.lists.positions, fresh.positions, where)
      assert.deepEqual(kept.lists.normals, fresh.normals, where)
    }
}

/** Asserts no crack nor shading seam: on every side two held components share, each level either
 *  may draw holds the very points, and the very normals at them, each level of the other may
 *  draw. */
export function assertStitched(terrain: Terrain) {
  const state = stateOf(terrain),
    { grid } = state.data
  let sides = 0
  for (const held of state.held) {
    if (!held) continue
    for (const [dx, dz, side, back] of ACROSS) {
      const x: number = held.x + dx,
        z: number = held.z + dz
      if (x < 0 || z < 0 || x >= grid.componentsX || z >= grid.componentsZ) continue
      const other: HeldComponent | undefined = state.held[z * grid.componentsX + x]
      if (!other) continue
      for (const mine of sideKeys(held, side, grid.quad, grid.grain))
        for (const theirs of sideKeys(other, back, grid.quad, grid.grain))
          assert.deepEqual(mine, theirs, `${held.x},${held.z} side ${side}`)
      sides++
    }
  }
  return sides
}
