import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { rotationMatrix4 } from '../../../math/src/matrix/matrix4Compose.ts'
import { length3, transformAffinePoint } from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import {
  eachWorld,
  tested,
  type OverlapBox,
  type SurfaceOverlap,
  type SurfaceQueryOptions,
} from './surfaceQueries.ts'
import { boxOverlap, type OrientedBox } from './surfaceTree.ts'

/** The world box `box` as its centre, unit axes and half extents, refused unless its half extents
 *  are finite and 0 or more. */
function orientedOf(box: OverlapBox): OrientedBox & { corners: number[][] } {
  const { center: c, halfExtents: h, rotation: q = { x: 0, y: 0, z: 0, w: 1 } } = box
  const half = [h.x, h.y, h.z]
  if (!half.every((x) => x >= 0 && Number.isFinite(x)))
    throw new EngineError('INVALID_OVERLAP', 'a box has finite half extents of 0 or more', { half })
  // Its axes: the columns of its turn.
  const turn = rotationMatrix4(new Float64Array(16), [q.x, q.y, q.z, q.w])
  const axes = [turn[0], turn[1], turn[2], turn[4], turn[5], turn[6], turn[8], turn[9], turn[10]]
  const centre = [c.x, c.y, c.z]
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) =>
    [0, 1, 2].map(
      (a) =>
        centre[a] +
        (k & 1 ? 1 : -1) * half[0] * axes[a] +
        (k & 2 ? 1 : -1) * half[1] * axes[3 + a] +
        (k & 4 ? 1 : -1) * half[2] * axes[6 + a],
    ),
  )
  return { centre, axes, half, corners }
}

/** Scratch: the box `boundsOf` makes, read before its next call, and a corner taken by a matrix. */
const bounds = [0, 0, 0, 0, 0, 0],
  corner = [0, 0, 0]

/** The box of the points `corners`, each taken by `m`, into `bounds`. */
function boundsOf(corners: number[][], m: ArrayLike<number>) {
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

/** Whether two boxes, six numbers each, meet: a NaN bound meets nothing. */
function meet(a: ArrayLike<number>, b: ArrayLike<number>) {
  for (let k = 0; k < 3; k++) if (!(a[k] <= b[3 + k] && b[k] <= a[3 + k])) return false
  return true
}

/**
 * The first triangle of the surfaces the scene's models hold the box meets, at once
 * (`world.overlapNow`, the reference's `OverlapBlockingTestByChannel` against complex collision):
 * each model as `raycastNow` tests it (`./surfaceQueries.ts`), at each of its worlds, a tile whose
 * node collides with nothing passed by; `null` for none. The box is tested in the world, each
 * leaf's triangles brought there, exact under any placement.
 */
export function overlapNow(
  models: Iterable<Model>,
  box: OverlapBox,
  options: SurfaceQueryOptions = {},
): SurfaceOverlap | null {
  const oriented = orientedOf(box)
  let found: SurfaceOverlap | null = null
  const toTile = new Float64Array(16),
    toWorld = new Float64Array(16)
  // A copy whose sphere lies past the sphere about the box is passed by.
  const reach = length3(oriented.half[0], oriented.half[1], oriented.half[2])
  // Once a triangle is found, no copy more is looked at: a model's visit is never made after it.
  const near = (sphere: number[]) =>
    !found &&
    length3(
      sphere[0] - oriented.centre[0],
      sphere[1] - oriented.centre[1],
      sphere[2] - oriented.centre[2],
    ) <=
      sphere[3] + reach
  for (const { model, held, collides } of tested(models, options)) {
    eachWorld(model, held.box, near, (index, back, placed) => {
      if (!meet(boundsOf(oriented.corners, back), held.box)) return
      for (const tile of held.tiles) {
        if (collides && !collides.holds(tile.node)) continue
        multiplyMatrix4(toTile, tile.inverse as Float64Array, back)
        const cull = boundsOf(oriented.corners, toTile)
        if (!meet(cull, tile.tree.boxes)) continue
        multiplyMatrix4(toWorld, placed, tile.placement as Float64Array)
        const rank = boxOverlap(tile.tree, cull, oriented, toWorld)
        if (rank < 0) continue
        found = {
          object: model,
          ...(index !== undefined && { instanceId: index }),
          triangle: tile.first + rank,
          node: tile.node,
          material: tile.material,
        }
        return
      }
    })
    if (found) break
  }
  return found
}
