/**
 * THE ROWS OF EACH HLOD CELL'S INSTANCED ACTOR: the objects that stand as themselves in an actor
 * (`WorldRoots.rows`, `hlod/chain/builds/instanced.rs`) — every object of an instanced layer, those
 * marked so of any other, every object that moves — are no pages of the world DAG but their source
 * meshes placed again: each a row of its mesh at its world matrix, on the very rows the cells place
 * (`../partition/placements.ts`, `placeActor`), drawn by the mesh's own pages, nothing copied. An
 * object that moves hangs where its cell row does: under the core node its row names, at its pose
 * there, drawn from that node's host mesh where its row says so — composed with that node as its
 * cell row is (`../partition/follow.ts`), what moves the node moves its stand-in, drawn where it
 * stands now wherever its cell is not shown, and handed over to its cell row by the actors' one
 * rule (`ACTOR_ROW`).
 *
 * An actor's rows stream with it: one bundle of the binary its cell holds with its actor's root
 * pages (`WorldRoots.rows`), read as its actor is loaded (`hold`, `hlodCells.ts`) and let go with
 * it — what is held is what is loaded, never the world's rows. Read, they are placed while the cut
 * follows the world (`turn`, `place`): each lies in its HLOD cell as that cell's actor's
 * (`RowCell.actor`), drawn while the cell draws its actor and counted in its readiness
 * (`../dag/worlds/worldLinks.ts`, `ACTOR_ROW`); the cell's parent holds a loading slot no longer
 * than the reads last (`hlodCells.ts`), rows placed or not. The rows of the actors read are counted
 * per mesh (`loaded`), what the rows are sized by beside what the cells' view asks
 * (`../partition/sizing.ts`): a mesh short of rows keeps an actor's waiting, the rows grown for it
 * (`shortage`), and they are placed at a next frame. Short still past that growth — refused, or
 * none to ask —, they wait for room the session refused (`roomless`): the cut is told that actor
 * does not come (`CELL_TOLD.failed`, `hlodCells.ts`) till they are placed, so no switch waits on it
 * for good.
 *
 * Cost: per actor held, read or let go, O(its rows); per frame, O(actors read and not placed).
 */
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { actorRows } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { countBy } from '../../../../math/src/sequence/counts.ts'
import { DRAW_DISTANCE_STRIDE } from '../dag/drawDistance.ts'
import type { CellRows } from '../partition/cellDecode.ts'
import type { WorldRootsHold } from './worldRoots.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/** What places an actor's rows and parks them (`createCellPlacements`). */
type ActorPlacer = {
  placeActor(cell: number, level: number, decoded: CellRows): boolean
  leaveActor(cell: number): void
}

/** @internal An actor's rows of a table of `version` as a decoded cell's (`actorRows`): each its
 *  mesh at its matrix under the core node it names — the scene root for none —, drawn from that
 *  node's host mesh where it says so, playing its track. */
export function cellRowsOf(bytes: Uint8Array, nodes: number, version?: number): CellRows {
  const { mesh, track, parent, source, matrix } = actorRows(bytes, nodes, version)
  const ranks = new Int32Array(2 * nodes)
  for (let node = 0; node < nodes; node++) {
    ranks[2 * node] = parent[node]
    ranks[2 * node + 1] = mesh[node]
  }
  return {
    nodes,
    ranks,
    locals: matrix,
    tracks: track,
    sources: source,
    drawDistances: new Float32Array(DRAW_DISTANCE_STRIDE * nodes),
  }
}

/** What the actors' rows keep: the reads, the rows read, and where each stands. */
interface Actors {
  world: Partial<Pick<WorldRootsHold, 'table' | 'bytesOf'>> | undefined
  table: Pick<WorldRoots, 'rows' | 'chain' | 'version'> | undefined
  placer: ActorPlacer
  /** Per cell whose actor is held, what lets its read go; its rows once read; the cells read and
   *  not placed, those a mesh short of rows keeps waiting — with the frame's try they were found
   *  short at —, those waiting for room the session refused, and those placed. */
  holding: Map<number, AbortController>
  landed: Map<number, CellRows>
  unplaced: Set<number>
  short: Map<number, number>
  roomless: Set<number>
  seated: Set<number>
  /** The rows of the actors read, per mesh rank; how many actors found a mesh short of rows; the
   *  frame's try (`place`) under way, and whether the cut follows the world. */
  loaded: Map<number, number>
  shortage: number
  tries: number
  on: boolean
  /** Whether rows that could not be read were said. */
  refused: boolean
}

/** `decoded`'s rows counted `by` more in `loaded`. */
const countRows = (a: Actors, decoded: CellRows, by: number) => {
  const { nodes, ranks } = decoded
  for (let node = 0; node < nodes; node++) countBy(a.loaded, ranks[2 * node + 1], by)
}

/** Cell `cell`'s rows found a mesh short of rows: counted at the first try, the rows grown for
 *  them before the next frame's (`shortage`, `../partition/sizing.ts`); short still at a later
 *  frame's try, past that growth, they wait for room the session refused (`roomless`), `moved`
 *  told of it once. */
