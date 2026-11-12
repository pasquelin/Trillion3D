import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { transformAffinePointFrom } from '../../../math/src/vector/transformFrom.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import type { Meets } from './copyIndex.ts'
import type { BoxQuery } from './surfaceInputs.ts'
import type { SurfaceOverlap } from './surfaceQueries.ts'
import { eachWorld, forgetTested, one, OWN, testOne, type Models } from './surfaceWalk.ts'
import { boxOverlap } from './surfaceTree.ts'

/** Scratch: the box `boundsOf` makes, read before its next call; the query's box in an object's own
 *  frame; a corner taken by a matrix; a world into a tile's frame, and a tile's into the world. */
const bounds = new Float64Array(6),
  ownBounds = new Float64Array(6),
  corner = new Float64Array(3),
  toTile = new Float64Array(16),
  toWorld = new Float64Array(16)

/** The box of the points `corners`, each taken by `m`, into `bounds`: each corner from its array
 *  to `corner` (`transformAffinePointFrom`, the bits of `transformAffinePoint`), no number through
 *  a call. */
function boundsOf(corners: BoxQuery['box']['corners'], m: ArrayLike<number>) {
  bounds.fill(Infinity, 0, 3).fill(-Infinity, 3)
  for (let k = 0; k < corners.length; k++) {
    transformAffinePointFrom(corner, 0, m, corners[k], 0)
    for (let a = 0; a < 3; a++) {
      bounds[a] = Math.min(bounds[a], corner[a])
      bounds[3 + a] = Math.max(bounds[3 + a], corner[a])
    }
  }
  return bounds
}

/** Whether the box `a`, six numbers, meets the box at word `at` of `boxes`: a NaN bound meets
 *  nothing. */
function meet(a: ArrayLike<number>, boxes: ArrayLike<number>, at = 0) {
  for (let k = 0; k < 3; k++)
    if (!(a[k] <= boxes[at + 3 + k] && boxes[at + k] <= a[3 + k])) return false
  return true
}

/** The first triangle the model tested (`one`) holds at the world `placed` — copy `index`'s, `OWN`
 *  its own; `back` the world's inverse — the box meets, or `null`: the box in the model's frame
 *  against the surface's box, in each tile's against its tree, each leaf's triangles brought to the
 *  world and tested there. */
function metAt(
  box: BoxQuery['box'],
  index: number,
  back: Float64Array,
  placed: Float64Array,
): SurfaceOverlap | null {
  const { model, held, collides } = one
  if (!meet(boundsOf(box.corners, back), held.box)) return null
  for (let k = 0; k < held.tiles.length; k++) {
    const tile = held.tiles[k]
    if (collides && !collides.holds(tile.node)) continue
    multiplyMatrix4(toTile, tile.inverse as Float64Array, back)
    const cull = boundsOf(box.corners, toTile)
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

/** The box under way (`overlapNow`) and the first triangle it met: one record, written over at each
 *  query. */
const asked: { query: BoxQuery | undefined; found: SurfaceOverlap | null } = {
  query: undefined,
  found: null,
}

/** The box under way's own box in an object's frame, `back` that frame's inverse. */
function boxInto(back: Float64Array) {
  const b = boundsOf(asked.query!.box.corners, back)
  for (let k = 0; k < 6; k++) ownBounds[k] = b[k]
}

/** Whether the box under way meets, in an object's frame, the copy's box at word `at` of `boxes`:
 *  a copy whose box it misses is passed by. */
const boxMeets: Meets = (boxes, at) => meet(ownBounds, boxes, at)

/** The box under way against the model tested at one of its worlds: the walk ends once it met. */
function boxWorld(index: number, back: Float64Array, placed: Float64Array) {
  asked.found = metAt(asked.query!.box, index, back, placed)
  return asked.found !== null
}

/** The box under way against `model`, where it is tested and nothing was met before. */
function boxModel(model: Model) {
  if (asked.found === null && testOne(model, asked.query!.options))
    eachWorld(boxInto, boxMeets, boxWorld)
}

/**
 * The first triangle of the surfaces the scene's models hold the box meets, at once
 * (`world.overlapNow`, the reference's `OverlapBlockingTestByChannel` against complex collision):
 * each model as `raycastNow` tests it (`testOne`, `./surfaceWalk.ts`), at each of its worlds — a
 * model's instances at each copy drawn whose box the box's own meets in the object's frame
 * (`copyIndex.ts`) —, a tile whose node collides with nothing passed by; `null` for none. The box is
 * checked at its door (`boxQuery`) and tested in the world, each leaf's triangles brought there,
 * exact under any placement; no world more is looked at once one met it. The walk makes nothing:
 * what is made is the answer.
 */
export function overlapNow(models: Models, query: BoxQuery): SurfaceOverlap | null {
  asked.query = query
  asked.found = null
  models.forEach(boxModel)
  forgetTested()
  const found = asked.found
  asked.query = undefined
  asked.found = null
  return found
}
