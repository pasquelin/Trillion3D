/**
 * PLACEMENTS OF ONE MODEL JOINED BY ZONES, the cells of a grid widened until they fit: what each zone
 * keeps bounds the matrix of every placement in it, so that any box of the model — the whole of it, or the
 * one part that came in — is bounded where the zone's placements stand (`finerBoxes.ts`).
 */
import { transformAffinePoint } from '../../../../../math/src/vector/vector.ts'

/** The cells a grid counts each way from the origin along an axis: a key of three is an exact integer. */
const CELLS = 1 << 16

/** The numbers of a placement a zone bounds: the three columns of its linear part, then where it puts the
 *  model's pivot. */
export const ZONE_LINES = 12
/** Where a zone's pivots start among them. */
export const ZONE_PIVOT = 9

/** What the zones hold: a row each, and past them the row of the placement entering. */
interface ZoneRows {
  readonly capacity: number
  count: number
  /** The side of a cell (0: none yet), and the zone of each. */
  side: number
  readonly cells: Map<number, number>
  readonly low: Float64Array
  readonly high: Float64Array
  /** The largest stretch and the largest reach of its placements. */
  readonly stretch: Float64Array
  readonly reach: Float64Array
}

/** The key of the cell the middle of row `k`'s pivots lies in; -1 past the grid. */
function cellOf({ low, high, side }: ZoneRows, k: number) {
  let key = 0
  for (let at = k * ZONE_LINES + ZONE_PIVOT, a = 0; a < 3; a++) {
    const cell = Math.floor((low[at + a] + high[at + a]) / 2 / side) + CELLS
    if (!(cell >= 0 && cell < 2 * CELLS)) return -1
    key = key * 2 * CELLS + cell
  }
  return key
}

/** Row `from` joined to zone `to`, a new one where it is the count: never past `from`. */
function join(rows: ZoneRows, to: number, from: number) {
  const { low, high, stretch, reach } = rows,
    fresh = to === rows.count
  if (fresh) rows.count++
  for (let i = 0; i < ZONE_LINES; i++) {
    const a = to * ZONE_LINES + i,
      b = from * ZONE_LINES + i
    low[a] = fresh ? low[b] : Math.min(low[a], low[b])
    high[a] = fresh ? high[b] : Math.max(high[a], high[b])
  }
  stretch[to] = fresh ? stretch[from] : Math.max(stretch[to], stretch[from])
  reach[to] = fresh ? reach[from] : Math.max(reach[to], reach[from])
}

/** The cells made twice as wide, each zone joined to the first of its cell. */
function widen(rows: ZoneRows) {
  const { cells, count } = rows
  rows.side *= 2
  cells.clear()
  rows.count = 0
  for (let k = 0; k < count; k++) {
    const cell = cellOf(rows, k),
      to = cells.get(cell) ?? rows.count
    cells.set(cell, to)
    join(rows, to, k)
  }
}

/** The zone the entering row takes: its cell's, else a new one, the cells widened until the grid holds it
 *  and the zones have a place. A placement that stands nowhere finite lies in no cell, however wide. */
function zoneOf(rows: ZoneRows) {
  const { cells, capacity, low } = rows,
    at = capacity * ZONE_LINES + ZONE_PIVOT,
    finite = Number.isFinite(low[at] + low[at + 1] + low[at + 2])
  while (finite && cellOf(rows, capacity) < 0) widen(rows)
  while (!cells.has(cellOf(rows, capacity)) && rows.count === capacity) widen(rows)
  const cell = cellOf(rows, capacity),
    k = cells.get(cell) ?? rows.count
  cells.set(cell, k)
  return k
}

/** The bytes an entry of a map or a set of numbers takes, about. */
export const ENTRY_BYTES = 40

/** `capacity` zones at most. */
export function createPlacementZones(capacity: number) {
  const rows: ZoneRows = {
    ...{ capacity, count: 0, side: 0, cells: new Map() },
    low: new Float64Array((capacity + 1) * ZONE_LINES),
    high: new Float64Array((capacity + 1) * ZONE_LINES),
    stretch: new Float64Array(capacity + 1),
    reach: new Float64Array(capacity + 1),
  }
  const { low, high, stretch, reach } = rows,
    entering = low.subarray(capacity * ZONE_LINES),
    pivoted = entering.subarray(ZONE_PIVOT)
  return {
    ...{ low, high, stretch, reach },
    count: () => rows.count,
    get hostBytes() {
      return (capacity + 1) * (2 * ZONE_LINES + 2) * 8 + rows.cells.size * ENTRY_BYTES
    },
    /** The placement of matrix `e` entered: its pivot `pivot`, its stretch, how far its vertices reach out of
     *  their boxes, and the model's `size`, a cell's side at first. */
    enter(
      e: ArrayLike<number>,
      pivot: ArrayLike<number>,
      stretched: number,
      reaching: number,
      size: number,
    ) {
      for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) entering[c * 3 + a] = e[c * 4 + a]
      transformAffinePoint(pivoted, e, pivot[0], pivot[1], pivot[2], 0)
      high.set(entering, capacity * ZONE_LINES)
      stretch[capacity] = stretched
      reach[capacity] = reaching
      rows.side ||= Math.max(1, size)
      join(rows, zoneOf(rows), capacity)
    },
    settled() {
      rows.count = rows.side = 0
      rows.cells.clear()
    },
  }
}

export type PlacementZones = ReturnType<typeof createPlacementZones>
