/**
 * THE STEPS OF A WORLD'S ASSEMBLIES: the placements of a group placed in their cells once quiet, a
 * quiet cell merged in a page worker once the view reaches it (`ahead.ts`), nearer first, and a
 * merged cell given way to once its mesh is resident.
 */
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { assembleRuntimePrimitive } from '../../../geometry/runtime/runtimePrimitive.ts'

import { newResource, type Cut } from '../cuts.ts'
import { served } from '../../../geometry/streaming/served.ts'
import type { PlacementGrowth } from '../../../placement/engineSceneUpdates.ts'
import { cellGrid, cellOf, standsAt } from './cells.ts'
import type { Cell, Group, Joined } from './cells.ts'
import { assemblyRequest } from './request.ts'
import { castAs } from './merged.ts'
import {
  awaitSteps,
  changed,
  giveUp,
  goLive,
  placedAside,
  worldNow,
  type AssemblyState,
} from './assemblyState.ts'
import { QUIET_MS, later } from '../quietWindow.ts'
import { LIVE_MS } from '../residentWait.ts'

/** What a page worker's build of a cell gives (`assembleRuntimePrimitive`). */
type AssembledPrimitive = Awaited<ReturnType<typeof assembleRuntimePrimitive>>

/** The cells merged at once: one page worker each, the others left to the streaming. */
const BUILDS = 2

/** The world's terms a merge orders its placements by: where they stand, then the turn and scale
 *  of copies standing at one point. */
const ORDER_TERMS = [12, 13, 14, 0, 1, 2, 4, 5, 6, 8, 9, 10]

/** @internal The order a cell's placements are merged in, and the first its merged mesh stands at: by their
 *  worlds (`ORDER_TERMS`) — never the order they joined it in, which a move, a growth or the frames a
 *  session opened on decide, and which the merge's levels and the single-precision vertices about
 *  its origin follow. Reads the worlds in place: a sort allocates nothing. */
export function byPlace(a: Mesh, b: Mesh) {
  const p = a.matrixWorld.elements,
    q = b.matrixWorld.elements
  for (const k of ORDER_TERMS) if (p[k] !== q[k]) return p[k] - q[k]
  return 0
}

/** @internal How long a group none of whose placements is placed waits for its last ones to be quiet, past
 *  its first quiet one: a moved rig settles at once, while a member that keeps moving or a stream
 *  still arriving leaves the quiet ones placed after it, as they ever were. */
export const WAIT_ALL_MS = 2_000

/** The placements of `cell` its merge takes — all but those volatile in it (`volatile`), which
 *  draw themselves —, in the order they are merged in, or none while one of them waits on a row (a
 *  full batch): the cell is merged once it holds one. */
function steadyOf(state: AssemblyState, cell: Cell) {
  const steady: Mesh[] = []
  for (const mesh of cell.members) {
    if (state.volatile.get(mesh) === cell) continue
    if ((state.parts.batches.seats.get(mesh)?.row ?? -1) < 0) return undefined
    steady.push(mesh)
  }
  return steady.sort(byPlace)
}

/** A build of a cell: the version it merges, its resource's key, its placements in order and the
 *  origin its merged mesh stands at. */
type Build = {
  version: number
  key: string
  order: Mesh[]
  origin: readonly [number, number, number]
}

/** `built` landed for `cell`: its merged mesh seated hidden, held by the cell at once — a step that
 *  throws then gives it up, its resource let go. False, the build let go, when the cell changed
 *  meanwhile or the world is gone. */
function land(state: AssemblyState, cell: Cell, build: Build, built: AssembledPrimitive) {
  const { parents: placed, ...runtime } = built
  if (state.disposed || cell.version !== build.version) return (served.release(runtime.urls), false)
  const { order, origin } = build
  const first = state.joined.get(order[0])!.batch
  let cut: Cut | undefined, owner: Mesh
  try {
    const { drawn, doubleSided } = first.cut
    cut = newResource({ key: build.key, drawn, doubleSided }, runtime)
    owner = new Mesh(cut.geometry, first.entry.material)
  } catch (error) {
    if (cut) state.parts.hold(cut, false)
    else served.release(runtime.urls)
    throw error
  }
  cut.users.add(owner)
  const holds = new Set(order)
  const merged = { owner, cut, order, parents: placed, live: false, waited: 0, holds }
  cell.merged = merged
  cell.landed = true
  state.owners.set(owner, merged)
  owner.position.set(...origin)
  castAs(owner, order[0])
  // Seated hidden: its coarse levels would draw over its placements' own until it goes live.
  state.parts.batches.seatCell(owner, cut, first.entry)
  state.parts.writeOwner(owner)
  return true
}

