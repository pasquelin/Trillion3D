import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  clearRootParents,
  growPlacementRows,
  type PlacementRows,
} from '../../placement/rows/rows.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import type { PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import type { Cut } from './cuts.ts'
import type { MaterialEntry } from './materials/materials.ts'
import { drawnTwoSided } from '../../../../sdk-core/src/physics/soft/soft.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { WorldRanks } from './ranks.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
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
  readonly owners: (Mesh | null)[]
  readonly free: number[]
  /** Meshes that wear this resource now: those holding a row, and those waiting for one. */
  readonly wearers: Set<Mesh>
}
/** Where a mesh is drawn: its batch and, once it holds them, its rows — the one of a mesh, or the
 *  first of an instanced mesh's, one per placement from it on (`rowsOf`). */
export type Seat = { batch: Batch; row: number }

/** How many rows `mesh` holds: one per placement of an instanced mesh, its capacity — one at
 *  least, parked while it draws none —, one for any other. */
const rowsOf = (mesh: Mesh) => (isInstancedNode(mesh) ? Math.max(1, mesh.instanceMatrix.count) : 1)

/** The part of a batch's way that keeps an instanced mesh's rows its own, by its id; none for a
 *  mesh. */
const ownWay = (mesh: Mesh) => (isInstancedNode(mesh) ? `/instanced${mesh.id}` : '')

/** Takes `mesh`'s rows in `batch`, if free: a mesh's one, or every row of the instanced mesh whose
 *  own batch it is, from the first — none of its rows is ever free. Returns the first, -1 when
 *  they are not. */
function takeRows(batch: Batch, mesh: Mesh) {
  if (!batch.rows) return -1
  if (!isInstancedNode(mesh)) return batch.free.pop() ?? -1
  if (batch.rows.capacity < rowsOf(mesh)) return -1
  batch.free.length = 0
  return 0
}
/**
 * The batches of a world and the rows their meshes hold. A mesh is SEATED when its batch is in
 * the open session and a row was free; one that is not waits, and the row it held in the batch it
 * left stays drawn until it holds the new one: a mesh that moves is never missing from a frame.
 * A batch the session holds grows in place (`growHeld`): its rows are replaced by a buffer twice
 * as large at least, the session is handed both (`placement/growth/growth.ts`), and the waiting meshes
 * take the new rows. A batch the session does not hold joins it (`join`); the next opening sizes every
 * batch by the same rule and drops the ones no mesh wears any more. `touched`
 * hears every run of rows taken or parked.
 */
/** A session that grows no buffer in place: a held batch seats on its free rows alone. */
const GROWS_NONE: PlacementGrowth = { growsInPlace: () => false, growPlacements() {} }

/** Seats the waiting meshes of the batches the session holds, growing full rows where the session
 *  takes it (`grow`); one it does not take is said by name, once. Returns the batches grown. */
function growHeldBatches(state: BatchState, seated: (mesh: Mesh) => void, grow?: PlacementGrowth) {
  const { short } = state
  return [...short].filter((batch) => {
    if (!batch.rows) return false
    const grown = fit(state, batch, seated, grow ?? GROWS_NONE)
    if (grown === false && grow) refuse(state, batch, 'its rows cannot grow in place')
    return !!grown
  })
}

/** Hands the session the batches it was not opened with, each sized and seated first: it draws
 *  their primitive from now on (`PlacementGrowth.addPlacements`), or refuses by name. Returns the
 *  batches handed. */
function joinBatches(state: BatchState, seated: (mesh: Mesh) => void, grow?: PlacementGrowth) {
  const { short } = state
  if (!grow?.addPlacements) return []
  const joined = [...short].filter((batch) => !batch.rows)
  for (const batch of joined) {
    fit(state, batch, seated)
    const done = grow.addPlacements!(batch, state.ranks.primitive(batch.cut)).then(
      (reason) => reason && refuse(state, batch, reason),
      (error: unknown) => refuse(state, batch, String(error)),
    )
    state.flights.add(done)
    void done.finally(() => state.flights.delete(done))
  }
  return joined
}