const shortOf = (a: Actors, cell: number, moved?: (cell: number) => void) => {
  const since = a.short.get(cell)
  if (since === undefined) {
    a.short.set(cell, a.tries)
    a.shortage++
  } else if (since < a.tries && !a.roomless.has(cell)) {
    a.roomless.add(cell)
    moved?.(cell)
  }
}

/** Places cell `cell`'s rows read, once, while the cut follows the world; a mesh short of rows
 *  keeps them waiting (`shortOf`). `moved` told of a cell placed. */
const placeRows = (a: Actors, cell: number, moved?: (cell: number) => void) => {
  const decoded = a.landed.get(cell)
  if (!a.on || !decoded || a.seated.has(cell)) return
  if (!a.placer.placeActor(cell, a.table!.chain.actorLevel[cell], decoded))
    return shortOf(a, cell, moved)
  a.seated.add(cell)
  a.unplaced.delete(cell)
  a.short.delete(cell)
  a.roomless.delete(cell)
  moved?.(cell)
}

/** Parks cell `cell`'s rows, if placed; `moved` told of it. */
const parkRows = (a: Actors, cell: number, moved?: (cell: number) => void) => {
  if (!a.seated.delete(cell)) return
  a.placer.leaveActor(cell)
  if (a.landed.has(cell)) a.unplaced.add(cell)
  moved?.(cell)
}

/** Cell `cell`'s actor is loaded: its rows are read at `priority`, with its hold's read. */
const holdRows = (a: Actors, cell: number, priority?: number) => {
  const rows = a.table?.rows,
    { world } = a
  if (!rows?.count[cell] || a.holding.has(cell) || !world?.bytesOf) return
  const stop = new AbortController()
  a.holding.set(cell, stop)
  world
    .bytesOf(rows.bundle[cell], stop.signal, priority)
    .then((bytes) => {
      if (stop.signal.aborted) return
      const decoded = cellRowsOf(bytes, rows.count[cell], a.table?.version)
      a.landed.set(cell, decoded)
      a.unplaced.add(cell)
      countRows(a, decoded, 1)
    })
    // A read refused is its hold's: the hold fails with it (`../partition/cellHolds.ts`). Said once a
    // session, as rows that do not decode are: rows that never land keep the cell above from showing.
    .catch((error: unknown) => {
      if (stop.signal.aborted || a.refused) return
      a.refused = true
      console.warn(`[trillion3d] the far rows of world cell ${cell} could not be read: ${error}`)
    })
}

/** Cell `cell`'s actor let go: its read let go, its rows parked and forgotten. */
const releaseRows = (a: Actors, cell: number) => {
  a.holding.get(cell)?.abort(ABANDONED)
  a.holding.delete(cell)
  parkRows(a, cell)
  a.unplaced.delete(cell)
  a.short.delete(cell)
  a.roomless.delete(cell)
  const decoded = a.landed.get(cell)
  if (decoded) countRows(a, decoded, -1)
  a.landed.delete(cell)
}

/** The rows of `world`'s actors, read through it and placed and parked by `placer`. */
export function createActorRows(
  world: Partial<Pick<WorldRootsHold, 'table' | 'bytesOf'>> | undefined,
  placer: ActorPlacer,
) {
  const a: Actors = {
    world,
    table: world?.table,
    placer,
    holding: new Map<number, AbortController>(),
    landed: new Map<number, CellRows>(),
    unplaced: new Set<number>(),
    short: new Map<number, number>(),
    roomless: new Set<number>(),
    seated: new Set<number>(),
    loaded: new Map<number, number>(),
    shortage: 0,
    tries: 0,
    on: false,
    refused: false,
  }
  return {
    /** The rows of the actors read, per mesh rank. */
    loaded: a.loaded as ReadonlyMap<number, number>,
    /** Advanced whenever an actor's rows find a mesh short of rows, once till they are placed. */
    get shortage() {
      return a.shortage
    },
    hold: (cell: number, priority?: number) => holdRows(a, cell, priority),
    release: (cell: number) => releaseRows(a, cell),
    /** The cut follows the world (`WorldCells`), or no longer: without it no row would be
     *  switched, so none is placed. Each cell whose rows were placed or parked told to `moved`. */
    turn(follows: boolean, moved: (cell: number) => void) {
      if (follows === a.on) return
      a.on = follows
      if (a.on) for (const cell of a.unplaced) placeRows(a, cell, moved)
      else for (const cell of a.seated) parkRows(a, cell, moved)
    },
    /** The frame's try: the rows read and not placed yet placed where their meshes have rows, each
     *  cell placed, or found waiting for room the session refused, told to `moved`. */
    place(moved: (cell: number) => void) {
      for (const cell of a.unplaced) placeRows(a, cell, moved)
      a.tries++
    },
    /** Whether cell `cell`'s actor's rows are placed. */
    seated: (cell: number) => a.seated.has(cell),
    /** Whether cell `cell`'s actor's rows wait for room the session refused: short of rows still
     *  past the growth asked for them (`shortOf`). */
    roomless: (cell: number) => a.roomless.has(cell),
  }
}

export type ActorRows = ReturnType<typeof createActorRows>
