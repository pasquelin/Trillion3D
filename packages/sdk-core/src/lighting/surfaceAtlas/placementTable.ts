import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { createWatch, type Watch } from './eyeTravel.ts'
import type { IndexList, Placement } from './state.ts'

/**
 * THE PLACEMENTS AS THE CULL READS THEM (`cullPlacements`, `placementCull.ts`): by a placement's id, its box in the
 * world, its greater half side, its order, its flags and the eyes' distance it was last added at, each a typed array
 * kept across images. The cull judges a placement from its row, no record nor map read; a row is written whenever what
 * it holds changes — a placement made, moved, given or robbed of its mesh imprints, refused them, removed
 * (`placements.ts`). Beside the rows, what else the cull keeps between images (`PlacementCulling`).
 */

/** The flags of a placement's record in the GPU-driven update's table (`gpuDriven.ts`), and of its row. */
export const GROUP_FLAGS = {
  /** The record is a placement's: a removed one is all zeros. */
  placed: 1,
  /** The placement can have mesh imprints (`Placement.validMeshImprints`). */
  validMeshImprints: 2,
  /** Its mesh lights the scene by its emission: it keeps smaller imprints. */
  emissive: 4,
  /** Its material is opaque or masked. */
  opaqueOrMasked: 8,
} as const

/** A row's flag of its own: the placement's mesh imprints are in the scene (`Placement.visible`). */
export const VISIBLE = 16

/** The flags of `placement`'s record (`GROUP_FLAGS`). */
export const groupFlags = (placement: Placement) =>
  GROUP_FLAGS.placed |
  (placement.validMeshImprints ? GROUP_FLAGS.validMeshImprints : 0) |
  (placement.emissive ? GROUP_FLAGS.emissive : 0) |
  (placement.opaqueOrMasked ? GROUP_FLAGS.opaqueOrMasked : 0)

/** The rows of the placements, by id. */
export interface PlacementTable {
  /** Six numbers a placement: its box, centimetres, `minX..maxZ`. */
  boxes: Float64Array
  /** Its greater half side (`Placement.extentMax`), its order (`Placement.order`), its flags (`GROUP_FLAGS`,
   *  `VISIBLE`; 0 for no placement), and the eyes' distance to its box at its last judgement (`deservesImprints`),
   *  `Infinity` where it wants imprints at none and is not measured. */
  extents: Float64Array
  orders: Float64Array
  flags: Uint8Array
  distances: Float64Array
}

/** Rows a table is made with. */
const FIRST_ROWS = 64

const createPlacementTable = (): PlacementTable => ({
  boxes: new Float64Array(6 * FIRST_ROWS),
  extents: new Float64Array(FIRST_ROWS),
  orders: new Float64Array(FIRST_ROWS),
  flags: new Uint8Array(FIRST_ROWS),
  distances: new Float64Array(FIRST_ROWS),
})

/** Writes the row of `placement`, the table grown to hold it. */
export function writeRow(table: PlacementTable, placement: Placement) {
  const { id } = placement
  if (id >= table.flags.length) {
    table.flags = resized(table.flags, id + 1)
    table.boxes = resized(table.boxes, 6 * table.flags.length)
    table.extents = resized(table.extents, table.flags.length)
    table.orders = resized(table.orders, table.flags.length)
    table.distances = resized(table.distances, table.flags.length)
  }
  table.boxes.set(placement.bounds, 6 * id)
  table.extents[id] = placement.extentMax
  table.orders[id] = placement.order
  table.flags[id] = groupFlags(placement) | (placement.visible ? VISIBLE : 0)
}

/** Forgets the row of the placement `id`, written when it was made (`writeRow`): it is no placement any more. */
export function clearRow(table: PlacementTable, id: number) {
  table.flags[id] = 0
}

/** What the cull of the placements keeps between images (`cullPlacements`). */
export interface PlacementCulling {
  /** The verdicts that hold until the eyes travel past them, and the odometer's epoch they were given under. */
  readonly watch: Watch
  /** The placements judged again at the next image, by id: made, moved, given mesh imprints or robbed of them, and
   *  those still waiting to be given them or to lose them. */
  readonly due: IndexList
  /** What the cull reads of each placement. */
  readonly table: PlacementTable
  /** The image's placements that want mesh imprints and have none, and those that have them and want none, by id; the
   *  order they are sorted in, that of their rows' `orders`, and what their sort works through (`sortStable`). */
  readonly adds: IndexList
  readonly removes: IndexList
  readonly byOrder: (a: number, b: number) => number
  sorting: Int32Array
  /** The ids of those of `adds` given mesh imprints, the nearest first (`addNearest`). */
  nearest: Int32Array
}

/** A cull that holds no verdict: its first image judges every placement. */
export function createCulling(): PlacementCulling {
  const table = createPlacementTable()
  return {
    watch: createWatch(),
    due: createMarkedList(),
    table,
    adds: createMarkedList(),
    removes: createMarkedList(),
    byOrder: (a, b) => table.orders[a] - table.orders[b],
    sorting: new Int32Array(64),
    nearest: new Int32Array(64),
  }
}