export function createWorldBatches(
  touched: (batch: Batch, from: number, to: number) => void,
  wear: BatchWear,
  ranks: WorldRanks,
  refused: (what: string, reason: string) => void = () => {},
) {
  const state: BatchState = {
    touched,
    wear,
    ranks,
    refused,
    refusals: new Set(),
    flights: new Set(),
    made: 0,
    batches: new Map(),
    seats: new Map(),
    leaving: new Map(),
    short: new Set(),
  }
  const { seats } = state
  return {
    seats,
    unseat: (mesh: Mesh) => unseat(state, mesh),
    seat: (mesh: Mesh, cut: Cut, entry: MaterialEntry) => seat(state, mesh, cut, entry),
    growHeld: (seated: (mesh: Mesh) => void, grow?: PlacementGrowth) =>
      growHeldBatches(state, seated, grow),
    join: (seated: (mesh: Mesh) => void, grow?: PlacementGrowth) =>
      joinBatches(state, seated, grow),
    /** Settles once the batches handed to the session have been taken or refused; none, nothing. */
    get flying() {
      return state.flights.size ? Promise.allSettled([...state.flights]) : undefined
    },
    /** The batches the next session opens with, each sized and seated by `fit`; one no mesh
     *  wears any more is dropped with its rows. */
    reopen() {
      state.refusals.clear()
      for (const batch of allBatches(state)) {
        if (!batch.wearers.size) dropBatch(state, batch)
        else fit(state, batch)
      }
      return allBatches(state).sort((a, b) => a.order - b.order)
    },
  }
}

/** What a world's batches hold (`createWorldBatches`). */
/** The surface a resource is worn as by a material entry (`MaterialsTable.surfaceOf`). */
export type BatchWear = (entry: MaterialEntry, cut: Cut, twoSided: boolean) => PageSurface

type BatchState = {
  touched: (batch: Batch, from: number, to: number) => void
  wear: BatchWear
  ranks: WorldRanks
  /** Told, by name, when the session does not take a batch. */
  refused: (what: string, reason: string) => void
  /** The batches the session refused and said, until the next opening. */
  refusals: Set<Batch>
  /** The batches handed to the session, not yet taken or refused. */
  flights: Set<Promise<unknown>>
  /** Batches made so far: the next one's `order`. */
  made: number
  /** Each resource's batches, by the way its meshes wear it: a resource cut anew under the key of
   *  one a session still holds has batches of its own. */
  batches: Map<Cut, Map<string, Batch>>
  seats: Map<Mesh, Seat>
  /** The rows meshes still hold in the batch they left, drawn until they hold their new one. */
  leaving: Map<Mesh, Seat>
  /** Batches a mesh waits in. */
  short: Set<Batch>
}

function batchOf(state: BatchState, cut: Cut, entry: MaterialEntry, mesh: Mesh) {
  const twoSided = drawnTwoSided(mesh.physics?.soft?.type)
  const way = `${entry.id}/${mesh.skeleton?.bones.length ?? 0}/${mesh.waves?.waveModel.count ?? 0}/${+twoSided}${ownWay(mesh)}`
  const key = `${cut.key}/${way}`
  let ways = state.batches.get(cut)
  if (!ways) state.batches.set(cut, (ways = new Map()))
  let batch = ways.get(way)
  if (!batch)
    ways.set(
      way,
      (batch = {
        ...{ key, cut, way, entry, twoSided, surface: state.wear(entry, cut, twoSided) },
        ...{ order: state.made++, rows: null, owners: [], free: [], wearers: new Set<Mesh>() },
        get geometry() {
          return cut.geometry
        },
        get attributes() {
          return cut.geometry.attributes
        },
        get dynamic() {
          return !!cut.dynamic
        },
        get declaration() {
          return this.surface
        },
        wear(surface: PageSurface) {
          this.surface = surface
        },
        // Casts as a shadow caster casts by default; each row's owner writes its own (`rows.casting`).
        casting: 0,
        get mesh() {
          return state.ranks.cut(cut)
        },
        primitives: 0,
      }),
    )
  return batch
}

/** Parks the rows of `mesh`'s seat: they keep their place in the session, their flag down. */
function park(state: BatchState, mesh: Mesh, { batch, row: first }: Seat) {
  if (first < 0 || !batch.rows) return
  const end = first + rowsOf(mesh)
  batch.owners.fill(null, first, end)
  batch.rows.live.fill(0, first, end)
  // A row taken again names no group above its root: the mesh that takes it says its own.
  clearRootParents(batch.rows, first, end)
  // An instanced mesh's rows are taken again whole, from the first (`takeRows`).
  if (!isInstancedNode(mesh)) batch.free.push(first)
  state.touched(batch, first, end - 1)
}

/** `mesh` holds the rows of `seat`. */
function own(mesh: Mesh, seat: Seat) {
  seat.batch.owners.fill(mesh, seat.row, seat.row + rowsOf(mesh))
}

/** `mesh`'s row `seat` drawn on while the mesh waits on a row of another batch: it names no group
 *  above its root, the mesh having left its merged cell (`assemblies/`), and draws it whole. */
function keepLeaving(state: BatchState, mesh: Mesh, seat: Seat) {
  state.leaving.set(mesh, seat)
  if (!seat.batch.rows) return
  const end = seat.row + rowsOf(mesh)
  clearRootParents(seat.batch.rows, seat.row, end)
  state.touched(seat.batch, seat.row, end - 1)
}

