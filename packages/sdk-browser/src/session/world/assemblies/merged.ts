/**
 * A MERGED CELL (`assemblies.ts`): the mesh that draws it at the cell's origin, its resource, its
 * placements in the order of their parents, whether it draws with all its pages resident — its
 * placements then give way to it — and how long it waited for that, in steps' time; what each
 * placement stood as when merged — the resource it drew, its world — and those that stand apart from
 * it now, as merged still — hidden, in another material, with other switches or casting —: the merged
 * mesh gives way to its placements while one does, the cell kept merged (`asMerged`).
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { seatRootParent } from '../../../placement/rows/rows.ts'
import { copyOffsetSwitches } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { CUT_PARENT_FLOATS } from '../../../wasm/cutAbi.ts'
import type { Cut } from '../cuts.ts'
import type { Batch, Seat } from '../batches.ts'

/** What a placement stood as when its cell was merged: the resource it drew, and its world's
 *  version (`_worldVersion`). */
export type MergedAs = { cut: Cut; world: number }

export type Merged = {
  owner: Mesh
  cut: Cut
  order: Mesh[]
  parents: Float64Array
  live: boolean
  waited: number
  as: ReadonlyMap<Mesh, MergedAs>
  apart: Set<Mesh>
}

/** What each of `order` stands as now (`MergedAs`), drawing the resource `cutOf` names. */
export const standingAs = (order: readonly Mesh[], cutOf: (mesh: Mesh) => Cut) =>
  new Map(order.map((mesh) => [mesh, { cut: cutOf(mesh), world: mesh._worldVersion }]))

/** Whether `mesh` stands as `merged` merged it: one of its placements, drawing the resource it drew
 *  then, at the world it stood at — its triangles in the merged mesh are its own still. */
export function asMerged(merged: Merged, mesh: Mesh, seats: ReadonlyMap<Mesh, Seat>) {
  const as = merged.as.get(mesh)
  return !!as && seats.get(mesh)?.batch.cut === as.cut && mesh._worldVersion === as.world
}

/** Each placement of `merged` that holds a row names its group (`on`), or none: the row written
 *  and touched. */
export function writeParents(
  merged: Merged,
  on: boolean,
  seats: ReadonlyMap<Mesh, Seat>,
  touch: (batch: Batch, row: number) => void,
) {
  const p = merged.parents
  merged.order.forEach((mesh, k) => {
    const seat = seats.get(mesh)
    if (!seat?.batch.rows || seat.row < 0) return
    const at = k * CUT_PARENT_FLOATS
    const parent =
      on && p[at + 4] > 0
        ? { error: p[at], sphere: [p[at + 1], p[at + 2], p[at + 3], p[at + 4]] as const }
        : undefined
    seatRootParent(seat.batch.rows, seat.row, parent)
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
