import { clamp } from '../../../math/src/scalar/reals.ts'
import { rowAt, type RowRing } from './rowRing.ts'

// The windows that read a `RowRing` back: the readers' code (`why/window.ts`, `time/window.ts`,
// the CPU step windows), apart from the ring the frame path files into, so none of it is the
// core's.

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

/** Where row `index` starts while it is still in `ring` (the last `capacity` filed), else -1. */
export const rowStillAt = (ring: RowRing<Float64Array | Int32Array>, index: number) =>
  index >= 0 && index >= ring.filed - ring.capacity && index < ring.filed ? rowAt(ring, index) : -1

/** The record's numbers of the rows a window took, `span.from` to its last; `null` for none. */
export function spanFrames(span: RowSpan) {
  const to = span.first + span.count - 1
  return span.from <= to ? { from: span.from, to } : null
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