function parkLeaving(state: BatchState, mesh: Mesh) {
  const seat = state.leaving.get(mesh)
  if (seat && state.leaving.delete(mesh)) park(state, mesh, seat)
}

/** Takes `mesh` off its batch; returns the seat it left. A batch no session holds goes with its
 *  last wearer: its resource may be let go, and a content cut anew under the same key makes its own. */
function leave(state: BatchState, mesh: Mesh) {
  const seat = state.seats.get(mesh)
  if (!seat || !state.seats.delete(mesh)) return seat
  const { batch } = seat
  batch.wearers.delete(mesh)
  if (!batch.rows && !batch.wearers.size) dropBatch(state, batch)
  return seat
}

/** `batch` leaves the table, and what waits on rows. */
function dropBatch(state: BatchState, batch: Batch) {
  const ways = state.batches.get(batch.cut)
  ways?.delete(batch.way)
  if (!ways?.size) state.batches.delete(batch.cut)
  state.short.delete(batch)
}

/** Every batch of the table. */
const allBatches = (state: BatchState) =>
  [...state.batches.values()].flatMap((ways) => [...ways.values()])

/** A mesh no longer drawn: every row it holds is parked. */
function unseat(state: BatchState, mesh: Mesh) {
  parkLeaving(state, mesh)
  const seat = leave(state, mesh)
  if (!seat) return
  park(state, mesh, seat)
}

/** The session does not take `batch`: said once, until the next opening. */
function refuse(state: BatchState, batch: Batch, reason: string) {
  if (state.refusals.has(batch)) return
  state.refusals.add(batch)
  state.refused(`the batch of ${batch.key}`, reason)
}

/** The rows `batch`'s waiting wearers need. */
function waitingIn({ seats }: BatchState, batch: Batch) {
  let waiting = 0
  for (const mesh of batch.wearers) if (seats.get(mesh)!.row < 0) waiting += rowsOf(mesh)
  return waiting
}

/** Sizes `batch`'s rows for the rows taken and its waiting wearers — kept when they suffice,
 *  doubled at least when they do not, the rows held copied first and the new ones parked —, and
 *  hands a session holding them the growth (`grow`). Returns the rows it replaced, null when it
 *  kept them, false when that session does not take it. */
function size(state: BatchState, batch: Batch, grow?: PlacementGrowth) {
  const before = batch.rows
  const held = before?.capacity ?? 0,
    needed = held - batch.free.length + waitingIn(state, batch)
  if (needed <= held) return null
  if (before && grow && !grow.growsInPlace([before], grownLength(held, needed))) return false
  const rows = growPlacementRows(before, needed)
  const { capacity } = rows
  for (let row = capacity - 1; row >= held; row--) batch.free.push(row)
  batch.owners.length = capacity
  batch.owners.fill(null, held)
  rows.sources = batch.owners
  rows.sourceModels = batch.wearers
  batch.rows = rows
  if (before && grow) grow.growPlacements(before, rows)
  return before
}

/** Sizes `batch` (`size`) and seats every waiting wearer, handing it to `seated`. */
function fit(
  state: BatchState,
  batch: Batch,
  seated?: (mesh: Mesh) => void,
  grow?: PlacementGrowth,
) {
  const before = size(state, batch, grow)
  if (before === false) return false
  for (const mesh of batch.wearers) {
    const seat = state.seats.get(mesh)!
    if (seat.row >= 0) continue
    seat.row = takeRows(batch, mesh)
    own(mesh, seat)
    parkLeaving(state, mesh)
    seated?.(mesh)
  }
  state.short.delete(batch)
  return before
}

/**
 * Seats `mesh` on `cut` × `entry`. True for a new row whose matrix needs writing; false when
 * waiting or already seated. Rereading dynamic geometry does not move its pose (#573).
 */
function seat(state: BatchState, mesh: Mesh, cut: Cut, entry: MaterialEntry) {
  const { seats, leaving } = state
  const batch = batchOf(state, cut, entry, mesh)
  const held = seats.get(mesh)
  if (held?.batch === batch) return false
  if (leaving.get(mesh)?.batch === batch) parkLeaving(state, mesh)
  if (held && leave(state, mesh) && held.row >= 0) keepLeaving(state, mesh, held)
  batch.wearers.add(mesh)
  const row = takeRows(batch, mesh)
  const seated = { batch, row }
  seats.set(mesh, seated)
  if (row < 0) {
    state.short.add(batch)
    return false
  }
  own(mesh, seated)
  parkLeaving(state, mesh)
  state.touched(batch, row, row + rowsOf(mesh) - 1)
  return true
}
