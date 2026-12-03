// A copy's data seated in its placement row (`PlacementRows.instanceData`): its random number, its
// fade group and the centre of its whole copy in the row's mesh frame, written where any changed,
// the row then noted moved (`instanceMoved`). What a write of a model's copies gives each of its
// rows (`copyData.ts`), and what the rows of a destroyed model give back for their next owner.
import {
  INSTANCE_DATA_STRIDE,
  rowColumn,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'

/** No copy's centre: the origin. */
const ORIGIN = [0, 0, 0] as const

/** Row `row` of `rows` carries `random`, `group` and `centre` from now on, noted moved
 *  (`instanceMoved`). */
function seat(
  column: Float32Array,
  rows: PlacementRows,
  row: number,
  random: number,
  group: number,
  centre: ArrayLike<number>,
) {
  const at = INSTANCE_DATA_STRIDE * row
  column[at] = random
  column[at + 1] = group
  for (let a = 0; a < 3; a++) column[at + 2 + a] = centre[a]!
  ;(rows.instanceMoved ??= new Set()).add(row)
}

/** Whether row `at` of `column` holds `random`, `group` and `centre` already. */
function holds(
  column: Float32Array,
  at: number,
  random: number,
  group: number,
  centre: ArrayLike<number>,
) {
  if (column[at] !== Math.fround(random) || column[at + 1] !== group) return false
  for (let a = 0; a < 3; a++) if (column[at + 2 + a] !== Math.fround(centre[a]!)) return false
  return true
}

/** Row `row` of `rows` is a copy whose random number is `random`, whose fade group is `group` and
 *  whose bounds centre in the row's mesh frame is `centre` from now on (`PlacementRows.instanceData`),
 *  the row noted moved where any changed; the column is made by the first row that names a number
 *  or a group, the rows of every other placement reading 0. */
export function seatInstanceData(
  rows: PlacementRows,
  row: number,
  random: number,
  group: number,
  centre: ArrayLike<number> = ORIGIN,
) {
  const column = random || group ? rowColumn(rows, 'instanceData') : rows.instanceData
  const at = INSTANCE_DATA_STRIDE * row
  if (!column || holds(column, at, random, group, centre)) return
  seat(column, rows, row, random, group, centre)
}

/** Rows `from` up to `to`, excluded, carry no copy's data: a row that carried some is noted moved,
 *  its record made again for its next owner. */
export function clearInstanceData(rows: PlacementRows, from: number, to: number) {
  const column = rows.instanceData
  if (!column) return
  for (let row = from; row < to; row++)
    if (!holds(column, INSTANCE_DATA_STRIDE * row, 0, 0, ORIGIN))
      seat(column, rows, row, 0, 0, ORIGIN)
}
