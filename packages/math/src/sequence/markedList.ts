import { resized } from './resized.ts'

/**
 * Indices listed each once in the order they came, a byte marking each up to the largest listed:
 * the changed list (`../../../sdk-browser/src/geometry/residency/ranges.ts`), the row claims
 * (`../../../sdk-browser/src/geometry/rows/claims.ts`), the distance fields' records to write
 * (`../../../sdk-browser/src/lighting/distanceField/objectTable.ts`), the request ranks an image
 * keeps (`../../../sdk-browser/src/geometry/streaming/hostRanks.ts`), the slots a texture feedback
 * names (`../../../sdk-browser/src/materials/virtual/slotCoverage.ts`). Data fields kept up to date,
 * never an accessor: one would make the object a dictionary, each call a lookup by name.
 */
export function createMarkedList() {
  let marks = new Uint8Array(0)
  const marked = {
    /** The indices listed, the first `count` of it. */
    list: new Int32Array(8),
    count: 0,
    /** Bytes of the marks and the list. */
    byteLength: 8 * Int32Array.BYTES_PER_ELEMENT,
    /** Lists `index` unless it is listed already; true when it was not. */
    add(index: number) {
      if (index >= marks.length) {
        marks = resized(marks, index + 1)
        marked.byteLength = marks.byteLength + marked.list.byteLength
      }
      if (marks[index]) return false
      marks[index] = 1
      if (marked.count === marked.list.length) {
        marked.list = resized(marked.list, marked.count + 1)
        marked.byteLength = marks.byteLength + marked.list.byteLength
      }
      marked.list[marked.count++] = index
      return true
    },
    /** Drops the first `served` indices and keeps the rest in their order. */
    consume(served: number) {
      const { list, count } = marked
      for (let i = 0; i < served; i++) marks[list[i]] = 0
      if (served < count) list.copyWithin(0, served, count)
      marked.count = count - served
    },
    /** Nothing is listed. */
    clear() {
      const { list, count } = marked
      for (let i = 0; i < count; i++) marks[list[i]] = 0
      marked.count = 0
    },
  }
  return marked
}
