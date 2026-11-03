/**
 * A ring of rows of `width` numbers each, `capacity` rows deep, written round, which windows read
 * back (`openRowWindow`, `rowWindow.ts`, the readers' code, never the core's): each window reads
 * the rows filed since it opened or last took them, its own span, which another window moves
 * nothing of. The rows are made at the first open or the first row filed, never before; a row filed
 * is a few stores into them, nothing made.
 */
export type RowRing<A extends Float64Array | Int32Array> = {
  rows: A | null
  readonly width: number
  readonly capacity: number
  /** The rows filed since the ring was made: the next row's index (`rowAt`). */
  filed: number
  /** Each open window's start, the index of the first row it has not taken: as many as windows
   *  open. */
  starts: { at: number }[]
  readonly make: (length: number) => A
}

/** A ring of `capacity` rows of `width` numbers, none made yet and no window open (`RowRing`):
 *  `make` makes its rows at the first need. */
export const createRowRing = <A extends Float64Array | Int32Array>(
  make: (length: number) => A,
  width: number,
  capacity: number,
): RowRing<A> => ({ rows: null, width, capacity, filed: 0, starts: [], make })

/** Where row `index` starts in the ring's `rows`: its slot, the ring written round. */
export const rowAt = (ring: { readonly width: number; readonly capacity: number }, index: number) =>
  (index % ring.capacity) * ring.width

/** Makes the rows of a ring of numbers (`createRowRing`'s `make`), each number unmeasured (`NaN`):
 *  a row of rows made again reads as none filed. */
export const float64Rows = (length: number) => new Float64Array(length).fill(Number.NaN)

/** Files the next row: returns where it starts in `rows`, for the caller to write its `width`
 *  numbers. */
export function fileRow<A extends Float64Array | Int32Array>(ring: RowRing<A>) {
  ring.rows ??= ring.make(ring.width * ring.capacity)
  return rowAt(ring, ring.filed++)
}
