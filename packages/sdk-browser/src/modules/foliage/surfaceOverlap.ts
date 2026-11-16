import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { transformAffinePointFrom } from '../../../../math/src/vector/transformFrom.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import type { Meets } from './copyIndex.ts'
import type { BoxQuery } from './surfaceInputs.ts'
import type { SurfaceOverlap } from './surfaceQueries.ts'
import {
  eachWorld,
  forgetTested,
  OWN,
  testOne,
  type Models,
  type SurfaceWalk,
} from './surfaceWalk.ts'
import { boxOverlap } from './surfaceTree.ts'

/** Scratch: the query's box in a model's or a tile's frame, read before the next is made there;
 *  its box in an object's own frame, read through the object's walk; a corner taken by a matrix; a
 *  world into a tile's frame, and a tile's into the world. */
const bounds = new Float64Array(6),
  ownBounds = new Float64Array(6),
  corner = new Float64Array(3),
  toTile = new Float64Array(16),
  toWorld = new Float64Array(16)

/** The box of the points `corners`, each taken by `m` (`transformAffinePointFrom`), into `out`. */
function boundsOf(out: Float64Array, corners: BoxQuery['box']['corners'], m: ArrayLike<number>) {
  out.fill(Infinity, 0, 3).fill(-Infinity, 3)
  for (let k = 0; k < corners.length; k++) {
    transformAffinePointFrom(corner, 0, m, corners[k], 0)
    for (let a = 0; a < 3; a++) {
      out[a] = Math.min(out[a], corner[a])
      out[3 + a] = Math.max(out[3 + a], corner[a])
    }
  }
  return out
}

/** Whether the box `a`, six numbers, meets the box at word `at` of `boxes`: a NaN bound meets
 *  nothing. */
function meet(a: ArrayLike<number>, boxes: ArrayLike<number>, at = 0) {
  for (let k = 0; k < 3; k++)
    if (!(a[k] <= boxes[at + 3 + k] && boxes[at + k] <= a[3 + k])) return false
  return true
}

/** The first triangle the model `walk` tests holds at the world `placed` — copy `index`'s, `OWN`
 *  its own; `back` the world's inverse — the box meets, or `null`: the box in the model's frame
 *  against the surface's box, in each tile's against its tree, each leaf's triangles brought to the
 *  world and tested there. */
function metAt(
  walk: SurfaceWalk,
  box: BoxQuery['box'],
  index: number,
  back: Float64Array,
  placed: Float64Array,
): SurfaceOverlap | null {
  const { model, held, collides } = walk.tested
  if (!meet(boundsOf(bounds, box.corners, back), held.box)) return null
  for (let k = 0; k < held.tiles.length; k++) {
    const tile = held.tiles[k]
    if (collides && !collides.holds(tile.node)) continue
    multiplyMatrix4(toTile, tile.inverse as Float64Array, back)
    const cull = boundsOf(bounds, box.corners, toTile)
    if (!meet(cull, tile.tree.boxes)) continue
    multiplyMatrix4(toWorld, placed, tile.placement as Float64Array)
    const rank = boxOverlap(tile.tree, cull, box, toWorld)
    if (rank < 0) continue
    const met: SurfaceOverlap = {
      object: model,
      triangle: tile.first + rank,
      node: tile.node,
      material: tile.material,
    }
    // A copy's rank where a copy was met; a placement's answer names none.
    if (index !== OWN) met.instanceId = index
    return met
  }
  return null
}

/** The box under way's own box in an object's frame, `back` that frame's inverse. */
function boxInto(walk: SurfaceWalk, back: Float64Array) {
  boundsOf(ownBounds, walk.asked.query!.box.corners, back)
}

/** Whether the box under way meets, in an object's frame, the copy's box at word `at` of `boxes`:
 *  a copy whose box it misses is passed by. */
const boxMeets: Meets = (boxes, at) => meet(ownBounds, boxes, at)

/** The box under way against the model tested at one of its worlds: the walk ends once it met. */
function boxWorld(walk: SurfaceWalk, index: number, back: Float64Array, placed: Float64Array) {
  const { asked } = walk
  asked.found = metAt(walk, asked.query!.box, index, back, placed)
  return asked.found !== null
}

/** The box under way against `model`, where it is tested and nothing was met before: `this` the
 *  world's record of the query, as `forEach` hands it. */
function boxModel(this: SurfaceWalk, model: Model) {
  const { asked } = this
  if (asked.found === null && testOne(this, model, asked.query!.options))
    eachWorld(this, boxInto, boxMeets, boxWorld)
}

/**
 * The first triangle of the surfaces the scene's models hold the box meets, at once
 * (`world.overlapNow`, the reference's `OverlapBlockingTestByChannel` against complex collision):
 * each model as `raycastNow` tests it (`testOne`, `./surfaceWalk.ts`), at each of its worlds — a
 * model's instances at each copy drawn whose box the box's own meets in the object's frame
 * (`copyIndex.ts`) —, a tile whose node collides with nothing passed by; `null` for none. The box is
 * checked at its door (`boxQuery`) and tested in the world, each leaf's triangles brought there,
 * exact under any placement; no world more is looked at once one met it. The walk makes nothing,
 * its records the world's own (`walk`, written over): what is made is the answer. No model is held
 * past the query, one that throws included.
 */
export function overlapNow(
  models: Models,
  query: BoxQuery,
  walk: SurfaceWalk,
): SurfaceOverlap | null {
  const { asked } = walk
  asked.query = query
  asked.found = null
  try {
    models.forEach(boxModel, walk)
    return asked.found
  } finally {
    forgetTested(walk)
    asked.query = undefined
    asked.found = null
  }
}
