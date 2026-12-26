/**
 * THE SEATS OF A WORLD'S MESHES: the row each mesh is drawn from, in the batch of its resource and
 * material entry (`batches.ts`), and how a mesh moves from one batch to another without a frame
 * that draws it nowhere. A mesh drawn from a row that is given another batch — another geometry,
 * another material entry, the copy of an entry it shared, a material's `side` or `transparent`
 * written, a feature turned on — keeps drawing from that row while the rows it moves to are taken
 * hidden and join the session; it is handed over to the newest of them that draws with the pages
 * the camera asks of it resident (`handOver`, `draws`), the row it leaves parked in the same write.
 * A page that rebuilds a mesh every frame thus draws, at worst, the one the session joined last.
 */
import type { JoinFlights } from './joinFlights.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { clearRootParents, seatRowSources, type PlacementRows } from '../../placement/rows/rows.ts'
import type { EngineSceneUpdates, PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import type { Cut } from './cuts.ts'
import type { MaterialEntry } from './materials/materials.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WorldRanks } from './ranks.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { LIVE_MS } from './residentWait.ts'
import type { Arrival } from './leaving.ts'
import { unseenDraws } from './unseen.ts'

/**
 * A drawn resource: one geometry resource worn with one material entry; it is what the session
 * draws it from (`DrawSource`), its rows the placements. Its placements are the
 * rows of one instance buffer (`placement/rows/rows.ts`) the session reads in place; `owners` says
 * which mesh holds each row, `free` which rows are parked and ready to be taken.
 */
export type Batch = DrawSource & {
  readonly key: string
  readonly cut: Cut
  /** How its meshes wear `cut` — material, bones, waves, sides —: its key among `cut`'s batches. */
  readonly way: string
  readonly entry: MaterialEntry
  /** Its meshes are cloths (`drawnTwoSided`): their surface is drawn on both faces. */
  readonly twoSided: boolean
  /** The surface its rows are worn as (`materials/materials.ts`), built once with the batch; the one
   *  it is drawn in (`DrawSource.wear`) from the day a page gives its drawables another. */
  surface: PageSurface
  /** Its rank among the world's batches, given at its first seat and kept: the order it is
   *  drawn in among the others of its depth. */
  readonly order: number
  rows: PlacementRows | null
  /** The mesh each row is drawn from, `null` for none: its rows' sources (`PlacementRows.sources`),
   *  read-only but to their one writer (`seatRowSources`). */
  readonly owners: readonly (Mesh | null)[]
  readonly free: number[]
  /** Meshes that wear this resource now: those drawn from a row of it, and those waiting for one
   *  or moving to one. */
  readonly wearers: Set<Mesh>
}
/** Where a mesh is drawn: its batch and, once it holds them, its rows — the one of a mesh, or the
 *  first of an instanced mesh's, one per placement from it on (`rowsOf`). */
export type Seat = { batch: Batch; row: number }

/** A seat a mesh drawn from another moves to: its rows taken hidden, drawn from once they draw
 *  (`handOver`); `waited` the time it waited on their pages (`LIVE_MS`). */
export type Next = Seat & { waited: number }

/** The surface a resource is worn as by a material entry (`MaterialsTable.surfaceOf`). */
export type BatchWear = (entry: MaterialEntry, cut: Cut, twoSided: boolean) => PageSurface

/** What a world's batches hold (`createWorldBatches`). */
export type BatchState = {
  touched: (batch: Batch, from: number, to: number) => void
  wear: BatchWear
  ranks: WorldRanks
  /** Told, by name, when the session does not take a batch. */
  refused: (what: string, reason: string) => void
  /** Told when a batch's join settled with meshes waiting in it: a seat pass grows its rows now. */
  landed: () => void
  /** Told when a mesh drawn from a row takes the rows it moves to: they are written at its pose,
   *  hidden — the camera's cut walks them at it for the pages its view asks (`webgpuSourceAsked`). */
  hidden: (mesh: Mesh, seat: Seat) => void
  /** Told when a row a mesh moved to is let go before its hand-over to it — the mesh went back,
   *  left, or was handed over to a newer row —: the camera's cut walks it no more, and a mesh that
   *  takes it again is asked for anew (`EngineSceneUpdates.sourceLetGo`). */
  released: (seat: Seat) => void
  /** Whether the scene lost `mesh` and the world draws it still, till what replaces it draws
   *  (`contentsHeld.ts`, `stays`). */
  keeps: (mesh: Mesh) => boolean
  /** The batches the session refused and said, until the next opening. */
  refusals: Set<Batch>
  /** The batches handed to the session, not yet taken or refused. */
  flights: JoinFlights
  /** Rows taken, freed or reallocated so far, a merged cell's own left out: its mesh hangs from no
   *  parent and is no body, so nothing that keeps a row by it reads the count. */
  rowChanges: number
  /** The meshes of the merged cells (`assemblies/stepping.ts`). */
  cells: WeakSet<Mesh>
  /** Batches made so far: the next one's `order`. */
  made: number
  /** Each resource's batches, by the way its meshes wear it: a resource cut anew under the key of
   *  one a session still holds has batches of its own. */
  batches: Map<Cut, Map<string, Batch>>
  /** The seat each mesh is drawn from. */
  seats: Map<Mesh, Seat>
  /** The seats each mesh drawn from a row moved to since, oldest first, hidden until one draws. */
  next: Map<Mesh, Next[]>
  /** The meshes seated that no image drew yet (`unseen.ts`), a merged cell's left out. */
  unseen: Set<Object3D>
  /** Batches a mesh waits in. */
  short: Set<Batch>
  /** The batches handed to the session, their join not settled yet. */
  joining: Set<Batch>
  /** The batches the session holds that their last wearer left — handed over to a content cut
   *  anew or another material, gone from the world, a merged cell undone —: no mesh draws them
   *  again (`takeEmptied`). */
  emptied: Set<Batch>
}

/** How many rows `mesh` holds: one per placement of an instanced mesh, its capacity — one at
 *  least, parked while it draws none —, one for any other. */
export const rowsOf = (mesh: Mesh) =>
  isInstancedNode(mesh) ? Math.max(1, mesh.instanceMatrix.count) : 1

/** Takes `mesh`'s rows in `batch`, if free: a mesh's one, or every row of the instanced mesh whose
 *  own batch it is, from the first — none of its rows is ever free. Returns the first, -1 when
 *  they are not. */
export function takeRows(batch: Batch, mesh: Mesh) {
  if (!batch.rows) return -1
  if (!isInstancedNode(mesh)) return batch.free.pop() ?? -1
  if (batch.rows.capacity < rowsOf(mesh)) return -1
  batch.free.length = 0
  return 0
}

/** `mesh` holds the rows of `seat`. */
export function own(state: BatchState, mesh: Mesh, { batch, row }: Seat) {
  if (!state.cells.has(mesh)) state.rowChanges++
  if (batch.rows) seatRowSources(batch.rows, batch.owners, row, row + rowsOf(mesh), mesh)
}

/** Parks the rows of `mesh`'s seat: they keep their place in the session, their flag down. */
function park(state: BatchState, mesh: Mesh, { batch, row: first }: Seat) {
  if (first < 0 || !batch.rows) return
  if (!state.cells.has(mesh)) state.rowChanges++
  const end = first + rowsOf(mesh)
  seatRowSources(batch.rows, batch.owners, first, end, null)
  batch.rows.live.fill(0, first, end)
  // A row taken again names no group above its root: the mesh that takes it says its own.
  clearRootParents(batch.rows, first, end)
  // An instanced mesh's rows are taken again whole, from the first (`takeRows`).
  if (!isInstancedNode(mesh)) batch.free.push(first)
  state.touched(batch, first, end - 1)
}

/** `batch` leaves the table, and what waits on rows. */
export function dropBatch(state: BatchState, batch: Batch) {
  const ways = state.batches.get(batch.cut)
  if (ways?.get(batch.way) === batch) ways.delete(batch.way)
  if (!ways?.size) state.batches.delete(batch.cut)
  state.short.delete(batch)
}

/** `mesh` wears `batch` no more. A batch no session holds goes with its last wearer: its resource
 *  may be let go, and a content cut anew under the same key makes its own; one the session holds
 *  is let go with its resource once its join settled (`takeEmptied`), however its last wearer left
 *  it. */
function unwear(state: BatchState, mesh: Mesh, batch: Batch) {
  batch.wearers.delete(mesh)
  if (batch.wearers.size) return
  if (!batch.rows) dropBatch(state, batch)
  else state.emptied.add(batch)
}

/** `mesh` lets go of `seats`, rows it moved to: it wears their batches no more, their rows parked,
 *  each taken told (`BatchState.released`). */
function letGo(state: BatchState, mesh: Mesh, seats: readonly Seat[]) {
  for (const seat of seats) {
    unwear(state, mesh, seat.batch)
    park(state, mesh, seat)
    if (seat.row >= 0) state.released(seat)
  }
}

/** Takes `mesh` off the seat it is drawn from, its rows left as they are; returns that seat. */
function leave(state: BatchState, mesh: Mesh) {
  const seat = state.seats.get(mesh)
  if (!seat || !state.seats.delete(mesh)) return seat
  unwear(state, mesh, seat.batch)
  return seat
}

const NO_MOVES: readonly Next[] = []

/** The seats `mesh` moved to since the one it is drawn from, oldest first. */
export const movesOf = (state: BatchState, mesh: Mesh) => state.next.get(mesh) ?? NO_MOVES

/** `mesh`'s seat in `batch`, which it wears: the one it moves to there, else the one it is drawn
 *  from. */
export const seatIn = (state: BatchState, mesh: Mesh, batch: Batch) =>
  movesOf(state, mesh).find((seat) => seat.batch === batch) ?? state.seats.get(mesh)!

/** Lets go of the seats `mesh` moved to, from its `from`th on: their rows, never shown, parked. */
function dropMoves(state: BatchState, mesh: Mesh, from = 0) {
  const moves = state.next.get(mesh)
  if (!moves) return
  letGo(state, mesh, moves.splice(from))
  if (!moves.length) state.next.delete(mesh)
}

/** `mesh` is drawn from the `at`th seat it moved to from now on: the seat it leaves, and those it
 *  moved to before, parked. Returns the seat it leaves, which the last drawn frame drew it from. */
function moveTo(state: BatchState, mesh: Mesh, at: number) {
  const moves = state.next.get(mesh)!
  const passed = moves.splice(0, at + 1)
  if (!moves.length) state.next.delete(mesh)
  const seat = passed.pop()!
  letGo(state, mesh, passed)
  const left = leave(state, mesh)
  state.seats.set(mesh, seat)
  if (left) park(state, mesh, left)
  return left
}

/**
 * Seats `mesh` in `batch`. A mesh drawn from a row draws from it still: its rows in `batch` are
 * taken hidden, written at its pose (`BatchState.hidden`), and it is handed over once they draw
 * (`handOver`); one back on a batch it is drawn from or moves to lets go of those it moved to after
 * it. True for a new row whose matrix needs writing; false when waiting, moving or already seated.
 * Rereading dynamic geometry does not move its pose (#573).
 */
export function seatOn(state: BatchState, mesh: Mesh, batch: Batch) {
  const drawn = state.seats.get(mesh)
  const moves = movesOf(state, mesh)
  if ((moves[moves.length - 1] ?? drawn)?.batch === batch) return false
  const back = moves.findIndex((seat) => seat.batch === batch)
  if (back >= 0 || drawn?.batch === batch) return (dropMoves(state, mesh, back + 1), false)
  batch.wearers.add(mesh)
  const seat: Next = { batch, row: takeRows(batch, mesh), waited: 0 }
  if (seat.row < 0) state.short.add(batch)
  else own(state, mesh, seat)
  if (drawn && drawn.row >= 0) {
    const moving = state.next.get(mesh)
    if (moving) moving.push(seat)
    else state.next.set(mesh, [seat])
    if (seat.row >= 0) state.hidden(mesh, seat)
    return false
  }
  leave(state, mesh)
  state.seats.set(mesh, seat)
  if (!state.cells.has(mesh)) state.unseen.add(mesh)
  if (seat.row < 0) return false
  state.touched(batch, seat.row, seat.row + rowsOf(mesh) - 1)
  return true
}

/** Seats the mesh of a merged cell (`BatchState.cells`). */
export function seatCell(state: BatchState, mesh: Mesh, batch: Batch) {
  state.cells.add(mesh)
  return seatOn(state, mesh, batch)
}

/** A mesh no longer drawn: every row it holds is parked, those it moved to included. */
export function unseat(state: BatchState, mesh: Mesh) {
  dropMoves(state, mesh)
  state.unseen.delete(mesh)
  const seat = leave(state, mesh)
  if (seat) park(state, mesh, seat)
}

/** Whether `seat`, one a mesh moves to, waits on its pages: it holds rows of a batch the session
 *  did not refuse. One waiting on a row waits on a seat pass, one refused on the next opening. */
const waitsOnPages = (state: BatchState, { batch, row }: Seat) =>
  row >= 0 && !!batch.rows && !state.refusals.has(batch)

/** Whether `mesh` moves to a seat that waits on its pages (`waitsOnPages`): a hand-over a frame or
 *  a wait for the world's image moves on (`handOver`). */
export const waitsOnHandOver = (state: BatchState, mesh: Mesh) =>
  movesOf(state, mesh).some((seat) => waitsOnPages(state, seat))

/** Whether `seat`, one a mesh moves to, draws now: waiting on its pages (`waitsOnPages`), drawn
 *  with every page the camera's last readback asks of it resident, under the view in place —
 *  `asked`, which lists it for the camera's cut to walk —; under a view the camera has left since,
 *  or on a session that cannot tell the pages asked, with every page resident — `resident`; at once
 *  on a session that cannot tell —; or once it waited `LIVE_MS`, `dt` more counted. */
function draws(
  state: BatchState,
  seat: Next,
  resident: PlacementGrowth['sourceResident'],
  dt: number,
  asked?: EngineSceneUpdates['sourceAsked'],
) {
  if (!waitsOnPages(state, seat)) return false
  const rows = seat.batch.rows!
  const pages = asked?.(rows, seat.row)
  if (pages === 'asked') return true
  if (pages !== 'waiting' && (!resident || resident(rows, seat.row))) return true
  return (seat.waited += dt) >= LIVE_MS
}

/** How far `mesh` draws from the seat it is drawn from (`Arrival`): coming while it waits on a
 *  seat, its rows or its batch's join; drawn once that join landed, the pages that cover it loaded
 *  with it; whole with every page resident — `resident`; at once on a session that cannot tell —,
 *  or once its batch is refused, said by name, which never draws it. */
export function seatArrival(
  state: BatchState,
  mesh: Mesh,
  resident: PlacementGrowth['sourceResident'],
): Arrival {
  const seat = state.seats.get(mesh)
  if (!seat) return 'coming'
  if (state.refusals.has(seat.batch)) return 'whole'
  if (seat.row < 0 || !seat.batch.rows || state.joining.has(seat.batch)) return 'coming'
  return !resident || resident(seat.batch.rows, seat.row) ? 'whole' : 'drawn'
}

/**
 * Each mesh moving is handed over to the newest seat it moved to that draws (`draws`), `seated`
 * told with the seat it leaves — one no image drew, to the newest that joined (`unseen.ts`) —: it
 * is drawn from it from now on, the seat it leaves and those it moved to before parked in the same
 * write — no frame draws it nowhere, nor twice. A seat whose batch the session refused never draws:
 * the mesh draws as it did, the refusal said by name, until the next opening opens on it
 * (`handAllOver`). A mesh the world keeps drawn as it leaves (`BatchState.keeps`) stays on the seat
 * it is drawn from: written in another, it would be hidden, out of the scene, before what replaces
 * it draws. True while a seat of any other still waits on its pages: a frame moves it on; what a
 * kept one waits on, its change set asks (`leaving.ts`).
 */
export function handOver(
  state: BatchState,
  seated: (mesh: Mesh, left?: Seat) => void,
  resident: PlacementGrowth['sourceResident'],
  dt: number,
  asked?: EngineSceneUpdates['sourceAsked'],
) {
  let waiting = false
  for (const [mesh, moves] of state.next) {
    if (state.keeps(mesh)) continue
    const unseen = state.unseen.has(mesh)
    let at = moves.length - 1
    while (
      at >= 0 &&
      !(unseen
        ? unseenDraws(state, mesh, moves[at], dt)
        : draws(state, moves[at], resident, dt, asked))
    )
      at--
    if (at >= 0) {
      state.unseen.delete(mesh)
      seated(mesh, moveTo(state, mesh, at))
    }
    for (const seat of moves) waiting ||= waitsOnPages(state, seat)
  }
  return waiting
}

/** Every mesh moving is drawn from the newest seat it moved to: the next session opens on it,
 *  which lets go of every batch no mesh wears. */
export function handAllOver(state: BatchState) {
  for (const [mesh, moves] of state.next) moveTo(state, mesh, moves.length - 1)
  state.emptied.clear()
  // The next session's first image draws them all.
  state.unseen.clear()
}

/**
 * The batches the session holds that their last wearer left (`unwear`) leave the table once their
 * join settled — one worn again meanwhile stays —, each handed to `released` with whether it was
 * the last of its resource the table held: a mesh handed over draws its new row, its old one parked
 * in the same write, and one that left the world or a merged cell undone parked its rows as it
 * left, so the session lets them go with nothing drawn from them.
 */
export function takeEmptied(state: BatchState, released: (batch: Batch, last: boolean) => void) {
  for (const batch of state.emptied) {
    if (state.joining.has(batch)) continue
    state.emptied.delete(batch)
    if (batch.wearers.size) continue
    dropBatch(state, batch)
    released(batch, !state.batches.has(batch.cut))
  }
}
