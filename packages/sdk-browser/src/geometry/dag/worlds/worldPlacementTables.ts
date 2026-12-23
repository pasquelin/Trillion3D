/**
 * WHAT THE WORLD'S PLACEMENTS COUNT IN (`worldPlacements.ts`): per placement, where it lies and what
 * it counted; per HLOD cell and instance, its actor's roots and rows not resident, those of its
 * roots given up for good, and its placements not resident.
 */
import type { PageResidency } from '../../../gpu/core/selection.ts'
import type { DagRoot, PackedDag } from '../types.ts'
import { createChangedRuns } from '../../residency/ranges.ts'
import { actorRoots, comesLate, LINK_WORDS, type PackedWorld } from './worldLinks.ts'
import type { WorldFiles } from './worldFiles.ts'

/** How a count that moved reaches the switch (`worldFollow.ts`): cell slot `at` switched again, or
 *  it and its parent's, whose load counts its actor. */
export type Marks = { mark(at: number): void; markWithParent(at: number): void }

/** What an actor's root was as last counted (`Tables.rootState`): not resident, resident, or given
 *  up for good — standing as resident for its cell's load, its bytes never coming. */
export const ROOT_STATE = { missing: 0, resident: 1, refused: 2 } as const

/** What the world's placements count in: the tables `createWorldPlacements` hands to the functions
 *  of `worldPlacements.ts`, with the rows' flags the cut last received and the residencies it
 *  received. */
export type Tables = {
  packed: PackedDag
  world: PackedWorld
  files: WorldFiles
  marks: Marks
  slots: number
  /** Per placement, the cell slot whose actor it is, -1 for any other. */
  actorSlot: Int32Array
  /** Per HLOD cell, its actor's roots: where each of its ranks counts among them, -1 for a rank
   *  that is none; and per placement that is an actor, whether each of its roots was missing, resident
   *  or given up for good as last counted (`ROOT_STATE`). None of either while its records are not in
   *  (`comesLate`). */
  rootAt: (Int32Array | undefined)[]
  rootState: (Uint8Array | undefined)[]
  missing: Int32Array
  refused: Int32Array
  unready: Int32Array
  covered: Uint8Array
  recountedAt: Uint32Array
  fileOf: Int32Array
  mainOf: Uint8Array
  actorOf: Uint8Array
  waiting: Map<object, Map<number, readonly [number, number, boolean]>>
  movedLinks: ReturnType<typeof createChangedRuns>
  rows: PageResidency | undefined
  residencies: number
}

/** What `world`'s actors in `packed` count (`Tables`): every root missing. */
function actorTables(packed: PackedDag, world: PackedWorld) {
  const { actorAt, roots, cells } = world
  const actorSlot = new Int32Array(packed.worldCount).fill(-1),
    rootAt: Tables['rootAt'] = [],
    rootState: Tables['rootState'] = []
  actorAt.forEach((w, at) => {
    if (w < 0) return
    const cell = at % cells
    actorSlot[w] = at
    // One whose records come with its cell is counted as it takes its slots (`actorSeated`).
    if (comesLate(world, packed.worldSources[w] as DagRoot)) return
    rootAt[cell] ??= rootRanks(packed, w)
    rootState[w] = new Uint8Array(roots[cell])
  })
  return { actorSlot, rootAt, rootState }
}

/** Where each rank of actor `w` counts among its roots, -1 for a rank that is none. */
export function rootRanks(packed: PackedDag, w: number) {
  const own = new Int32Array(packed.cutLinks[w].pageCount).fill(-1)
  actorRoots(packed.worldSources[w] as DagRoot).forEach((rank, k) => (own[rank] = k))
  return own
}

/** The tables of `world`'s placements in `packed`, its files counted in `files`, a count that moved
 *  reaching the switch through `marks`: nothing counted yet but each actor's roots and rows, all
 *  missing. */
export function createTables(
  packed: PackedDag,
  world: PackedWorld,
  files: WorldFiles,
  marks: Marks,
): Tables {
  const { links, cells, roots, rows: actorRows, instances } = world
  const slots = links.length / LINK_WORDS
  /** Per cell and instance: its actor's roots and rows not resident — its rows, one more while the
   *  partition has not told them placed (`CELL_TOLD.rows`, `worldFollow.ts`) —, its actor's roots
   *  given up for good, and its placements not resident. */
  const missing = new Int32Array(cells * instances),
    refused = new Int32Array(cells * instances),
    unready = new Int32Array(cells * instances)
  for (let at = 0; at < missing.length; at++)
    missing[at] = roots[at % cells] + Math.sign(actorRows[at % cells])
  return {
    ...{ packed, world, files, marks, slots, missing, refused, unready },
    ...actorTables(packed, world),
    /** Per linked placement: whether its roots were resident as last counted, the residency it was
     *  last counted at, its file's slot (-1 for none), whether it says its main cell is wished, and
     *  whether it is a row of its cell's actor. */
    covered: new Uint8Array(slots),
    recountedAt: new Uint32Array(slots),
    fileOf: new Int32Array(slots).fill(-1),
    mainOf: new Uint8Array(slots),
    actorOf: new Uint8Array(slots),
    /** Per row list, the cell slot and file key each of its rows without a root counts in, -1 for
     *  none, and whether it is a row of its cell's actor (`waitRow`). */
    waiting: new Map(),
    movedLinks: createChangedRuns(),
    /** The rows' flags the cut last received. */
    rows: undefined,
    residencies: 0,
  }
}
