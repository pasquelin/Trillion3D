/**
 * THE BATCHES OF A WORLD: each resource worn with each material entry is one batch, drawn by the
 * session from the rows its meshes hold (`seats.ts`). A batch the session holds grows in place
 * (`growHeld`): its rows are replaced by a buffer twice as large at least, the session is handed
 * both (`placement/growth/growth.ts`), and the waiting meshes take the new rows. A batch the
 * session does not hold joins it (`join`); a mesh drawn from another batch's row moves to it once
 * its row draws (`handOver`); the next opening hands every moving mesh over, sizes every batch by
 * the same rule and drops the ones no mesh wears any more. `touched` hears every run of rows taken
 * or parked.
 */
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { growPlacementRows, seatRowSources, seatSourceColumn } from '../../placement/rows/rows.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { createJoinFlights } from './joinFlights.ts'
import {
  refusalOf,
  type EngineSceneUpdates,
  type PlacementGrowth,
} from '../../placement/engineSceneUpdates.ts'
import type { Cut } from './cuts.ts'
import type { MaterialEntry } from './materials/materials.ts'
import { drawnTwoSided } from '../../../../sdk-core/src/physics/soft/engine.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { WorldRanks } from './ranks.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import {
  dropBatch,
  handAllOver,
  handOver,
  movesOf,
  own,
  rowsOf,
  seatIn,
  seatCell,
  seatOn,
  seatArrival,
  takeEmptied,
  takeRows,
  unseat,
  waitsOnHandOver,
  type Batch,
  type BatchState,
  type BatchWear,
  type Seat,
} from './seats.ts'
import { dressing, settleUnseen } from './unseen.ts'

export type { Batch, Seat } from './seats.ts'

/** The part of a batch's way that keeps an instanced mesh's rows its own, by its id; none for a
 *  mesh. */
const ownWay = (mesh: Mesh) => (isInstancedNode(mesh) ? `/instanced${mesh.id}` : '')

/** A session that grows no buffer in place: a held batch seats on its free rows alone. */
const GROWS_NONE: PlacementGrowth = { growsInPlace: () => false, growPlacements() {} }

/** Seats the waiting meshes of the batches the session holds, growing full rows where the session
 *  takes it (`grow`); one it does not take is said by name, once. A batch whose join is in flight is
 *  not the session's yet: its rows, which the roots on their way read, grow once it lands
 *  (`joinBatches`). Returns the batches grown. */
function growHeldBatches(state: BatchState, seated: (mesh: Mesh) => void, grow?: PlacementGrowth) {
  const { short, joining } = state
  return [...short].filter((batch) => {
    if (!batch.rows || joining.has(batch)) return false
    const grown = fit(state, batch, seated, grow ?? GROWS_NONE)
    if (grown === false && grow) refuse(state, batch, 'its rows cannot grow in place')
    return !!grown
  })
}

/** Hands the session the batches it was not opened with, each sized and seated first: it draws
 *  their primitive from now on (`PlacementGrowth.addPlacements`), or refuses by name; one that
 *  settles with meshes waiting in it asks a seat pass (`landed`). Returns the batches handed. */
function joinBatches(state: BatchState, seated: (mesh: Mesh) => void, grow?: PlacementGrowth) {
  const { short } = state
  if (!grow?.addPlacements) return []
  const joined = [...short].filter((batch) => !batch.rows)
  for (const batch of joined) {
    fit(state, batch, seated)
    // A join its session's close ended refuses nothing (`refusalOf`): the next opening takes the
    // batch.
    const said = (reason: string | undefined) => {
      const why = refusalOf(grow, reason)
      if (why) refuse(state, batch, why)
    }
    const done = grow.addPlacements!(batch, state.ranks.primitive(batch.cut)).then(said, (error) =>
      said(String(error)),
    )
    state.flights.fly(done)
    state.joining.add(batch)
    void done.finally(() => {
      state.joining.delete(batch)
      if (state.short.has(batch)) state.landed()
    })
  }
  return joined
}

/** What a world's batches hold before any mesh is seated (`createWorldBatches`). */
const newBatchState = (
  ...[touched, wear, ranks, refused, landed, hidden, released, keeps]: Parameters<
    typeof createWorldBatches
  >
): BatchState => ({
  ...{ touched, wear, ranks, refused: refused ?? (() => {}), landed: landed ?? (() => {}) },
  hidden: hidden ?? (() => {}),
  rowChanges: 0,
  cells: new WeakSet(),
  released: released ?? (() => {}),
  keeps: keeps ?? (() => false),
  ...{
    refusals: new Set(),
    flights: createJoinFlights(),
    made: 0,
    batches: new Map(),
    seats: new Map(),
  },
  unseen: new Set(),
  ...{ next: new Map(), short: new Set(), joining: new Set(), emptied: new Set() },
})

