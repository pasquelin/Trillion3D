/**
 * THE STATE OF A WORLD'S ASSEMBLIES and the steps every part of them shares: a cell changed, undone
 * or given up, the parent rows of a merged cell written, and the one timer that asks for a frame
 * once a quiet window passed.
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Cut } from '../cuts.ts'
import type { Batch, createWorldBatches } from '../batches.ts'
import type { Cell, Group, Joined } from './cells.ts'
import { writeParents, type Merged } from './merged.ts'
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { nodeWrites } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { QUIET_MS, createQuietTimer, quietNow, type QuietTimer } from '../quietWindow.ts'

/** What the assemblies read of the world: its batches, whether a mesh is shown, the rows they
 *  touch, the row of a merged cell's mesh written, and a resource held by the session or let go. */
export type Parts = {
  batches: ReturnType<typeof createWorldBatches>
  shown: (mesh: Mesh) => boolean
  touch: (batch: Batch, row: number) => void
  writeOwner: (owner: Mesh) => void
  hold: (cut: Cut, held: boolean) => void
  release: (cut: Cut) => void
  /** The world's clock, in milliseconds, for a world on a fixed time step (`WorldOptions.fixedTimeStep`,
   *  `frames/frames.ts`): what the assemblies wait on; unset, the wall clock. */
  clock?: () => number
}

/** What the assemblies hold: the groups and their placements, the merged meshes, and what waits. */
export type AssemblyState = {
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
  /** The frame asked once a quiet window passed (`createQuietTimer`), which `wake`s the world. */
  timer: QuietTimer
  /** A frame asked; `seat`, its seat pass too (a merged mesh landed). */
  wake: (seat: boolean) => void
}

/** The time the assemblies read, in milliseconds: the wall clock, or, for a world on a fixed time step,
 *  the world's clock its frames advance — the reference's `-FixedTimeStep`: two runs of one sequence
 *  of frames then begin merging the same cells at the same frames (a merge lands when its worker
 *  answers). */
export const assemblyNow = (state: AssemblyState) => quietNow(state.parts.clock)

/** A frame asked once `delay` passed (`QUIET_MS` by default), the earliest asked standing
 *  (`QuietTimer.later`). */
export const later = (state: AssemblyState, delay = QUIET_MS) => state.timer.later(delay)

/** `cell` changed: undone at once when merged, merged again once quiet. */
export function changed(state: AssemblyState, cell: Cell) {
  cell.changed = assemblyNow(state)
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
  // Held by the session still: let go at its next opening, or with the world.
  for (const cut of state.orphans) if (!cut.held) state.orphans.delete(cut)
  state.orphans.add(merged.cut)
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
export function newAssemblyState(parts: Parts): AssemblyState {
  const state: AssemblyState = {
    parts,
    groups: new Map(),
    joined: new Map(),
    owners: new Map(),
    orphans: new Set(),
    apart: new Set(),
    named: () => [],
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
    // Its frame wakes the world through `wake`, which the runtime sets after.
    timer: createQuietTimer(
      () => assemblyNow(state),
      () => state.wake(false),
    ),
    wake: () => {},
  }
  return state
}
