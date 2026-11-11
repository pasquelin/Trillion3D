import { resized } from '../../../../../math/src/sequence/resized.ts'
import { createSparseInts } from '../sparseInts.ts'

/**
 * A TRUNCATED READOUT NAMES NO EXIT. A cut that lists more than its readout holds — the readout's
 * cap follows what the cut asks of it between two frames (`../../dag/lists/requestSize.ts`) — is
 * read by its head: the frame's list draws the whole cut, so a page past the head has not left it,
 * and must not leave the sets the residency keeps and evicts from. Such a list is published as its
 * head — the first `headCount` ranks of the list read —, then every page the list held before that
 * the head does not name, in the held order: entries only.
 *
 * The head's pages marked in a sparse map (`../sparseInts.ts`) emptied after each list,
 * so its size follows the head, never the largest page id; nothing is held on a whole list.
 */
export function createHeadUnion() {
  const marks = createSparseInts()
  let out = new Int32Array(0)
  return (
    head: ArrayLike<number>,
    headCount: number,
    held: ArrayLike<number>,
    heldCount: number,
  ) => {
    const count = headCount + heldCount
    if (out.length < count) out = resized(out, count)
    let n = 0
    for (let i = 0; i < headCount; i++) {
      marks.set(head[i], 1)
      out[n++] = head[i]
    }
    for (let i = 0; i < heldCount; i++) if (!marks.has(held[i])) out[n++] = held[i]
    marks.clear()
    return out.subarray(0, n)
  }
}