/** The batches of a world and the seats of its meshes, each run of rows taken or parked told to
 *  `touched`, each batch the session refuses said by `refused`, each join that settles with meshes
 *  waiting for rows told to `landed`, each row a mesh moves to told to `hidden` as it is taken and
 *  to `released` as it is let go before its hand-over; a mesh `keeps` names is handed over to none. */
export function createWorldBatches(
  touched: (batch: Batch, from: number, to: number) => void,
  wear: BatchWear,
  ranks: WorldRanks,
  refused?: (what: string, reason: string) => void,
  landed?: () => void,
  hidden?: (mesh: Mesh, seat: Seat) => void,
  released?: (seat: Seat) => void,
  keeps?: (mesh: Mesh) => boolean,
) {
  const state = newBatchState(touched, wear, ranks, refused, landed, hidden, released, keeps)
  return joined(
    {
      seats: state.seats,
      /** The seats `mesh` moves to while it is drawn from another, oldest first, hidden until one
       *  draws (`seats.ts`, `handOver`). */
      movesOf: (mesh: Mesh): readonly Seat[] => movesOf(state, mesh),
      unseat: (mesh: Mesh) => unseat(state, mesh),
      seat: (mesh: Mesh, cut: Cut, entry: MaterialEntry) =>
        seatOn(state, mesh, batchOf(state, cut, entry, mesh)),
      growHeld: (seated: (mesh: Mesh) => void, grow?: PlacementGrowth) =>
        growHeldBatches(state, seated, grow),
      join: (seated: (mesh: Mesh) => void, grow?: PlacementGrowth) =>
        joinBatches(state, seated, grow),
      /** Hands each moving mesh over to the newest row it moved to that draws, `dt` after the last
       *  call (`seats.ts`, `handOver`), `seated` told with the seat it leaves; true while one waits
       *  on a frame. */
      handOver: (
        seated: (mesh: Mesh, left?: Seat) => void,
        resident: PlacementGrowth['sourceResident'],
        dt: number,
        asked?: EngineSceneUpdates['sourceAsked'],
      ) => handOver(state, seated, resident, dt, asked),
      /** How far `mesh` draws from its seat (`seats.ts`, `seatArrival`). */
      arrival: (mesh: Mesh, resident: PlacementGrowth['sourceResident']) =>
        seatArrival(state, mesh, resident),
      /** The batches the session holds that their last wearer left, their join settled, leave the
       *  table, each handed to `released` with whether it was its resource's last (`seats.ts`,
       *  `takeEmptied`). */
      takeEmptied: (released: (batch: Batch, last: boolean) => void) =>
        takeEmptied(state, released),
      /** Whether a batch the session holds lost its last wearer. */
      get emptied() {
        return state.emptied.size > 0
      },
      /** Whether a mesh moves to a row that does not draw yet, drawn meanwhile from the one it holds. */
      get moving() {
        return state.next.size > 0
      },
      /** The meshes moving to a row that waits on its pages (`seats.ts`, `waitsOnHandOver`). */
      handing: () => [...state.next.keys()].filter((mesh) => waitsOnHandOver(state, mesh)),
      /** Whether `mesh` moves to a row that waits on its pages. */
      waitsOnHandOver: (mesh: Mesh) => waitsOnHandOver(state, mesh),
      reopen: () => reopenBatches(state),
      /** The material entries the batches in the table are worn with. */
      entries: () => new Set(allBatches(state).map((batch) => batch.entry)),
    },
    batchJoins(state),
  )
}

/** The joins of the batches handed to the session, as what waits for them reads them, the count of
 *  the rows' changes, the seats of the merged cells and the meshes no image drew yet. */
function batchJoins(state: BatchState) {
  const { flights } = state
  return {
    ...unseenMeshes(state),
    /** Rows taken, freed or reallocated so far (`SceneLink.seatEpoch`). */
    get rowChanges() {
      return state.rowChanges
    },
    /** Seats the mesh of a merged cell (`BatchState.cells`). */
    seatCell: (mesh: Mesh, cut: Cut, entry: MaterialEntry) =>
      seatCell(state, mesh, batchOf(state, cut, entry, mesh)),
    /** Settles once the batches handed to the session have been taken or refused; none, nothing. */
    get flying() {
      return flights.flying
    },
    /** The batches taken or refused so far. */
    get ended() {
      return flights.ended
    },
  }
}

/** The meshes no image drew yet (`unseen.ts`). */
const unseenMeshes = (state: BatchState) => ({
  /** The meshes seated that no image drew yet. */
  unseen: state.unseen as ReadonlySet<Mesh>,
  /** Whether `mesh`, one of them, moves to a row worn in the last material it was given. */
  dressing: (mesh: Mesh) => dressing(state, mesh),
  settleUnseen: (
    hidden: (mesh: Mesh) => boolean,
    waits: (mesh: Mesh) => boolean,
    hold: (mesh: Mesh) => void,
  ) => settleUnseen(state, hidden, waits, hold),
})

