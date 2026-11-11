import { resized } from '../../../../math/src/sequence/resized.ts'
import type { Placement } from './state.ts'

/**
 * THE PLACEMENTS AS THE CULL READS THEM (`cullPlacements`, `requests.ts`): by a placement's id, its box in the world,
 * its greater half side, its order, its flags and the eyes' distance it was last added at, each a typed array kept
 * across images. The cull judges a placement from its row, no record nor map read; a row is written whenever what it
 * holds changes — a placement made, moved, given or robbed of its mesh cards, refused them, removed
 * (`placements.ts`).
 */

/** The flags of a placement's record in the GPU-driven update's table (`gpuDriven.ts`), and of its row. */
export const GROUP_FLAGS = {
  /** The record is a placement's: a removed one is all zeros. */
  placed: 1,
  /** The placement can have mesh cards (`Placement.validMeshCards`). */
  validMeshCards: 2,
  /** Its mesh lights the scene by its emission: it keeps smaller cards. */
  emissive: 4,
  /** Its material is opaque or masked. */
  opaqueOrMasked: 8,
} as const

/** A row's flag of its own: the placement's mesh cards are in the scene (`Placement.visible`). */
export const VISIBLE = 16

/** The flags of `placement`'s record (`GROUP_FLAGS`). */
export const groupFlags = (placement: Placement) =>
  GROUP_FLAGS.placed |
  (placement.validMeshCards ? GROUP_FLAGS.validMeshCards : 0) |
  (placement.emissive ? GROUP_FLAGS.emissive : 0) |
  (placement.opaqueOrMasked ? GROUP_FLAGS.opaqueOrMasked : 0)

/** The rows of the placements, by id. */
export interface PlacementTable {
  /** Six numbers a placement: its box, centimetres, `minX..maxZ`. */
  boxes: Float64Array
  /** Its greater half side (`Placement.extentMax`), its order (`Placement.order`), its flags (`GROUP_FLAGS`,
   *  `VISIBLE`; 0 for no placement), and the eyes' distance to its box when the cull last listed it to be added. */
  extents: Float64Array
  orders: Float64Array
  flags: Uint8Array
  distances: Float64Array
}

/** Rows a table is made with. */
const FIRST_ROWS = 64

export const createPlacementTable = (): PlacementTable => ({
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

/** Whether the placement `a` was made before `b`, by their rows. */
const before = (orders: Float64Array, a: number, b: number) => orders[a] < orders[b]

/** Moves the id at `at` of the heap `list` (its first `count`, the latest made at the top) down to its place. */
function siftDown(list: Int32Array, at: number, count: number, orders: Float64Array) {
  const id = list[at]
  for (let child = 2 * at + 1; child < count; child = 2 * at + 1) {
    if (child + 1 < count && before(orders, list[child], list[child + 1])) child++
    if (!before(orders, id, list[child])) break
    list[at] = list[child]
    at = child
  }
  list[at] = id
}

/** Sorts the first `count` ids of `list` in the order their placements were made (`orders`, each its own): in place,
 *  `count · log₂ count` steps at most, nothing allocated. */
export function sortByOrder(list: Int32Array, count: number, orders: Float64Array) {
  for (let at = (count >> 1) - 1; at >= 0; at--) siftDown(list, at, count, orders)
  for (let end = count - 1; end > 0; end--) {
    const top = list[0]
    list[0] = list[end]
    list[end] = top
    siftDown(list, 0, end, orders)
  }
}
