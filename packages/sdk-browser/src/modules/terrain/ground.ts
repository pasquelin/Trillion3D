import { clamp } from '../../../../math/src/scalar/reals.ts'
import { componentRank, terrainRefusal } from './grid.ts'
import type { TerrainSamples } from './samples.ts'
import type { TerrainState } from './state.ts'
import type { HeldComponent } from './component.ts'

/**
 * A TERRAIN'S GROUND AT A POINT OF THE WORLD: the height of the surface its meshes draw under a
 * world point (`Terrain.heightAt`), and the wait for its collision there (`Terrain.solidAt`).
 */

/** The height of `data`'s surface at local `(x, z)` (metres), the nearest edge's past its edge: on
 *  the two triangles of its quad, cut along the diagonal from its sample nearest the origin to the
 *  farthest, as its meshes and its collision cut them (`levelMesh.ts`, `levelIndices`)
 *  (`localHeightInto`). */
export function localHeight(data: TerrainSamples, x: number, z: number) {
  pointAt[0] = x
  pointAt[2] = z
  localHeightInto(heightAt, data, pointAt)
  return heightAt[0]!
}

/** The point and the height `localHeight` hands across, in place. */
const pointAt = new Float64Array(3),
  heightAt = new Float64Array(1)

/** `localHeight` at local `at` (x at 0, z at 2), into `out[0]`: no number crosses the call, so a
 *  caller the optimiser does not inline it into — a frame's own, about the eye — boxes none.
 *  Allocates nothing. */
export function localHeightInto(out: Float64Array, data: TerrainSamples, at: ArrayLike<number>) {
  const { grid, heights } = data,
    fx = clamp(at[0]! / grid.quad, 0, grid.samplesX - 1),
    fz = clamp(at[2]! / grid.quad, 0, grid.samplesZ - 1),
    i = Math.min(Math.floor(fx), grid.samplesX - 2),
    j = Math.min(Math.floor(fz), grid.samplesZ - 2),
    u = fx - i,
    v = fz - j,
    k = j * grid.samplesX + i
  const h00 = heights[k]!,
    h10 = heights[k + 1]!,
    h01 = heights[k + grid.samplesX]!,
    h11 = heights[k + grid.samplesX + 1]!
  out[0] =
    u >= v ? h00 + u * (h10 - h00) + v * (h11 - h10) : h00 + v * (h01 - h00) + u * (h11 - h01)
}

/** Steps at most, and the share of a quad within which, the ground under a world's vertical is
 *  sought on a terrain turned about x or z (`groundUnder`). */
const GROUND_STEPS = 32,
  GROUND_TOLERANCE = 1e-9

/**
 * The ground of `data` under the world's vertical through world `(x, z)`, `inverse` its terrain's
 * world matrix inverted: the world's height there into `out[0]`, the local point met into `out[1]`
 * and `out[2]`; whether it lies on the terrain. In the terrain's metres the vertical is the line
 * `a + y · d` of the world's heights `y` (`a` its point at y 0, `d` the world's up), and the ground's
 * height the `y` whose point lies on the surface (`localHeight`): read at once on a terrain kept
 * upright, sought by secant steps on one turned about x or z, whose vertical crosses the ground
 * slanted. A terrain stood on its side has no height under a vertical. Allocates nothing.
 */
