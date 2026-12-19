import { composeMatrix4At } from '../../../../math/src/matrix/matrix4Compose.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ParentsOnGpu } from '../../placement/compose/gpuParents.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { Bodied } from '../bodies/bodied.ts'

const UNTURNED = [0, 0, 0, 1],
  ORIGIN = [0, 0, 0]

/** What the row of a flying mesh follows: a parent of its own, at the world the body started at, and
 *  its scale as the row's local matrix. */
export type FlyingLink = {
  readonly mesh: Bodied
  readonly parent: object
  readonly world: Float64Array
  readonly local: Float64Array
  /** Whether its row follows the parent. */
  linked: boolean
}

/** The link of `mesh`, at `position` turned by `quaternion`, of `scale`; its row not linked yet. */
export function flyingLink(
  mesh: Bodied,
  position: ArrayLike<number>,
  quaternion: ArrayLike<number>,
  { x, y, z }: XYZLike,
): FlyingLink {
  const world = new Float64Array(16),
    local = new Float64Array(16)
  composeMatrix4At(world, 0, position, 0, quaternion, 0, [1, 1, 1], 0)
  composeMatrix4At(local, 0, ORIGIN, 0, UNTURNED, 0, [x, y, z], 0)
  return { mesh, parent: {}, world, local, linked: false }
}

/**
 * The row `one`'s mesh is drawn from follows its parent, in the composition of `parents`. A mesh the
 * world gave no row yet is drawn nowhere: it is linked once it has one. False where its row cannot
 * follow: a blended one, whose depth the CPU reads, or the composition's kernels still compile.
 */
export function linkRow(root: Object3D, parents: ParentsOnGpu, one: FlyingLink) {
  const seat = root._link?.seat?.(one.mesh)
  one.linked = false
  if (!seat?.batch.rows) return true
  const rows = seat.batch.rows as PlacementRows
  if (rows.blended) return false
  const links = [{ rows, index: seat.row, local: one.local }]
  return (one.linked = parents.compose(one.parent, one.world, links, true))
}

/** `one`'s row follows its parent no more: its owner writes it as any row. */
export function unlinkRow(parents: ParentsOnGpu | undefined, one: FlyingLink) {
  if (one.linked) parents?.compose(one.parent, one.world, [], true)
  one.linked = false
}
