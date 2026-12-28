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

/** The root that reads a row, its rank among the roots the cut walks, and the owner its row had at
 *  the last follow (`PlacementRows.sources`); the ranks of the others that read the same row, for the
 *  rows a model's placements pose its world by: every HLOD actor of the world reads each. Every
 *  root of a row is walked by `eachRankOf`. */
type RowRoot<T> = {
  root: ClusterRoot<T>
  rank: number
  owner?: object | null
  others?: number[]
}

/** The roots of each instance buffer, by row: built once per root list, which a session keeps. */
const indexes = new WeakMap<readonly object[], Map<PlacementRows, RowRoot<unknown>[]>>()
const NO_ROOTS: readonly RowRoot<unknown>[] = []

/** The rows the roots from rank `from` on read, told in `index`. */
function readRows(
  index: Map<PlacementRows, RowRoot<unknown>[]>,
  roots: readonly ClusterRoot<unknown>[],
  from: number,
) {
  for (let rank = from; rank < roots.length; rank++) {
    const placement = roots[rank].placement
    // A generation a class move replaced reads no row: its row's root is the live one's.
    if (!placement || roots[rank].retired) continue
    let list = index.get(placement.rows)
    if (!list) index.set(placement.rows, (list = []))
    const held = isWorldRoot(roots[rank]) ? list[placement.index] : undefined
    if (held && !held.root.retired) (held.others ??= []).push(rank)
    else list[placement.index] = { root: roots[rank], rank }
  }
  return index
}

/** The root that reads each row of `rows`, by row — none at a row no root reads —: the index the
 *  session's root list holds, read at once. */
function rowRoots<T>(roots: readonly ClusterRoot<T>[], rows: PlacementRows) {
  let index = indexes.get(roots)
  if (!index) indexes.set(roots, (index = readRows(new Map(), roots, 0)))
  // Rows no root reads are those of a blended surface: its copies read them (`PlacementRows.blended`).
  return (index.get(rows) ?? NO_ROOTS) as RowRoot<T>[]
}

/** The rank of every root that reads the row of `entry` handed to `visit`, ascending: the one walk
 *  of a row several roots read. */
function eachRankOf(entry: RowRoot<unknown> | undefined, visit: (rank: number) => void) {
  if (!entry) return
  visit(entry.rank)
  if (entry.others) for (const rank of entry.others) visit(rank)
}

/** The rank of every root that reads row `index` of `rows` handed to `visit` (`eachRankOf`). */
export const eachRankOfRow = <T>(
  roots: readonly ClusterRoot<T>[],
  rows: PlacementRows,
  index: number,
  visit: (rank: number) => void,
) => eachRankOf(rowRoots(roots, rows)[index], visit)

/** `root` drawn at the distances its row names now (`PlacementRows.drawDistance`): true when that
 *  changed them. */
function followDrawDistance(root: ClusterRoot<unknown>) {
  const { rows, index } = root.placement!
  if (sameDrawDistanceAt(rows.drawDistance, index, root.drawDistance)) return false
  root.drawDistance = rowDrawDistance(root.placement!)
  return true
}

/** Whether `entry`'s row was seated on another mesh since its last follow, `seated` its owner now,
 *  asked once a follow for every root that reads the row:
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

/** The rank of the root that reads row `index` of `rows` — the first, for a row every actor of a
 *  world reads (`eachRankOfRow` walks them) —, or -1 when none does. */
export const rootRankOfRow = <T>(
  roots: readonly ClusterRoot<T>[],
  rows: PlacementRows,
  index: number,
) => rowRoots(roots, rows)[index]?.rank ?? -1

/** The roots that read each row of `rows` a root reads, with their ranks, in row order. */
export function rootsOfRows<T>(roots: readonly ClusterRoot<T>[], rows: PlacementRows) {
  const read: { root: ClusterRoot<T>; rank: number }[] = []
  const take = (rank: number) => void read.push({ root: roots[rank], rank })
  for (const entry of rowRoots(roots, rows)) eachRankOf(entry, take)
  return read
}

/** Roots joined `roots` behind rank `from`: the index held, where one is, reads their rows alone, each with the owner its row has:
 *  a root that joins re-seats none. */
export function joinRowRoots(roots: readonly ClusterRoot<unknown>[], from: number) {
  const index = indexes.get(roots)
  if (!index) return
  readRows(index, roots, from)
  for (let rank = from; rank < roots.length; rank++) {
    const { placement } = roots[rank],
      entry = placement && index.get(placement.rows)?.[placement.index]
    if (entry?.rank === rank) entry.owner = placement!.rows.sources?.[placement!.index] ?? null
  }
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
  let any = false,
    reseated = false
  const last = Math.min(to, rows.capacity - 1)
  const follows = (rank: number) => {
    const root = roots[rank]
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
    if (root.localBox && !(wasParked && parked)) any = true
  }
  for (let index = Math.max(0, from); index <= last; index++) {
    const entry = list[index]
    if (!entry) continue
    reseated = followOwner(entry, rows.sources?.[index] ?? null, owner)
    eachRankOf(entry, follows)
  }
  return any
}