export function groundUnder(
  out: Float64Array,
  data: TerrainSamples,
  inverse: ArrayLike<number>,
  x: number,
  z: number,
) {
  const { grid } = data
  const ax = inverse[0]! * x + inverse[8]! * z + inverse[12]!,
    ay = inverse[1]! * x + inverse[9]! * z + inverse[13]!,
    az = inverse[2]! * x + inverse[10]! * z + inverse[14]!,
    dx = inverse[4]!,
    dy = inverse[5]!,
    dz = inverse[6]!
  if (!(Math.abs(dy) > 1e-12)) return false
  // `y = (h(a + y · d) - a.y) / d.y`: one step where the vertical is the terrain's own.
  let before = 0,
    y = (localHeight(data, ax, az) - ay) / dy,
    miss = y
  const tolerance = GROUND_TOLERANCE * grid.quad
  if (dx !== 0 || dz !== 0)
    for (let k = 0; k < GROUND_STEPS; k++) {
      const off = (localHeight(data, ax + y * dx, az + y * dz) - ay) / dy - y
      if (!(Math.abs(off) > tolerance * (1 + Math.abs(y)))) break
      const next = off === miss ? y + off : y - (off * (y - before)) / (off - miss)
      before = y
      miss = off
      y = next
    }
  const lx = ax + y * dx,
    lz = az + y * dz
  out[0] = y
  out[1] = lx
  out[2] = lz
  return (
    lx >= 0 &&
    lz >= 0 &&
    lx <= (grid.samplesX - 1) * grid.quad &&
    lz <= (grid.samplesZ - 1) * grid.quad
  )
}

/** The rank of the component of `data` over local `(x, z)`, on the terrain: its far edges its
 *  last components'. */
export function componentUnder(data: TerrainSamples, x: number, z: number) {
  const { grid } = data,
    side = grid.grain * grid.quad
  return componentRank(
    grid,
    Math.min(Math.floor(x / side), grid.componentsX - 1),
    Math.min(Math.floor(z / side), grid.componentsZ - 1),
  )
}

/** Whether `data` draws its surface at local `(x, z)`, on the terrain: neither a hole nor an absent
 *  component. */
export function drawsAt(data: TerrainSamples, x: number, z: number) {
  const { grid } = data,
    i = Math.min(Math.floor(x / grid.quad), grid.samplesX - 2),
    j = Math.min(Math.floor(z / grid.quad), grid.samplesZ - 2)
  return !data.holes[j * (grid.samplesX - 1) + i] && data.present[componentUnder(data, x, z)] === 1
}

/** What waits for a component's collision (`Terrain.solidAt`). */
export type SolidWaiter = { resolve(): void; reject(error: unknown): void }

/** Whether the collision of `held` is in its terrain's scene: its body made at the physics' next
 *  frame, before its next step. */
const solid = (state: TerrainState, held: HeldComponent | undefined) =>
  held?.collider?.parent === state.root

/** A promise of component `rank`'s collision in the scene of the terrain `state` holds: kept now,
 *  else waited for by `collisionJoined`. */
export function solidWait(state: TerrainState, rank: number) {
  if (solid(state, state.held[rank])) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const waiting = (state.solid ??= new Map())
    const list = waiting.get(rank)
    if (list) list.push({ resolve, reject })
    else waiting.set(rank, [{ resolve, reject }])
  })
}

/** `held`'s collision joined its terrain's scene (`builds.ts`): what waits for it is told. Nothing
 *  while nothing waits. */
export function collisionJoined(state: TerrainState, held: HeldComponent) {
  const waiting = state.solid
  if (!waiting) return
  const rank = componentRank(state.data.grid, held.x, held.z),
    list = waiting.get(rank)
  if (!list) return
  waiting.delete(rank)
  if (!waiting.size) state.solid = null
  for (const waiter of list) waiter.resolve()
}

/** The refusal of a wait for the collision of a terrain gone for good (`solidAbandoned`): what is
 *  waiting as it goes, and every wait asked after (`Terrain.solidAt`). */
export const solidAbandonedRefusal = () =>
  terrainRefusal('disposed before its collision was loaded')

/** The terrain `state` holds left its world for good (`dispose`, `destroy`): what waits for its
 *  collision is refused, `INVALID_TERRAIN`, and it is marked `left`, so every wait asked from then
 *  on is refused as well (`Terrain.solidAt`). */
export function solidAbandoned(state: TerrainState) {
  state.left = true
  const waiting = state.solid
  if (!waiting) return
  state.solid = null
  const error = solidAbandonedRefusal()
  for (const list of waiting.values()) for (const waiter of list) waiter.reject(error)
}
