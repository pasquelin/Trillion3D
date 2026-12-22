import type { ClusterRoot } from '../geometry/selection/types.ts'
import { worldMoved } from '../geometry/selection/rootWorld.ts'
import { rowCasting, rowDrawDistance, type PlacementRows } from './rows/rows.ts'
import { sameDrawDistanceAt } from '../geometry/dag/drawDistance.ts'
import { settleRoot } from './hidden.ts'
import { markCasting } from '../visibility/shader/castingMark.ts'
import type { NodeIndex } from '../frame/render/movedNode.ts'
import type { ViewHidden } from '../frame/render/viewHidden.ts'
import { isWorldRoot } from '../geometry/dag/worlds/worldLinks.ts'

/** What a pose did to a placement: nothing, a move of one already moving, a first move. */
export const MOVE_NONE = 0,
  MOVE_MOVING = 1,
  MOVE_PROMOTED = 2

/** A root that reads a row, its rank among the roots the cut walks, and the owner its row had at
 *  the last follow (`PlacementRows.sources`); the next root that reads the same row, for the rows a
 *  model's placements pose its world by: every HLOD actor of the world reads each. */
export type RowRoot<T> = {
  root: ClusterRoot<T>
  rank: number
  owner?: object | null
  beside?: RowRoot<T>
}

/** The roots of each instance buffer, by row: built once per root list, which a session keeps. */
const indexes = new WeakMap<readonly object[], Map<PlacementRows, RowRoot<unknown>[]>>()
const NO_ROOTS: readonly RowRoot<unknown>[] = []

/** The root that reads each row of `rows` — the last, for one several read (`RowRoot.beside`) —, by row — none at a row no root reads —: the index the
 *  session's root list holds, read at once. */
export function rowRoots<T>(roots: readonly ClusterRoot<T>[], rows: PlacementRows) {
  let index = indexes.get(roots)
  if (!index) {
    index = new Map()
    for (let rank = 0; rank < roots.length; rank++) {
      const placement = roots[rank].placement
      // A generation a class move replaced reads no row: its row's root is the live one's.
      if (!placement || roots[rank].retired) continue
      let list = index.get(placement.rows)
      if (!list) index.set(placement.rows, (list = []))
      const beside = isWorldRoot(roots[rank]) ? list[placement.index] : undefined
      list[placement.index] = { root: roots[rank], rank, ...(beside && { beside }) }
    }
    indexes.set(roots, index)
  }
  // Rows no root reads are those of a blended surface: its copies read them (`PlacementRows.blended`).
  return (index.get(rows) ?? NO_ROOTS) as RowRoot<T>[]
}

/** `root` drawn at the distances its row names now (`PlacementRows.drawDistance`): true when that
 *  changed them. */
function followDrawDistance(root: ClusterRoot<unknown>) {
  const { rows, index } = root.placement!
  if (sameDrawDistanceAt(rows.drawDistance, index, root.drawDistance)) return false
  root.drawDistance = rowDrawDistance(root.placement!)
  return true
}

/** Whether `entry`'s row was seated on another mesh since its last follow, `seated` its owner now:
 *  the owner kept for the next (`RowRoot.owner`). A row re-seated renames its root (`rootSource`):
 *  the roots' index by node, `owner`'s, is built again at its next read. */
function followOwner<T>(
  entry: RowRoot<T>,
  seated: object | null,
  owner?: { rootIndex: NodeIndex },
) {
  if (entry.owner === seated) return false
  const reseated = entry.owner !== undefined
  entry.owner = seated
  if (owner) owner.rootIndex.revision++
  return reseated
}

/** Whether the group above `root`'s root changed on its row since it last followed it
 *  (`PlacementRows.parentMoved`): the row holds the group, the root no copy of it (#1618). */
function followRootParent(root: ClusterRoot<unknown>) {
  const { rows, index } = root.placement!
  return !!rows.parentMoved?.delete(index)
}

/** The rank of the root that reads row `index` of `rows`, or -1 when none does. */
export const rootRankOfRow = <T>(
  roots: readonly ClusterRoot<T>[],
  rows: PlacementRows,
  index: number,
) => rowRoots(roots, rows)[index]?.rank ?? -1