/** The batches the next session opens with, each sized and seated by `fit`, every moving mesh on
 *  the seat it moved to last; one no mesh wears any more is dropped with its rows. */
function reopenBatches(state: BatchState) {
  state.refusals.clear()
  handAllOver(state)
  for (const batch of allBatches(state)) {
    if (!batch.wearers.size) dropBatch(state, batch)
    else fit(state, batch)
  }
  return allBatches(state).sort((a, b) => a.order - b.order)
}

/** The batch of `cut` worn with `entry` the way `mesh` wears it, made at its first wearer. */
function batchOf(state: BatchState, cut: Cut, entry: MaterialEntry, mesh: Mesh) {
  const twoSided = drawnTwoSided(mesh.physics?.soft?.type)
  const way = `${entry.id}/${mesh.skeleton?.bones.length ?? 0}/${mesh.waves?.waveModel.count ?? 0}/${+twoSided}${ownWay(mesh)}`
  const key = `${cut.key}/${way}`
  let ways = state.batches.get(cut)
  if (!ways) state.batches.set(cut, (ways = new Map()))
  let batch = ways.get(way)
  if (!batch) ways.set(way, (batch = new WorldBatch(state, { key, cut, way, entry, twoSided })))
  return batch
}

/** A batch made by `batchOf`. A class: its reads of its resource on its prototype — an object
 *  literal holding a getter is a dictionary, every read of its rows a lookup by name. */
class WorldBatch implements Batch {
  readonly key: string
  readonly cut: Cut
  readonly way: string
  readonly entry: MaterialEntry
  readonly twoSided: boolean
  surface: PageSurface
  readonly order: number
  rows: Batch['rows'] = null
  readonly owners: Batch['owners'] = []
  readonly free: number[] = []
  readonly wearers = new Set<Mesh>()
  // Casts as a shadow caster casts by default; each row's owner writes its own (`rows.casting`).
  casting = 0
  primitives = 0
  readonly #ranks: WorldRanks
  constructor(state: BatchState, made: Pick<Batch, 'key' | 'cut' | 'way' | 'entry' | 'twoSided'>) {
    this.key = made.key
    this.cut = made.cut
    this.way = made.way
    this.entry = made.entry
    this.twoSided = made.twoSided
    this.surface = state.wear(made.entry, made.cut, made.twoSided)
    this.order = state.made++
    this.#ranks = state.ranks
  }
  get geometry() {
    return this.cut.geometry
  }
  get attributes() {
    return this.cut.geometry.attributes
  }
  get dynamic() {
    return !!this.cut.dynamic
  }
  get declaration() {
    return this.surface
  }
  wear = (surface: PageSurface) => {
    this.surface = surface
  }
  get mesh() {
    return this.#ranks.cut(this.cut)
  }
}

/** Every batch of the table. */
const allBatches = (state: BatchState) =>
  [...state.batches.values()].flatMap((ways) => [...ways.values()])

/** The session does not take `batch`: said once, until the next opening. */
function refuse(state: BatchState, batch: Batch, reason: string) {
  if (state.refusals.has(batch)) return
  state.refusals.add(batch)
  state.refused(`the batch of ${batch.key}`, reason)
}

/** The rows `batch`'s waiting wearers need. */
function waitingIn(state: BatchState, batch: Batch) {
  let waiting = 0
  for (const mesh of batch.wearers) if (seatIn(state, mesh, batch).row < 0) waiting += rowsOf(mesh)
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
  if (before) state.rowChanges++
  const { capacity } = rows
  for (let row = capacity - 1; row >= held; row--) batch.free.push(row)
  // Its owners as long as its rows, each new one drawing none.
  seatRowSources(rows, batch.owners, held, capacity, null)
  seatSourceColumn(rows, batch.owners)
  rows.sourceModels = batch.wearers
  batch.rows = rows
  if (before && grow) grow.growPlacements(before, rows)
  return before
}

/** Sizes `batch` (`size`) and seats every waiting wearer: one drawn from no row is handed to
 *  `seated`, one drawn from another batch's row moves once this one draws (`handOver`), its row
 *  written hidden at its pose meanwhile (`BatchState.hidden`). */
function fit(
  state: BatchState,
  batch: Batch,
  seated?: (mesh: Mesh) => void,
  grow?: PlacementGrowth,
) {
  const before = size(state, batch, grow)
  if (before === false) return false
  for (const mesh of batch.wearers) {
    const seat = seatIn(state, mesh, batch)
    if (seat.row >= 0) continue
    seat.row = takeRows(batch, mesh)
    own(state, mesh, seat)
    if (state.seats.get(mesh) === seat) seated?.(mesh)
    else state.hidden(mesh, seat)
  }
  state.short.delete(batch)
  return before
}