/** Merges `cell` in a page worker; its placements give way once the merged mesh is resident. */
function merge(state: AssemblyState, cell: Cell, order: Mesh[]) {
  // The cell's origin, where its merged mesh stands: its vertices are held about it, in single
  // precision, however far the cell lies.
  const build: Build = {
    version: (cell.merging = cell.version),
    key: `assembly:${++state.merges}`,
    order,
    origin: standsAt(order[0]),
  }
  const rootsOf = (mesh: Mesh) => state.joined.get(mesh)!.batch.cut.runtime.roots!
  state.building++
  let landed = false
  // Built inside the chain: a request that throws gives the cell up like a refused one.
  void Promise.resolve()
    .then(() => assembleRuntimePrimitive(assemblyRequest(order, rootsOf, build.origin)))
    .then((built) => void (landed = land(state, cell, build, built)))
    // A cell that cannot be merged draws its placements, and waits on nothing until it changes.
    .catch((error) => {
      if (cell.version !== build.version) return
      // The merge refused by name is refused again; a worker gone may build it in the next session.
      if (`${error}`.includes('INVALID_ASSEMBLY')) cell.refused = cell.version
      giveUp(state, cell)
    })
    // A merged mesh landed is seated by the frame it asks.
    .finally(() => {
      if (cell.merging === build.version) cell.merging = undefined
      state.building--
      if (!state.disposed) state.wake(landed)
    })
}
/** Every placement of `group` unplaced again, before those still waiting — they joined
 *  earlier —, its cells undone: its side is measured anew. */
function unplaceAll(state: AssemblyState, group: Group) {
  const placed: Joined[] = []
  for (const cell of group.cells.values()) {
    for (const mesh of cell.members) {
      const joined = state.joined.get(mesh)!
      joined.cell = undefined
      placed.push(joined)
    }
    cell.members.clear()
    changed(state, cell)
  }
  group.cells.clear()
  for (let k = placed.length - 1; k >= 0; k--) group.unplaced.unshift(placed[k])
}
/** The placements of `group` waiting to be placed that are quiet, in the order they joined: the
 *  walk stops at the first that is not, a frame asked once it is. */
export function quietRun(state: AssemblyState, group: Group, t: number) {
  const ready: Joined[] = []
  for (let joined = group.unplaced.first; joined; joined = joined.after) {
    const quietIn = QUIET_MS - (t - joined.at)
    if (quietIn > 0) {
      later(state, quietIn)
      break
    }
    ready.push(joined)
  }
  return ready
}

/** The placements of `group` that joined `QUIET_MS` ago, each placed in the cell it stands in —
 *  each cell changed once —; the others wait. A group none of whose placements is placed — new, or
 *  every one moved under a parent — waits until all are quiet, `WAIT_ALL_MS` at most, and is
 *  measured from them, as a world opened with them there measures it: its grid is never the one a
 *  former pose or the first quiet few laid. A group that keeps placed ones keeps its grid until it
 *  holds four times more, so a group still streaming in is not cut again each step. False while
 *  some wait. */
