import type { HostBoundedNode } from '../scan/graphNodes.ts'
import { BOX_VALUES, boxEmpty } from '../../../../../math/src/geometry/box.ts'
import { boxUnionCollector } from '../../../geometry/selection/batchBoxes.ts'
import {
  createBoxTransformLot,
  type BoxTransformLot,
} from '../../../geometry/decode/batchRuntime.ts'
import { hostWorldPlacements } from './placements.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Box3 } from '../../../../../sdk-core/src/world/math/box3.ts'

/**
 * World bounds of a host subtree, computed by the core on flat boxes.
 *
 * Every object of the subtree that carries a geometry gives its local box, transformed by its world
 * matrix, and the union of the eight corners is taken. The world matrix is the transform tree's,
 * brought up to date by its frame pass (`pass.ts`). An object that holds its own box — instanced
 * meshes — prefers it to that of its geometry. The transform and the union are those of
 * `packages/math/src/geometry/box.ts`: the same bits, empty boxes, NaN and infinities
 * included.
 */

/** An empty flat box, ready for a union: low bounds at `+∞`, high at `−∞`. */
export function emptyWorldBox() {
  const box = new Float64Array(BOX_VALUES)
  boxEmpty(box, 0)
  return box
}

/**
 * LOCAL box that `object` carries, or `undefined` if it has none. The
 * object's box wins over that of its geometry, and a missing box is computed on demand — it is
 * a derivative of the vertices the host owns, not a transform.
 */
function localBoxOf(object: HostBoundedNode) {
  if (object.boundingBox !== undefined) {
    if (object.boundingBox === null) object.computeBoundingBox?.()
    return object.boundingBox ?? undefined
  }
  const geometry = object.geometry
  if (!geometry) return undefined
  if (geometry.boundingBox === null) geometry.computeBoundingBox()
  return geometry.boundingBox ?? undefined
}

/** Bounded objects of the subtree: the EXACT size the box lot must carry. */
function boundedCount(source: Object3D) {
  let n = 0
  source.traverse((object) => {
    if (localBoxOf(object as HostBoundedNode)) n++
  })
  return n
}

/** Lot that carries this subtree's boxes, or `null` when it has none. */
export async function hostBoundsLot(source: Object3D) {
  const n = boundedCount(source)
  return n ? await createBoxTransformLot(n) : null
}

/** A host box written flat into `out` from `at`: its least corner, then its greatest. */
export function readHostBox(box: Box3, out: Float64Array, at: number) {
  out[at] = box.min.x
  out[at + 1] = box.min.y
  out[at + 2] = box.min.z
  out[at + 3] = box.max.x
  out[at + 4] = box.max.y
  out[at + 5] = box.max.z
}

/** A node's world matrix brought into a frame (`hostWorldBounds`). */
const framed = new Float64Array(16)

/**
 * Union of the world bounds of `source` and its descendants into `into`, which must arrive empty
 * or already started. The world matrices are the transform tree's after one frame pass, which
 * walks only what changed since the last. The boxes go AS A LOT through the module's kernel: in
 * `lot` when it carries exactly these boxes, else in one made for the union (`boxUnionCollector`).
 * With `frame` (a world-to-frame matrix, column-major), each box is posed by `frame` times its
 * world matrix: the bounds in that frame, each box turned once — never the world box's box, which
 * a turn off the axes inflates (1.4 times on each flat axis at 45°).
 */
export function hostWorldBounds(
  source: Object3D,
  into = emptyWorldBox(),
  lot?: BoxTransformLot | null,
  frame?: Float64Array | null,
) {
  const worlds = hostWorldPlacements(source)
  const union = boxUnionCollector(into, lot, boundedCount(source))
  source.traverse((object) => {
    const box = localBoxOf(object as HostBoundedNode)
    if (!box) return
    readHostBox(box, union.boxes, union.at)
    const world = worlds.of(object).elements
    union.pose(frame ? multiplyMatrix4(framed, frame, world as Float64Array) : world)
  })
  return union.close()
}
