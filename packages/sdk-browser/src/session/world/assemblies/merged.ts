/**
 * A MERGED CELL (`assemblies.ts`): the mesh that draws it at the cell's origin, its resource, its
 * placements in the order of their parents, whether it draws with all its pages resident — its
 * placements then give way to it — and how long it waited for that, in steps' time; and its
 * placements as a set (`holds`): one it does not hold leaves nothing of its own in it.
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { seatRootParent, type StandInSeat } from '../../../placement/rows/rows.ts'
import { copyOffsetSwitches } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { CUT_PARENT_FLOATS } from '../../../wasm/cutAbi.ts'
import type { Cut } from '../cuts.ts'
import type { Batch, Seat } from '../batches.ts'

export type Merged = {
  owner: Mesh
  cut: Cut
  order: Mesh[]
  parents: Float64Array
  live: boolean
  waited: number
  holds: ReadonlySet<Mesh>
}

/** A seat of no row: the stand-in of a merged cell whose mesh holds none yet, named all the same —
 *  its placements wait on it, never given way to (`STAND_IN_WAITING`). */
const NO_SEAT: StandInSeat = { batch: {}, row: -1 }

/** Each placement of `merged` that holds a row names its group (`on`), or none, and the seat of
 *  `merged`'s mesh that stands in for it (`PlacementRows.standIns`), which the GPU proves drawn
 *  before the placement gives way: the row written and touched. */
export function writeParents(
  merged: Merged,
  on: boolean,
  seats: ReadonlyMap<Mesh, Seat>,
  touch: (batch: Batch, row: number) => void,
) {
  const p = merged.parents,
    standIn = seats.get(merged.owner) ?? NO_SEAT
  merged.order.forEach((mesh, k) => {
    const seat = seats.get(mesh)
    if (!seat?.batch.rows || seat.row < 0) return
    const at = k * CUT_PARENT_FLOATS
    const parent =
      on && p[at + 4] > 0
        ? { error: p[at], sphere: [p[at + 1], p[at + 2], p[at + 3], p[at + 4]] as const }
        : undefined
    seatRootParent(seat.batch.rows, seat.row, parent, standIn)
    touch(seat.batch, seat.row)
  })
}

/** What every member of a group shares (`assemblyGroup`) — whether it casts, whether it stands far
 *  (`farField`: a write after the merge, which changes no image, is not heard), and its switches
 *  (`offsetSwitches.ts`) —, on `owner`, the mesh of its merged cell. */
export function castAs(owner: Mesh, from: Mesh) {
  owner.castShadow = from.castShadow
  owner.farField = from.farField
  copyOffsetSwitches(owner, from)
}