export function place(state: AssemblyState, group: Group, t: number) {
  let ready = quietRun(state, group, t)
  if (!ready.length) return !group.unplaced.size
  const placed = group.count - group.unplaced.size
  if (!placed && ready.length < group.unplaced.size) {
    const waited = t - ready[0].at - QUIET_MS
    if (waited < WAIT_ALL_MS) return (later(state, WAIT_ALL_MS - waited), false)
  }
  if (!placed || placed + ready.length > 4 * group.sizedFrom) {
    unplaceAll(state, group)
    ready = quietRun(state, group, t)
    const { side, corner } = cellGrid(ready.map(({ mesh }) => standsAt(mesh)))
    group.side = side
    group.corner = corner
    group.sizedFrom = ready.length
  }
  const touched = new Set<Cell>()
  for (const joined of ready) {
    const { mesh } = joined
    const key = cellOf(standsAt(mesh), group.side, group.corner)
    let cell = group.cells.get(key)
    if (!cell) group.cells.set(key, (cell = { key, members: new Set(), changed: t, version: 0 }))
    cell.members.add(mesh)
    joined.cell = cell
    joined.world = worldNow(mesh)
    group.unplaced.remove(joined)
    // A placement volatile in its cell, or one its merged mesh never held, leaves it as it is.
    if (!placedAside(state, cell, joined)) touched.add(cell)
  }
  touched.forEach((cell) => changed(state, cell))
  return !group.unplaced.size
}
/** Whether a source joined in place draws with all its pages (`PlacementGrowth.sourceResident`). */
export type SourceResident = NonNullable<PlacementGrowth['sourceResident']>

/** One step of `cell`, `dt` after the last: found ready to merge once quiet and reached by the view
 *  (`AssemblyState.ready`), given way to once its merged mesh is `resident`. True while it waits on
 *  a frame; it leaves `pending` once it waits on nothing. */
export function stepCell(
  state: AssemblyState,
  cell: Cell,
  resident: SourceResident,
  t: number,
  dt: number,
) {
  const { parts } = state
  const { merged } = cell
  if (merged) {
    const seat = parts.batches.seats.get(merged.owner)
    if (seat?.batch.rows && seat.row >= 0 && resident(seat.batch.rows, seat.row))
      goLive(state, merged, true)
    // Its cell gives it up until it changes once it waited `LIVE_MS`.
    else if ((merged.waited += dt) < LIVE_MS) return true
    else giveUp(state, cell)
  } else if (cell.merging !== undefined) return false
  else if (cell.given !== cell.version && cell.members.size > 1) {
    // Not quiet: a frame is asked once it is. Out of view and far: set aside, tested again once
    // the view may reach it (`setView`).
    if (t - cell.changed < QUIET_MS) later(state, QUIET_MS - (t - cell.changed))
    else if (!state.view || state.view.reaches(cell)) state.ready.push(cell)
    else {
      state.pending.delete(cell)
      state.far.add(cell)
      state.view.setAside()
    }
    return false
  }
  // Drawn, given up, or nothing left to merge: it waits on nothing.
  state.pending.delete(cell)
  return false
}

/** The view set as its camera stands now (`AssemblyView.set`), while a cell waits on the steps or
 *  stands aside (`AssemblyState.far`), and those standing aside it may reach now back among those
 *  each step visits: tested again only once it may reach them (`AssemblyView.rewalk`), none while
 *  it stands still. Takes no number: a step's frame boxes none. */
export function setView(state: AssemblyState) {
  const { view, far, pending } = state
  if (!view || !(pending.size || far.size)) return
  view.set()
  if (view.rewalk(!far.size))
    for (const cell of far) if (view.reaches(cell)) awaitSteps(state, cell)
}

/** The lower rank by distance from the view first (`Cell.rank`). */
const byRank = (a: Cell, b: Cell) => a.rank! - b.rank!

/** The cells a step found ready (`stepCell`) merged, nearer the view first (`ahead.ts`, `rank`), as
 *  many as page workers are free (`BUILDS`); the others are found again at the next step. */
export function mergeReady(state: AssemblyState) {
  const { ready, view } = state
  if (view && ready.length > 1 && state.building < BUILDS) {
    for (const cell of ready) cell.rank = view.rank(cell)
    ready.sort(byRank)
  }
  for (let k = 0; k < ready.length && state.building < BUILDS; k++) {
    const cell = ready[k],
      steady = steadyOf(state, cell)
    if (steady && steady.length > 1) merge(state, cell, steady)
    // Its volatile placements aside, one left or none: nothing to merge. Placements waiting on a
    // row: the frame that seats them steps it again.
    else if (steady) state.pending.delete(cell)
  }
  ready.length = 0
}
