import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { transformAffinePoint } from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import type { Meets } from './copyIndex.ts'
import type { BoxQuery } from './surfaceInputs.ts'
import { eachWorld, tested, type SurfaceOverlap, type Tested } from './surfaceQueries.ts'
import { boxOverlap } from './surfaceTree.ts'

/** Scratch: the box `boundsOf` makes, read before its next call; the query's box in an object's own
 *  frame; a corner taken by a matrix; a world into a tile's frame, and a tile's into the world. */
const bounds = [0, 0, 0, 0, 0, 0],
  ownBounds = [0, 0, 0, 0, 0, 0],
  corner = [0, 0, 0],
  toTile = new Float64Array(16),
  toWorld = new Float64Array(16)

/** The box of the points `corners`, each taken by `m`, into `bounds`. */
function boundsOf(corners: BoxQuery['box']['corners'], m: ArrayLike<number>) {
  bounds.fill(Infinity, 0, 3).fill(-Infinity, 3)
  for (let k = 0; k < corners.length; k++) {
    const c = corners[k]
    transformAffinePoint(corner, m, c[0], c[1], c[2])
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

/** The first triangle `tested`'s surface holds at the world `placed` — copy `index`'s, `back` its
 *  inverse — the box meets, or `null`: the box in the model's frame against the surface's box, in
 *  each tile's against its tree, each leaf's triangles brought to the world and tested there. */
function metAt(
  { model, held, collides }: Tested,
  box: BoxQuery['box'],
  index: number | undefined,
  back: Float64Array,
  placed: Float64Array,
): SurfaceOverlap | null {
  if (!meet(boundsOf(box.corners, back), held.box)) return null
  for (const tile of held.tiles) {
    if (collides && !collides.holds(tile.node)) continue
    multiplyMatrix4(toTile, tile.inverse as Float64Array, back)
    const cull = boundsOf(box.corners, toTile)
    if (!meet(cull, tile.tree.boxes)) continue
    multiplyMatrix4(toWorld, placed, tile.placement as Float64Array)
    const rank = boxOverlap(tile.tree, cull, box, toWorld)
    if (rank < 0) continue
    return {
      object: model,
      ...(index !== undefined && { instanceId: index }),
      triangle: tile.first + rank,
      node: tile.node,
      material: tile.material,
    }
  }
  return null
}

/**
 * The first triangle of the surfaces the scene's models hold the box meets, at once
 * (`world.overlapNow`, the reference's `OverlapBlockingTestByChannel` against complex collision):
 * each model as `raycastNow` tests it (`./surfaceQueries.ts`), at each of its worlds — a model's
 * instances at each copy drawn whose box the box's own meets in the object's frame (`copyIndex.ts`)
 * —, a tile whose node collides with nothing passed by; `null` for none. The box is checked at its
 * door (`boxQuery`) and tested in the world, each leaf's triangles brought there, exact under any
 * placement; no world more is looked at once one met it.
 */
export function overlapNow(models: Iterable<Model>, query: BoxQuery): SurfaceOverlap | null {
  const { box, options } = query
  let found: SurfaceOverlap | null = null
  // The box's own box in an object's frame: a copy whose box it misses is passed by.
  const into = (back: Float64Array): Meets => {
    const b = boundsOf(box.corners, back)
    for (let k = 0; k < 6; k++) ownBounds[k] = b[k]
    return (boxes, at) => meet(ownBounds, boxes, at)
  }
  for (const one of tested(models, options)) {
    eachWorld(one, into, (index, back, placed) => {
      found = metAt(one, box, index, back, placed)
      return found !== null
    })
    if (found) break
  }
  return found
}