/** The roots that read each row of `rows` a root reads, with their ranks, in row order. */
export function rootsOfRows<T>(roots: readonly ClusterRoot<T>[], rows: PlacementRows) {
  const read: RowRoot<T>[] = []
  for (const head of rowRoots(roots, rows))
    for (let entry: RowRoot<T> | undefined = head; entry; entry = entry.beside) read.push(entry)
  return read
}

/** A root list's rows were rebound or extended (`growth/growth.ts`): its index is built again
 *  at the next follow. */
export const forgetRowRoots = (roots: readonly object[]) => {
  indexes.delete(roots)
}

/**
 * Brings the roots of rows `from` to `to` level with what the owner wrote in them: each root's
 * world is already the row (a view), so only what the engine DERIVES from it follows — its world
 * box, taken when read (`worldMoved`), its parked flag, its shadowless and far-shadow bits
 * (`ClusterRoot.mark`), the distances it is drawn at (`ClusterRoot.drawDistance`) and whether the
 * group above its root, an instance of an assembly's, changed on its row (`PlacementRows.parentMoved`)
 * — the row holds it, the root none —, which `flip` hands to a GPU cut when the engine has one. `posed` hears the rank of every root the
 * rows pose, with the pose it now has — never forced: a row taken or parked where it stands is
 * shown or hidden, not moved —, and says whether it moved (`MOVE_*`). A root that began or stopped
 * casting is not made a moving caster for it. `follow` names each root that reads a written row,
 * and whether the distances it is drawn at changed: its world goes up with the next send
 * (`moveRootRows`), the shadow pages it casts into are drawn again where they did, and whether its row was seated on another mesh since
 * (`reseated`: another primitive, which arrives anew) or was parked till now (`shown`: no frame drew
 * it since). A row of the range left where it stands — a
 * pose written again unchanged, a row between two written ones — moves nothing. A row re-seated on another mesh raises the
 * revision of `owner`'s index of the roots by node (`../frame/render/movedNode.ts`); `owner`'s sparse sets of the roots the views may not
 * draw hear each root settled (`../frame/render/viewHidden.ts`). Returns whether a drawn root moved, was shown or
 * hidden, turned to cast or not, or changed the distances it is drawn at: a still scene pays
 * nothing downstream.
 */
export function followPlacementRows<T>(
  roots: readonly ClusterRoot<T>[],
  rows: PlacementRows,
  from: number,
  to: number,
  flip?: (rank: number, root: ClusterRoot<T>) => void,
  posed?: (rank: number, world: ArrayLike<number>) => number,
  follow?: (rank: number, distant: boolean, reseated: boolean, shown: boolean) => void,
  owner?: { rootIndex: NodeIndex; viewHidden: ViewHidden },
) {
  const list = rowRoots(roots, rows)
  let any = false
  const last = Math.min(to, rows.capacity - 1)
  const follows = (entry: RowRoot<T>, index: number) => {
    const { root, rank } = entry
    const reseated = followOwner(entry, rows.sources?.[index] ?? null, owner)
    const cast = markCasting(root, rowCasting(root.placement!), rank)
    // Its distances and its parent too: written before the flip that hands them to the cut.
    const distant = followDrawDistance(root),
      parented = followRootParent(root)
    // Its pose alone says whether it moved: a row taken or parked where it stands is shown or
    // hidden, not moved — the primitive is removed or added and its pages invalidated once,
    // without caching it as dynamic (only a transform update does).
    const move = posed ? posed(rank, root.world.elements) : MOVE_PROMOTED,
      wasParked = !!root.parked,
      flipped = settleRoot(root, rank, flip, cast || distant || parented, owner?.viewHidden),
      parked = !!root.parked
    // Its world moved before the followers read it: the box they stale is where it stands now.
    worldMoved(root, rank)
    follow?.(rank, distant, reseated, wasParked && !parked)
    // Its rows and box follow the row all the same; a root without a box, or parked before and
    // after, draws nothing that moved.
    if (move === MOVE_NONE && !cast && !distant && !parented && !flipped && !reseated) return
    if (root.worldBox && !(wasParked && parked)) any = true
  }
  for (let index = Math.max(0, from); index <= last; index++)
    for (let entry: RowRoot<T> | undefined = list[index]; entry; entry = entry.beside)
      follows(entry, index)
  return any
}
