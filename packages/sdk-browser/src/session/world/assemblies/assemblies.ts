/**
 * THE RUN-TIME ASSEMBLIES OF A WORLD: the static placements a page made, merged cell by cell
 * (`cells.ts`) into the levels above them as the compiler merges an assembly's instances, and drawn
 * by the engine's one rule for it: each placement's row names the group above its root
 * (`PlacementRows.rootParent`), which draws in its stead once its error no longer shows
 * (`geometry/dag/shader/rootParentWgsl.ts`). A cell quiet for `QUIET_MS` is merged in a page worker,
 * `BUILDS` at once, into a resource drawn by a mesh no scene holds (`Merged.owner`); its placements
 * give way only once that mesh draws with all its pages resident (`PlacementGrowth.sourceResident`),
 * so no image loses one. A placement that goes, moves or changes the resource it draws undoes its
 * cell at once; the cell is merged anew once quiet, and once the view sees it or its streaming
 * reaches it (`ahead.ts`), nearer first — its placements draw themselves meanwhile, culled. One its
 * merged mesh never held draws itself beside it until the cell changes. One that keeps changing —
 * once its cell merged, it hides, shows, or changes its material, switches or casting in place —
 * is left out of the cell's merges from then on, volatile: undone once, the cell is merged again
 * without it, it draws itself beside the rest merged as one, and its switches change no cell again
 * (`leftAside`, `placedAside`). Each frame's step visits only the cells something waits on.
 */
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { ModelSession } from '../models/modelJoin.ts'
import type { Batch } from '../batches.ts'
import type { Stands } from '../poses/drawnFrom.ts'
import { assemblyGroup, type Joined } from './cells.ts'
import { Waiting } from './waiting.ts'
import { offsetSwitchEdits } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { nodeWrites, nodesWrittenSince } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import {
  awaitSteps,
  changed,
  goLive,
  leftAside,
  newAssemblyState,
  standsAsPlaced,
  worldNow,
  type AssemblyState,
  type Parts,
} from './assemblyState.ts'
import { later, quietNow } from '../quietWindow.ts'
import { mergeReady, place, quietRun, setView, stepCell } from './stepping.ts'
import { stepSpan } from '../residentWait.ts'
import { assemblyOf } from './assemblyOf.ts'

/** `mesh` joins the group `key` its batch, casting and switches name, to be placed once quiet —
 *  `changing`: by a change in place (`Joined.changing`) —; none for a mesh that joins no assembly,
 *  or that is hidden: a merged cell shows whatever it holds. */
function join(
  state: AssemblyState,
  mesh: Mesh,
  batch: Batch,
  key = assemblyGroup(mesh, batch, state.apart),
  changing = false,
) {
  if (!key || !state.parts.shown(mesh)) return
  let group = state.groups.get(key)
  if (!group) {
    group = {
      key,
      side: 1,
      corner: [0, 0, 0],
      sizedFrom: 0,
      count: 0,
      cells: new Map(),
      unplaced: new Waiting(),
    }
    state.groups.set(key, group)
  }
  group.count++
  const joined: Joined = {
    mesh,
    group,
    batch,
    at: quietNow(state),
    moved: false,
    changing,
    world: worldNow(mesh),
    cell: undefined,
    before: null,
    after: null,
  }
  state.joined.set(mesh, joined)
  group.unplaced.push(joined)
  state.unplaced.add(group)
  later(state)
}
/** `mesh` leaves its group and the cell it was placed in, which changes — but for a placement
 *  volatile in it (`leftAside`); one that leaves it in place once a merge of it landed, still in the
 *  world (`inPlace`) — hidden, given another material, switches or casting —, turns volatile in it.
 *  A merged cell stays for its placements to come back to; a group left with no placement and no
 *  cell goes. */
function leave(state: AssemblyState, mesh: Mesh, inPlace = true) {
  const joined = state.joined.get(mesh)
  if (!joined) return
  state.joined.delete(mesh)
  const { group, cell } = joined
  group.count--
  if (!cell) group.unplaced.remove(joined)
  else if (cell.members.delete(mesh)) {
    if (!leftAside(state, cell, joined, inPlace)) changed(state, cell)
    if (!cell.members.size && !cell.merged) {
      group.cells.delete(cell.key)
      state.far.delete(cell)
    }
  }
  if (group.count || group.cells.size) return
  state.groups.delete(group.key)
  state.unplaced.delete(group)
}

/** `mesh`, seated in `batch`, joins the group they name now — or none —, leaving the one it was
 *  in: the same batch may name another (a switch written, a body the simulation now moves), and one
 *  standing where it stood is a change in place (`standsAsPlaced`). */
