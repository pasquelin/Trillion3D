/** The items one step sorts, or merges. */
const PIECE = 4096

/**
 * `items` sorted in place in steps of `PIECE` items, so a cut packed between the frames keeps none
 * waiting (`../../../frame/scheduling.ts`, `runInSlices`): each piece on its own, then the pieces
 * merged two by two. `before` says whether an item goes strictly before another; without it, the
 * smaller does.
 */
export function* sortSteps<T extends Uint32Array | Float64Array>(
  items: T,
  before?: (a: number, b: number) => boolean,
): Generator<void, void> {
  const order = before && ((a: number, b: number) => (before(a, b) ? -1 : Number(before(b, a)))),
    first = before ?? ((a: number, b: number) => a < b)
  for (let at = 0; at < items.length; at += PIECE) {
    items.subarray(at, at + PIECE).sort(order)
    yield
  }
  let from: Uint32Array | Float64Array = items,
    into: Uint32Array | Float64Array = items.slice()
  for (let run = PIECE; run < items.length; run *= 2) {
    for (let at = 0; at < items.length; at += 2 * run) {
      const middle = Math.min(at + run, items.length),
        end = Math.min(at + 2 * run, items.length)
      for (let a = at, b = middle, k = at; k < end; k++) {
        into[k] = a < middle && (b >= end || !first(from[b], from[a])) ? from[a++] : from[b++]
        if (k % PIECE === PIECE - 1) yield
      }
    }
    ;[from, into] = [into, from]
  }
  if (from !== items) items.set(from)
}
