/**
 * THE STATE OF A WORLD'S ASSEMBLIES and the steps every part of them shares: a cell changed, undone
 * or given up, the parent rows of a merged cell written, and the one timer that asks for a frame
 * once a quiet window passed (`../quietWindow.ts`, `later`).
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { Cut } from '../cuts.ts'
import type { Batch, createWorldBatches } from '../batches.ts'
import type { Cell, Group, Joined } from './cells.ts'
import { writeParents, type Merged } from './merged.ts'
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { nodeWrites } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { later, quietNow, type QuietTimer } from '../quietWindow.ts'
import { createAssemblyView, type AssemblyView } from './ahead.ts'

/** What the runtime lends the assemblies at their making (`../runtime.ts`): the frame they ask —
 *  `seat`, its seat pass too, a merged mesh landed —, the objects the world names one by one (an
 *  outline's, a camera's hidden or only shown ones), read each step: they draw themselves, and the
 *  camera the world draws from, its cells merged ahead of it (`ahead.ts`; none, each once quiet).
 *  Given at the making, never set on what `createWorldAssemblies` returns: an object literal
 *  holding an accessor is made a dictionary, and every call the frame makes on it looks its member
 *  up by name. */
export type AssemblyHooks = {
  wake?: (seat: boolean) => void
  named?: () => readonly Object3D[]
  /** The camera the world draws from now: a world's camera may be another at each frame. */
  camera?: () => Camera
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
  /** The quiet cells the view did not reach (`ahead.ts`): out of `pending`, no step visits them
   *  till the view may reach them (`AssemblyView.rewalk`) or they change. */
  far: Set<Cell>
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
  /** Each placement that keeps changing, by the cell it is volatile in: it draws itself, left out
   *  of that cell's merges (`leftAside`). */
  volatile: Map<Mesh, Cell>
  /** The view the cells merge ahead of (`ahead.ts`), none for a world without a camera, and the
   *  cells a step found ready to merge, merged nearer it first. */
  view: AssemblyView | undefined
  ready: Cell[]
  /** The world is gone: a build that lands is let go. */
  disposed: boolean
  /** A frame asked; `seat`, its seat pass too (a merged mesh landed). */
  wake: (seat: boolean) => void
}

/** `cell` waits on the steps again: among those each step visits, out of those set aside. */
export function awaitSteps(state: AssemblyState, cell: Cell) {
  state.far.delete(cell)
  state.pending.add(cell)
}

/** `cell` changed: undone at once when merged, merged again once quiet. */
export function changed(state: AssemblyState, cell: Cell) {
  cell.changed = quietNow(state)
  cell.version++
  undo(state, cell)
  awaitSteps(state, cell)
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

/** `mesh`'s world as it stands now: its version once the matrices a pose written since left to
 *  compose are composed. Read as a move is told, the version alone is the world the last frame
 *  composed, and a placement moved stood where it was placed. */
export function worldNow(mesh: Mesh) {
  mesh.updateWorldMatrix(true, false)
  return mesh._worldVersion
}

/** Whether `joined`'s placement stands as it was placed: drawing the resource it drew, at the world
 *  it stood at (`worldNow`) — hidden, in another material, with other switches or casting, still in
 *  place. */
export const standsAsPlaced = ({ parts }: AssemblyState, { mesh, batch, world }: Joined) =>
  parts.batches.seats.get(mesh)?.batch.cut === batch.cut && worldNow(mesh) === world

/** Whether `cell` stays as it is as `joined`'s placement leaves it: one volatile in it, drawn by
 *  itself, or one its merged mesh does not hold (`Merged.holds`), which leaves nothing of its own in
 *  it. False, the cell changing, for any other. One that leaves it in place, still in the world
 *  (`inPlace`, `standsAsPlaced`), once a merge of it landed (`Cell.landed`), turns volatile in it:
 *  its next merges leave it out. */
export function leftAside(state: AssemblyState, cell: Cell, joined: Joined, inPlace: boolean) {
  const { mesh } = joined,
    { merged } = cell
  if (state.volatile.get(mesh) === cell) return true
  if (inPlace && cell.landed && standsAsPlaced(state, joined)) state.volatile.set(mesh, cell)
  return !!merged && !merged.holds.has(mesh)
}

/** Whether `cell` stays as it is as `joined`'s placement is placed in it: one volatile in it, one
 *  that joined by a change in place (`Joined.changing`) once a merge of it landed — volatile in it
 *  from now on —, or one its merged mesh never held, drawing itself beside it till the cell changes.
 *  One volatile in another cell is so no more. */
export function placedAside(state: AssemblyState, cell: Cell, { mesh, changing }: Joined) {
  const volatileIn = state.volatile.get(mesh)
  if (volatileIn === cell) return true
  if (volatileIn) state.volatile.delete(mesh)
  if (changing && cell.landed) return (state.volatile.set(mesh, cell), true)
  return !!cell.merged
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
  far: new Set(),
  eligible: false,
  building: 0,
  merges: 0,
  stepped: undefined,
  switchEdits: offsetSwitchEdits(),
  writesRead: nodeWrites(),
  bySlot: new Map(),
  volatile: new Map(),
  view: parts.camera && createAssemblyView(parts.camera),
  ready: [],
  disposed: false,
  timer: undefined,
  timerAt: 0,
  wake: parts.wake ?? (() => {}),
})