function regroupMesh(state: AssemblyState, mesh: Mesh, batch: Batch) {
  const joined = state.joined.get(mesh),
    key = assemblyGroup(mesh, batch, state.apart)
  if (joined ? joined.batch === batch && joined.group.key === key : !key) return
  const changing = !!joined && standsAsPlaced(state, joined)
  leave(state, mesh)
  join(state, mesh, batch, key, changing)
}

/** Each merged cell waits again on its mesh, resident in it, its placements drawing themselves; a
 *  cell given up — its mesh never resident in the session gone, maybe — is merged again. */
function reopen(state: AssemblyState) {
  for (const group of state.groups.values())
    for (const cell of group.cells.values()) {
      const { merged } = cell
      if (merged?.live) goLive(state, merged, false)
      if (merged) merged.waited = 0
      // A merge refused is refused again, whatever the session; a merged mesh that never drew may draw.
      else if (cell.given === undefined || cell.given === cell.refused) continue
      cell.given = undefined
      awaitSteps(state, cell)
    }
}

/** Every placement under `node` leaves its cell and joins its group again, placed once quiet. */
function rejoin(state: AssemblyState, node: Object3D) {
  if (!state.eligible) return
  node.traverse((child) => reseat(state, child as Mesh))
}

/** `mesh` leaves its cell and joins its group again, placed once quiet — `changing`: by a change
 *  in place (`Joined.changing`). */
function reseat(state: AssemblyState, mesh: Mesh, changing = false) {
  const seat = state.parts.batches.seats.get(mesh)
  leave(state, mesh)
  if (seat) join(state, mesh, seat.batch, undefined, changing)
}

/** `node` moved, hid, showed or changed how it casts: every placement under it leaves its cell and
 *  joins its group again, placed once quiet. One still waiting to be placed only waits again, its
 *  group read once it is quiet (`reread`): under a parent that turns, all of them move each frame. */
function moved(state: AssemblyState, node: Object3D) {
  if (!state.eligible) return
  const t = quietNow(state)
  let waiting = false
  node.traverse((child) => void (waiting = movedOne(state, child as Mesh, t) || waiting))
  if (waiting) later(state)
}

/** `mesh` alone moved, at `t` (`moved`): whether it waited to be placed, and waits again. */
function movedOne(state: AssemblyState, mesh: Mesh, t: number) {
  const joined = state.joined.get(mesh)
  // A hidden placement joins no group, whichever it would name.
  if (!joined && !state.parts.shown(mesh)) return false
  // Shown, or placed and standing where it stood: a change in place.
  if (!joined || joined.cell) {
    reseat(state, mesh, !joined || standsAsPlaced(state, joined))
    return false
  }
  joined.at = t
  joined.moved = true
  // The walk of a group's waiting stops at the first not quiet: they stand in the order they joined.
  joined.group.unplaced.toBack(joined)
  return true
}

/** `mesh` left the scene and came back, none under it told, and stands so to its row (`stands`): at
 *  the pose drawn, its world's version alone moved, and is read again; drawn as it stands, it keeps
 *  its place in its cell, else it moved or changed in place. */
function back(state: AssemblyState, mesh: Mesh, stands: Stands) {
  if (!state.eligible) return
  const joined = state.joined.get(mesh)
  if (joined && stands !== 'moved') joined.world = worldNow(mesh)
  if (stands !== 'drawn' && movedOne(state, mesh, quietNow(state))) later(state)
}

/** A placement that only waited again (`moved`) joins the group it names now, if any, before it is
 *  placed. */
function reread(state: AssemblyState, joined: Joined) {
  if (!joined.moved) return
  joined.moved = false
  const { mesh } = joined
  const seat = state.parts.batches.seats.get(mesh)
  if (seat && state.parts.shown(mesh)) regroupMesh(state, mesh, seat.batch)
  else leave(state, mesh)
}

/** The objects the world names one by one now stand apart (`standsApart`): each one that came or
 *  went has its placements join their groups again — out of them, or back in. One destroyed since
 *  the last image (`_alive`) is walked no more: its placements left their cells with it. */
function reapart(state: AssemblyState) {
  const named = new Set(state.named())
  const before = state.apart
  if (named.size === before.size && [...named].every((node) => before.has(node))) return
  state.apart = named
  for (const node of new Set([...before, ...named]))
    if (node._alive && before.has(node) !== named.has(node)) rejoin(state, node)
}

/** Every placement whose switches now name another group — or one, or none — leaves its cell and
 *  joins that group: a switch write tells no link, but moves `offsetSwitchEdits` and notes its node
 *  (`nodeWrites`); the nodes written since are read, every seated one once the journal no longer
 *  holds them. */
