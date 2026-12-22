import { createChangedRuns } from '../../../geometry/residency/ranges.ts'

export function createPageUploads() {
  // A page table's words, one a record: joined by the engine's write rule.
  const changed = createChangedRuns(1)
  return {
    /** Word `index` changed since the last flush. */
    mark: changed.mark,
    /** Sends the changed words of `words` to `buffer`; nothing when nothing changed. */
    flush(queue: GPUQueue, buffer: GPUBuffer, words: Uint32Array<ArrayBuffer>) {
      if (!changed.count) return
      const { count, pairs } = changed.runs()
      for (let r = 0; r < count; r++) {
        const from = pairs[r * 2]
        queue.writeBuffer(buffer, from * 4, words, from, pairs[r * 2 + 1] - from + 1)
      }
      changed.clear()
    },
    /** The changes forgotten: a buffer made after them is sent every word whole. */
    discard: () => changed.clear(),
  }
}
