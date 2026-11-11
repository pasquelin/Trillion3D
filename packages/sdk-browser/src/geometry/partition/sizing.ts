/**
 * HOW MANY ROWS A PARTITIONED SCENE HOLDS AT ONCE, bound by the grids' ranges and not by the
 * world: moving content never runs a mesh short of rows, so it never reopens a session nor leaves
 * a node undrawn (CONTRIBUTING.md §Streaming, rule 10).
 *
 * After a frame, every placed cell has a box within `reach` of the eye, in the root's frame
 * (`placedReach`, `createCellPlan`). Under the root itself, that box meets the cube of side `2·reach`
 * around the eye. Under a core parent that stretches the root's frame by `least` to `most`
 * (`boxes.ts`), the box a cell carries in the root's frame is the box around its own turned box,
 * at most `√3·most·r` from the centre of that one, `r` the half diagonal of the widest cell (half
 * the root's `cube`); a gap there is at least `least` times the one in the parent's frame. So in
 * the parent's frame the cell's centre, within its box, lies within `(reach + √3·most·r)/least` of
 * the eye: its box meets the cube of twice that side. The cook lists, per mesh, the most nodes
 * the cells of one parent meeting any cube of a side place, summed over the parents, for a ladder
 * of sides (`partition/pages/rows.rs`); the rows take the rung of the widest cube the parents ask.
 * A reach past it, or a parent scaled down or stretched more unevenly, asks a wider rung: the rows
 * grow in place where the engine takes it, else the owner is told and the cells past them wait (`cells.ts`).
 * Each of the page's streaming sources (`sourceSet.ts`) holds its own cube beside the camera's:
 * the rows hold the rung's nodes once per eye, every node at most, and grow once more eyes stream.
 * Beside them, at any rung, the rows of the HLOD actors read — the objects standing as themselves
 * in them (`../hlod/hlodRows.ts`) —: an actor loads with its grid's range, never with the view's
 * cube, and a mesh its rows find short grows for the actors loaded then (`createRowSizing`).
 */
import { RUNGS, type TablePartition } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { Stretch } from './boxes.ts'
import type { CellFrameIo } from './cellsPrime.ts'
import { summedNeeds, type PartitionShare } from './cellShare.ts'
import { capacityOf, sizeRows, type PlacedMesh } from './rows.ts'
import { SQRT3 } from '../../../../math/src/constants.ts'
import { deviceRefusal, refusalNow, retryAt, type Refusal } from '../../gpu/core/refusal.ts'

/** The rounding a recomposed world matrix carries, far above a double's and far below any scale a
 *  page sets: a parent turned and moved back asks no wider rung. */
const SLACK = 2 ** -20

/** The side of the cube, in each parent's frame, that holds every box a frame of `reach`, in the
 *  root's frame, can hold under it, the widest cell's diagonal `cube` and each parent's `stretch`
 *  given; `Infinity` under a flattened parent. */
export function heldSide(reach: number, cube: number, stretch: ReadonlyMap<number, Stretch>) {
  let side = 2 * reach
  for (const [least, most] of stretch.values()) {
    const low = least * (1 - SLACK),
      high = most * (1 + SLACK)
    side = Math.max(side, low > 0 ? (2 * (reach + SQRT3 * high * (cube / 2))) / low : Infinity)
  }
  return side
}

/** The first rung whose side holds `side`: `RUNGS` past the ladder, where every node is a row. */
export function rungOf(side: number, cube: number) {
  if (!(side < Infinity)) return RUNGS
  let rung = Math.max(0, Math.ceil(2 * Math.log2(side / cube)))
  while (rung < RUNGS && cube * 2 ** (rung / 2) < side) rung++
  return Math.min(rung, RUNGS)
}

/** The rows of each mesh at `rung` for `views` eyes — the sources', each its own cube
 *  (`sourceSet.ts`) —: every node the partition places past the ladder; and beside them, at any
 *  rung, the rows of the HLOD actors read (`actors`, `../hlod/hlodRows.ts`). */
const rowsAt = (
  partition: TablePartition,
  rung: number,
  actors: ReadonlyMap<number, number>,
  views = 1,
) =>
  new Map(
    [...partition.totals].map(([mesh, total]) => [
      mesh,
      (rung < RUNGS ? Math.min(total, partition.rows.get(mesh)![rung] * views) : total) +
        (actors.get(mesh) ?? 0),
    ]),
  )

/** Whether the rows of `meshes` hold `needs` — the rows each mesh asks at the last rung
 *  (`rowsAt`) — for each of `placements` placements, beside the rows the copies of the cell hold
 *  (`copied`): no wider rung asks for more. */
const holdsEvery = (
  needs: ReadonlyMap<number, number>,
  meshes: ReadonlyMap<number, PlacedMesh>,
  placements: number,
  copied: ReadonlyMap<number, number>,
) =>
  [...needs].every(([mesh, total]) => {
    const placed = meshes.get(mesh)
    return !placed || capacityOf(placed) >= total * placements + (copied.get(mesh) ?? 0)
  })

