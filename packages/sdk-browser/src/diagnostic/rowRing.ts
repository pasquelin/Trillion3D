import { clamp } from '../../../math/src/scalar/reals.ts'

/**
 * A ring of rows of `width` numbers each, `capacity` rows deep, written round, which windows read
 * back (`openRowWindow`): each window reads the rows filed since it opened or last took them, its
 * own span, which another window moves nothing of. The rows are made at the first open or the
 * first row filed, never before; a row filed is a few stores into them, nothing made.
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

/** The rows a window took (`RowWindow.take`): `from`, the index of the first, all it covers;
 *  `first`, the first still in the ring (the last `capacity` filed), and the `count` from it on. */
export type RowSpan = { from: number; first: number; count: number }

/** A window over a `RowRing`: `take` the rows since it opened or last took them, the last `keep`
 *  left for its next take, and with `settled` the rows from the first it refuses on, in the ring's
 *  order; `close` it. */
export type RowWindow = {
  take(keep?: number, settled?: (index: number) => boolean): RowSpan | null
  close(): void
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

/** Where row `index` starts while it is still in `ring` (the last `capacity` filed), else -1. */
export const rowStillAt = (ring: RowRing<Float64Array | Int32Array>, index: number) =>
  index >= 0 && index >= ring.filed - ring.capacity && index < ring.filed ? rowAt(ring, index) : -1

/** The record's numbers of the rows a window took, `span.from` to its last; `null` for none. */
export function spanFrames(span: RowSpan) {
  const to = span.first + span.count - 1
  return span.from <= to ? { from: span.from, to } : null
}

/** Files the next row: returns where it starts in `rows`, for the caller to write its `width`
 *  numbers. */
export function fileRow<A extends Float64Array | Int32Array>(ring: RowRing<A>) {
  ring.rows ??= ring.make(ring.width * ring.capacity)
  return rowAt(ring, ring.filed++)
}

/** A window dropped unclosed closes once collected: no ring is filed for it for ever. */
const unclosed = new FinalizationRegistry<() => void>((close) => close())

/** Opens a window over the rows filed from now on (`RowWindow`), and makes the rows if none were.
 *  One its holder drops unclosed is closed once collected, but only then: close it. `onClose` is
 *  called once it closes, either way, for what its holder keeps beside it; made where neither the
 *  window nor its holder is in reach, or the window is never collected. A `passive` window holds
 *  the ring open for no one (`starts`): it makes no rows and reads what others have filed. */
export function openRowWindow<A extends Float64Array | Int32Array>(
  ring: RowRing<A>,
  onClose?: () => void,
  passive = false,
): RowWindow {
  const start = { at: ring.filed }
  if (!passive) {
    ring.rows ??= ring.make(ring.width * ring.capacity)
    ring.starts.push(start)
  }
  let closed = false
  // What the registry calls for a window collected: it holds neither the window nor its holder.
  const close = () => {
    if (closed) return
    closed = true
    if (!passive) ring.starts.splice(ring.starts.indexOf(start), 1)
    onClose?.()
  }
  const window: RowWindow = {
    take(keep = 0, settled) {
      if (closed) return null
      // Rows given back (`rows` null) hold nothing a passive window could take.
      const from = ring.rows ? start.at : ring.filed
      let to = Math.max(from, ring.filed - keep)
      const first = clamp(ring.filed - ring.capacity, from, to)
      for (let k = first; settled && k < to; k++) if (!settled(k)) to = k
      start.at = to
      return { from, first, count: to - first }
    },
    close() {
      unclosed.unregister(start)
      close()
    },
  }
  unclosed.register(window, close, start)
  return window
}
