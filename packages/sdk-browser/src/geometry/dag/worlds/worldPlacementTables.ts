/**
 * WHAT THE WORLD'S PLACEMENTS COUNT IN (`worldPlacements.ts`): per placement, where it lies and what
 * it counted; per HLOD cell and instance, its actor's roots and rows not resident, those of its
 * roots given up for good, and its placements not resident.
 */
import type { PageResidency } from '../../../gpu/core/selection.ts'
import type { PackedDag } from '../types.ts'
import { createChangedRuns } from '../../residency/ranges.ts'
import { LINK_WORDS, type PackedWorld } from './worldLinks.ts'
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
  instances: number
  ranks: number
  instanceOf: Int32Array
  isRoot: Uint8Array
  rootState: Uint8Array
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

/** The tables of `world`'s placements in `packed`, its files counted in `files`, a count that moved
 *  reaching the switch through `marks`: nothing counted yet but each actor's roots and rows, all
 *  missing. */
export function createTables(
  packed: PackedDag,
  world: PackedWorld,
  files: WorldFiles,
  marks: Marks,
): Tables {
  const { links, cells, roots, rootsOf, rowsOf: actorRows, hlod } = world
  const slots = links.length / LINK_WORDS,
    instances = roots.length,
    ranks = hlod.length
  /** The instance each placement of the world DAG is, -1 for any other. */
  const instanceOf = new Int32Array(Math.max(slots, packed.worldCount)).fill(-1)
  roots.forEach((w, k) => (instanceOf[w] = k))
  /** Whether each world rank is a root that wears a page, and, in each instance, whether it was
   *  missing, resident or given up for good (`ROOT_STATE`). */
  const isRoot = new Uint8Array(ranks)
  for (const list of rootsOf) for (const rank of list) isRoot[rank] = 1
  const rootState = new Uint8Array(ranks * instances)
  /** Per cell and instance: its actor's roots and rows not resident — its rows, one more while the
   *  partition has not told them placed (`CELL_TOLD.rows`, `worldFollow.ts`) —, its actor's roots
   *  given up for good, and its placements not resident. */
  const missing = new Int32Array(cells * instances),
    refused = new Int32Array(cells * instances),
    unready = new Int32Array(cells * instances)
  for (let k = 0; k < instances; k++)
    rootsOf.forEach((list, h) => (missing[k * cells + h] = list.length + Math.sign(actorRows[h])))
  return {
    ...{ packed, world, files, marks, slots, instances, ranks },
    ...{ instanceOf, isRoot, rootState, missing, refused, unready },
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
