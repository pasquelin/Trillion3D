import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import {
  eachWorld,
  point,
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
  const { x, y, z, w } = q
  const axes = [
    1 - 2 * (y * y + z * z),
    2 * (x * y + w * z),
    2 * (x * z - w * y),
    2 * (x * y - w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z + w * x),
    2 * (x * z + w * y),
    2 * (y * z - w * x),
    1 - 2 * (x * x + y * y),
  ]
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

/** The box of the points `corners`, each taken by `m`. */
function boundsOf(corners: number[][], m: ArrayLike<number>) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
    p = [0, 0, 0]
  for (const corner of corners) {
    point(p, m, corner)
    for (let a = 0; a < 3; a++)
      [box[a], box[3 + a]] = [Math.min(box[a], p[a]), Math.max(box[3 + a], p[a])]
  }
  return box
}

/** Whether two boxes, six numbers each, meet. */
const meet = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  [0, 1, 2].every((k) => a[k] <= b[3 + k] && b[k] <= a[3 + k])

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
  const near = ([x, y, z, r]: number[]) =>
    length3(x - oriented.centre[0], y - oriented.centre[1], z - oriented.centre[2]) <= r + reach
  for (const { model, held, collides } of tested(models, options)) {
    eachWorld(model, held.box, near, (index, back, placed) => {
      if (found || !meet(boundsOf(oriented.corners, back), held.box)) return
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
