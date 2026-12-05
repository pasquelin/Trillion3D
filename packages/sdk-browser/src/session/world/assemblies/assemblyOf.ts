/**
 * WHAT ONE PLACEMENT'S RUN-TIME ASSEMBLY IS NOW, as `world.diagnostic.assemblyOf` reads it: its
 * cell, how many placements the cell holds, whether the cell is merged, whether its merged mesh is
 * live, and whether the placement gives way to it. Read from the assemblies' own state in O(1),
 * nothing kept: a law, a bench or a page asks it of the objects it judges, and no frame pays for it.
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { AssemblyState } from './assemblyState.ts'
import { rowRootParent } from '../../../placement/rows/rows.ts'

/** A placement's run-time assembly, as it stands now. */
export type AssemblyOf = {
  /** The cell it is placed in, as its place in its group's grid (`i,j,k`, `cells.ts`, `cellOf`):
   *  placements of two groups — two materials — may share one place, never one cell. */
  cell: string
  /** How many placements the cell holds, this one among them. */
  members: number
  /** Whether a merge of the cell stands: its placements merged into one mesh, live or waiting. */
  merged: boolean
  /** Whether that merged mesh draws: resident, its placements given way to it. */
  live: boolean
  /** Whether this placement draws through the live merged mesh rather than by itself: one the
   *  merge holds (`Merged.holds`) whose row names the group the merge wrote (`writeParents`). False
   *  for one left out of it — volatile, or joined since —, and for one whose group is none (a ball
   *  of radius 0), which the merge leaves drawing by itself. */
  givesWay: boolean
}

/** The run-time assembly `object` is placed in, read from `state` (`AssemblyOf`); `null` for an
 *  object no assembly holds — not a mesh, one that joins no group, or one still waiting to be
 *  placed in a cell. */
export function assemblyOf(state: AssemblyState, object: Object3D): AssemblyOf | null {
  const cell = state.joined.get(object as Mesh)?.cell
  if (!cell) return null
  const { merged } = cell
  const live = !!merged?.live
  return {
    cell: cell.key,
    members: cell.members.size,
    merged: !!merged,
    live,
    givesWay: live && merged!.holds.has(object as Mesh) && namesGroup(state, object as Mesh),
  }
}

/** Whether `mesh`'s row names a group above its root, as the merge wrote it (`writeParents`). */
function namesGroup(state: AssemblyState, mesh: Mesh) {
  const seat = state.parts.batches.seats.get(mesh),
    rows = seat?.batch.rows
  return !!rows && seat.row >= 0 && !!rowRootParent({ rows, index: seat.row })
}
