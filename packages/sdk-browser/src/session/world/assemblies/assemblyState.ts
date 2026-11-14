/**
 * THE STATE OF A WORLD'S ASSEMBLIES and the steps every part of them shares: a cell changed, undone
 * or given up, the parent rows of a merged cell written, and the one timer that asks for a frame
 * once a quiet window passed (`../quietWindow.ts`, `later`).
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Cut } from '../cuts.ts'
import type { Batch, createWorldBatches } from '../batches.ts'
import type { Cell, Group, Joined } from './cells.ts'
import { asMerged, writeParents, type Merged } from './merged.ts'
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { nodeWrites } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { later, quietNow, type QuietTimer } from '../quietWindow.ts'

/** What the runtime lends the assemblies at their making (`../runtime.ts`): the frame they ask —
 *  `seat`, its seat pass too, a merged mesh landed — and the objects the world names one by one (an
 *  outline's, a camera's hidden or only shown ones), read each step: they draw themselves. Given at
 *  the making, never set on what `createWorldAssemblies` returns: an object literal holding an
 *  accessor is made a dictionary, and every call the frame makes on it looks its member up by name. */
export type AssemblyHooks = {
  wake?: (seat: boolean) => void
  named?: () => readonly Object3D[]
}

/** What the assemblies read of the world: its batches, whether a mesh is shown, the rows they
 *  touch, the row of a merged cell's mesh written, a resource held by the session or let go, and
 *  the runtime's hooks. */
export type Parts = AssemblyHooks & {
  batches: ReturnType<typeof createWorldBatches>
  shown: (mesh: Mesh) => boolean
  touch: (batch: Batch, row: number) => void
  writeOwner: (owner: Mesh) => void
  hold: (cut: Cut, held: boolean) => void
  release: (cut: Cut) => void
  /** The world's clock, in milliseconds in its slot `[0]`, for a world on a fixed time step
   *  (`WorldOptions.fixedTimeStep`, `frames/frames.ts`): what the assemblies wait on, read in place
   *  every frame; unset, the wall clock. */
  clock?: Float64Array
}

/** What the assemblies hold: the groups and their placements, the merged meshes, and what waits;
 *  the timer that asks a frame (`QuietTimer`) on the world's clock (`Parts.clock`). */
export type AssemblyState = QuietTimer & {
  parts: Parts
  groups: Map<string, Group>
  joined: Map<Mesh, Joined>
  /** Each merged cell's mesh, shown once live. */
  owners: Map<Mesh, Merged>
  /** The objects that stand apart (`cells.ts`, `standsApart`), and where the step reads them. */
  apart: ReadonlySet<Object3D>
  named: () => readonly Object3D[]
  /** The merged resources a session held when their cells undid them, not yet let go. */
  orphans: Set<Cut>
  /** The groups holding placements to place, and the cells something waits on: a quiet window,
   *  a merge, a merged mesh's pages. */
  unplaced: Set<Group>
  pending: Set<Cell>
  /** Whether a mesh ever named a group: until one does, a move costs no walk. */
  eligible: boolean
  building: number
  /** The merges begun: each merged resource's own key. */
  merges: number
  /** When the last step ran. */
  stepped: number | undefined
  /** The switch writes and the node writes the groups were last read at (`regroup`). */
  switchEdits: number
  writesRead: number
  /** Each placement seated, by its node's slot (`Mesh.index`): a node written names it. */
  bySlot: Map<number, Mesh>
  /** The world is gone: a build that lands is let go. */
  disposed: boolean
  /** A frame asked; `seat`, its seat pass too (a merged mesh landed). */
  wake: (seat: boolean) => void
}

/** `cell` changed: undone at once when merged, merged again once quiet. */
export function changed(state: AssemblyState, cell: Cell) {
  cell.changed = quietNow(state)
  cell.version++
  undo(state, cell)
  state.pending.add(cell)
  later(state)
}

/** A merged `cell` gives its placements back: they draw themselves again, its mesh is parked. */
function undo(state: AssemblyState, cell: Cell) {
  const merged = cell.merged
  if (!merged) return
  const { parts } = state
  cell.merged = undefined
  if (merged.live) goLive(state, merged, false)
  state.owners.delete(merged.owner)
  parts.batches.unseat(merged.owner)
  merged.cut.users.clear()
  parts.release(merged.cut)
  if (!merged.cut.held) return
  // Held by the session still: let go with its batch, which the session lets go of now its mesh
  // left it (`../contents.ts`, `letGoEmptied`), or with the world.
  for (const cut of state.orphans) if (!cut.held) state.orphans.delete(cut)
  state.orphans.add(merged.cut)
}

/** Whether merged `cell` keeps its merge as `mesh` leaves it: one it never merged leaves nothing of
 *  its own in the merged mesh; one it merged that is still in the world (`inPlace`) and stands as
 *  merged — hidden, in another material, with other switches or casting, its resource and its world
 *  those merged (`asMerged`) — stands apart in place: the merged mesh gives way to its placements
 *  till it is back (`backInPlace`), the rows of its parents written, nothing merged again. False,
 *  nothing done, where it was merged and is gone, moved or drawn from another resource: its
 *  triangles in the merged mesh are no longer its, and the cell changes. */
export function keepsMerge(state: AssemblyState, cell: Cell, mesh: Mesh, inPlace: boolean) {
  const { merged } = cell
  if (!merged) return false
  if (!merged.as.has(mesh)) return true
  if (!inPlace || !asMerged(merged, mesh, state.parts.batches.seats)) return false
  merged.apart.add(mesh)
  if (merged.live) goLive(state, merged, false)
  return true
}

/** `mesh`, placed in merged `cell` again, back in place where it stood apart as merged still: the
 *  merged mesh drawn again once none stands apart and it is resident (`stepCell`); a placement the
 *  cell never merged draws itself beside it. False where it was merged and stands otherwise now:
 *  the cell changes. */
export function backInPlace(state: AssemblyState, cell: Cell, mesh: Mesh) {
  const merged = cell.merged!
  if (!merged.as.has(mesh)) return true
  if (!merged.apart.delete(mesh) || !asMerged(merged, mesh, state.parts.batches.seats)) return false
  if (!merged.apart.size) state.pending.add(cell)
  return true
}

/** `cell` is undone and merges no more until it changes. */
export function giveUp(state: AssemblyState, cell: Cell) {
  undo(state, cell)
  cell.given = cell.version
  state.pending.delete(cell)
}

/** `merged`'s mesh draws (`on`) — each of its placements that holds a row naming its group, giving
 *  way to it — or is hidden, they drawing. */
export function goLive(state: AssemblyState, merged: Merged, on: boolean) {
  merged.live = on
  state.parts.writeOwner(merged.owner)
  writeParents(merged, on, state.parts.batches.seats, state.parts.touch)
}

/** The state of a world's assemblies before any mesh joined. */
export const newAssemblyState = (parts: Parts): AssemblyState => ({
  parts,
  groups: new Map(),
  joined: new Map(),
  owners: new Map(),
  orphans: new Set(),
  apart: new Set(),
  named: parts.named ?? (() => []),
  unplaced: new Set(),
  pending: new Set(),
  eligible: false,
  building: 0,
  merges: 0,
  stepped: undefined,
  switchEdits: offsetSwitchEdits(),
  writesRead: nodeWrites(),
  bySlot: new Map(),
  disposed: false,
  timer: undefined,
  timerAt: 0,
  wake: parts.wake ?? (() => {}),
})