/** What a placement's sizing holds: what it sizes, the rung its rows are sized for (`RUNGS`:
 *  all) and the eyes they hold that rung for, the widest a view asked, the actors' shortage they
 *  were last sized at, and the last
 *  growth refused, until it is granted, and the session's growth that refused it — held weakly:
 *  gone with its session, the next session asks at once. */
type Sizing = {
  partition: TablePartition
  meshes: ReadonlyMap<number, PlacedMesh>
  share: PartitionShare
  self: object
  actors: { readonly loaded: ReadonlyMap<number, number>; readonly shortage: number }
  sized: number
  views: number
  wanted: number
  short: number
  refused?: Refusal
  refusedBy?: WeakRef<PlacementGrowth>
}

/** Sizes the rows for `rung` around `views` eyes, in place under `grow`; false, unsized, if
 *  refused. */
function resize(z: Sizing, rung: number, grow?: PlacementGrowth, views = z.views) {
  const { share, self, partition, actors, meshes } = z
  const before = share.needs.get(self)
  z.short = actors.shortage
  share.needs.set(self, rowsAt(partition, rung, actors.loaded, views))
  if (!sizeRows(meshes, summedNeeds(share), grow)) {
    if (before) share.needs.set(self, before)
    else share.needs.delete(self)
    return false
  }
  // Rows that hold every node for every placement hold any view: no wider rung asks for more.
  const copied = summedNeeds({ needs: new Map(), copies: share.copies })
  const every = holdsEvery(
    rowsAt(partition, RUNGS, actors.loaded),
    meshes,
    share.needs.size,
    copied,
  )
  z.sized = every ? RUNGS : Math.max(z.sized, rung)
  z.views = views
  return true
}

/** Before a frame whose view asks `rung` around `views` eyes: the rows grown under `io` for it, for
 *  more eyes than they hold, or for the actors' rows found short since. */
function frameSizing(
  z: Sizing,
  rung: number,
  io: Pick<CellFrameIo, 'grow' | 'outgrown'>,
  views: number,
) {
  // A refusal is the growth's that refused it: another session's asks at once.
  const ours = io.grow && z.refusedBy?.deref() === io.grow ? z.refused : undefined
  if (ours && refusalNow() < retryAt(ours)) return
  const wider = rung > Math.max(z.sized, z.wanted),
    more = views > z.views && z.sized < RUNGS
  if (!wider && !more && z.actors.shortage === z.short) return
  if (wider) z.wanted = rung
  const next = wider ? clamp(z.sized + 2, rung, RUNGS) : Math.max(z.sized, 0)
  if (io.grow && resize(z, next, io.grow, Math.max(views, z.views))) {
    z.refused = undefined
    return
  }
  io.outgrown?.()
  if (!io.grow) return
  // Refused: the same rung and shortage are asked again once the wait is over.
  z.refused = deviceRefusal(refusalNow(), ours)
  z.refusedBy = new WeakRef(io.grow)
  z.wanted = z.sized
  z.short = -1
}

/**
 * The rows placement `self` of a partition asks of `meshes` in `share` — what its view's rung
 * holds (`rowsAt`) and the rows of the HLOD actors it read (`actors.loaded`) —, every placement's
 * summed as they are sized (`summedNeeds`). A rung the view outgrew sizes them anew, twice the side
 * that outgrew them, as buffers grow: an ongoing zoom resizes O(log) times; so does a mesh an
 * actor's rows found short since (`actors.shortage`), once a shortage. Either grows them in place
 * under the session's growth, else tells the owner (`outgrown`) and what waits waits. A growth the
 * session refused is asked again after the wait of every refused device allocation (`deviceRefusal`),
 * doubling while it is refused: the cells past the rows are not lost for the session. `prime` sizes
 * them for the placed cells' reach, the view's rung or the widest a frame asked — every node unless
 * owned — before the engines read them, or in place under the growth of a session that reads them
 * already (a model placed again): refused, the cells past them wait for a frame's growth.
 */
export function createRowSizing(
  partition: TablePartition,
  meshes: ReadonlyMap<number, PlacedMesh>,
  [share, self]: readonly [PartitionShare, object],
  actors: Sizing['actors'],
) {
  const z: Sizing = {
    ...{ partition, meshes, share, self, actors },
    ...{ sized: -1, views: 1, wanted: -1, short: 0 },
  }
  return {
    frame: (rung: number, io: Pick<CellFrameIo, 'grow' | 'outgrown'>, views = 1) =>
      frameSizing(z, rung, io, views),
    /** Before the engines read the rows, or under `grow` once they do (`createRowSizing`), around
     *  `views` eyes. */
    prime(rung: number, owned: boolean, grow?: PlacementGrowth, views = 1) {
      if (z.sized < RUNGS)
        resize(z, owned ? Math.max(rung, z.wanted) : RUNGS, grow, Math.max(views, z.views))
    },
    /** Its rows given back, its view asks none: the other placements size for theirs alone. */
    clear() {
      share.needs.delete(self)
      z.sized = z.wanted = -1
      z.views = 1
      z.refused = undefined
    },
  }
}
