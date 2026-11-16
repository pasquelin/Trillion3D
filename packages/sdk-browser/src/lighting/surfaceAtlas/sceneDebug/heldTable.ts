/**
 * A TABLE OF A DEBUG VIEW KEPT BY VALUE: its lines with the numbers they were written from, written
 * again only where one of them moved (`tableMoved`) — a table shown at every image writes no text
 * while what it says stands, its numbers compared in place, nothing made.
 */
export interface HeldTable {
  /** The numbers the lines were written from. */
  readonly key: number[]
  /** Where a caller whose table reads several sources writes them, then asks `tableMoved` of it. */
  readonly next: number[]
  lines: readonly string[]
}

/** No line. */
const NO_LINES: readonly string[] = Object.freeze([])

export const heldTable = (): HeldTable => ({ key: [], next: [], lines: NO_LINES })

/** Whether the first `count` of `numbers` are other than those `table`'s lines were written from
 *  (`Object.is`: a NaN read back is the same NaN); they become its key. */
export function tableMoved(
  table: HeldTable,
  numbers: ArrayLike<number> = table.next,
  count = numbers.length,
) {
  const { key } = table
  let moved = key.length !== count
  for (let k = 0; !moved && k < count; k++) moved = !Object.is(key[k], numbers[k])
  if (!moved) return false
  key.length = count
  for (let k = 0; k < count; k++) key[k] = numbers[k]!
  return true
}