function regroup(state: AssemblyState) {
  const edits = offsetSwitchEdits(),
    writes = nodeWrites()
  const from = state.writesRead
  state.writesRead = writes
  // Until a mesh names a group, a switch written changes none.
  if (edits === state.switchEdits || !state.eligible) return
  state.switchEdits = edits
  const written = new Set<Mesh>()
  const journaled = nodesWrittenSince(
    from,
    (slot) => {
      const mesh = state.bySlot.get(slot)
      if (mesh) written.add(mesh)
    },
    writes,
  )
  for (const mesh of journaled ? written : [...state.bySlot.values()]) {
    const seat = state.parts.batches.seats.get(mesh)
    if (seat) regroupMesh(state, mesh, seat.batch)
  }
}

/** The world is gone: no frame is asked again, each merged resource is let go. */
function dispose(state: AssemblyState) {
  state.disposed = true
  clearTimeout(state.timer)
  state.timer = undefined
  // Each merged cell's resource is let go; one a session still held when its cell undid it goes
  // with the world's table (`../cuts.ts`, `dispose`).
  for (const { cut } of state.owners.values()) {
    cut.users.clear()
    state.parts.hold(cut, false)
  }
  // What a resolve still in flight forgets afterwards finds nothing to undo or to join.
  for (const held of [state.groups, state.joined, state.owners, state.bySlot]) held.clear()
  state.volatile.clear()
  state.unplaced.clear()
  state.pending.clear()
  state.far.clear()
}

/** Quiet placements placed in their cells, quiet cells merged, merged cells resident given way to.
 *  True while something waits on a frame. */
function stepAll(state: AssemblyState, session: ModelSession | undefined) {
  regroup(state)
  // Until a mesh may join, what the world names changes nothing.
  if (state.eligible) reapart(state)
  const t = quietNow(state),
    dt = stepSpan(t, state.stepped)
  state.stepped = t
  for (const group of state.unplaced) {
    for (const joined of quietRun(state, group, t)) reread(state, joined)
    if (place(state, group, t)) state.unplaced.delete(group)
  }
  // A session that cannot tell when a merged mesh is resident merges nothing.
  const resident = session?.sourceResident
  if (!resident) return false
  setView(state)
  let waiting = false
  for (const cell of state.pending) waiting = stepCell(state, cell, resident, t, dt) || waiting
  mergeReady(state)
  return waiting
}

/** The run-time assemblies of a world of `parts`, the runtime's hooks among them
 *  (`AssemblyHooks`). */
export function createWorldAssemblies(parts: Parts) {
  const state = newAssemblyState(parts)
  return {
    /** Whether `mesh` is the mesh a live merged cell is drawn by: shown wherever it is seated, hidden
     *  until live. */
    owns: (mesh: Mesh) => !!state.owners.get(mesh)?.live,
    /** `mesh` is seated in `batch`: it joins its group, or leaves the one it was in. */
    seated(mesh: Mesh, batch: Batch) {
      // A resolve still in flight once the world is gone joins nothing.
      if (state.disposed) return
      state.bySlot.set(mesh.index, mesh)
      // A placement that may join one, once what keeps it out is lifted, makes moves and switch
      // writes read again.
      state.eligible ||= !!batch.cut.runtime.roots
      regroupMesh(state, mesh, batch)
    },
    /** `mesh` no longer draws. */
    left(mesh: Mesh) {
      if (state.bySlot.get(mesh.index) === mesh) state.bySlot.delete(mesh.index)
      leave(state, mesh, false)
      // Hidden, it held no cell, but stays volatile in the one it left till it is gone.
      state.volatile.delete(mesh)
    },
    /** A session opened: each merged cell waits again on its mesh, resident in it, its placements
     *  drawing themselves meanwhile. */
    reopened: () => state.disposed || reopen(state),
    /** `node` moved, hid, showed or changed how it casts: every placement under it leaves its cell
     *  and joins its group again — the one its casting names now —, placed again once quiet. */
    moved: (node: Object3D) => state.disposed || moved(state, node),
    /** `mesh` alone left the scene and came back, and stands so to what it is drawn from. */
    back: (mesh: Mesh, stands: Stands) => state.disposed || back(state, mesh, stands),
    /** One step before a frame: quiet placements placed in their cells, quiet cells merged, merged
     *  cells resident given way to. True while something waits on a frame. */
    step: (session: ModelSession | undefined) => !state.disposed && stepAll(state, session),
    /** The run-time assembly `object` is placed in now, or `null` (`assemblyOf.ts`): read in O(1),
     *  for `world.diagnostic.assemblyOf`. */
    of: (object: Object3D) => assemblyOf(state, object),
    /** The world is gone (`runtime.ts`). */
    dispose: () => dispose(state),
  }
}
