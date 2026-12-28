import { SCENE_COPY_WORDS, type TracedCopyReader } from './sceneCopyWgsl.ts'
import { extendSpan, type Span } from '../../../../../math/src/sequence/span.ts'
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'

/** Whether the stamp `next` a reader names is `held`, part by part: what its words were made from
 *  stands. Read at every traced image: no closure made. */
export function sameStamp(next: readonly unknown[], held: readonly unknown[]) {
  if (next.length !== held.length) return false
  for (let k = 0; k < next.length; k++) if (!Object.is(next[k], held[k])) return false
  return true
}

/**
 * The writer of the placements' copy words (`SCENE_COPY_WORDS` a placement, `sceneCopies.ts`) into `table` from the word `at`, room
 * for `count` (none: nothing written). The words a table holds are kept beside it: a root's are made again where its rank is new
 * (the cut's roots grow by appending until a cut made beside packs them without those let go, which lets the marks go:
 * `../../../placement/ranks/compactSession.ts`) or its copy moved since the reader's mark (`TracedCopyReader.moved`), and every root's
 * only where the roots' list or the reader's stamp (the fade groups' table) is another, or the marks were let go. The words that
 * differ from those held are sent, the span from the first to the last, and `changed` is told then — what an accumulation over the
 * traced image restarts at —, never for a word written as it was. The reader writes its stamp over in place: the one it named is held as
 * a copy, taken again only once it moved, and `span` holds the ranks whose words a write moved.
 */
export function copiesWriter(
  device: GPUDevice,
  table: GPUBuffer,
  at: number,
  count: number,
  changed: () => void,
) {
  const words = new Uint32Array(count * SCENE_COPY_WORDS),
    one = new Uint32Array(SCENE_COPY_WORDS),
    floats = new Float32Array(one.buffer),
    span: Span = { from: 0, to: -1 }
  let roots: readonly unknown[] | undefined,
    length = 0,
    stamp: readonly unknown[] = [],
    mark = 0
  /** Rank `rank`'s words made again, held where they moved. */
  const rewrite = <Root>(root: Root, read: TracedCopyReader<Root>, rank: number) => {
    one.fill(0)
    read(root, one, floats, 0)
    const base = rank * SCENE_COPY_WORDS
    if (sameRange(words, one, SCENE_COPY_WORDS, base)) return
    words.set(one, base)
    extendSpan(span, rank)
  }
  return <Root>(list: readonly Root[], read?: TracedCopyReader<Root>) => {
    if (!count || !read) return
    const placed = Math.min(list.length, count),
      next = read.stamp,
      stands = sameStamp(next, stamp)
    const moved = list === roots && stands ? read.moved(mark) : undefined
    span.from = count
    span.to = -1
    if (!moved) {
      // Another list, another table of fade groups, or the marks let go: every root's words, from
      // the mark that stands now.
      mark = read.moved(Infinity)?.reach ?? mark
      for (let rank = 0; rank < placed; rank++) rewrite(list[rank]!, read, rank)
      // A list that holds fewer roots holds no word past them.
      if (length > placed) {
        words.fill(0, placed * SCENE_COPY_WORDS, length * SCENE_COPY_WORDS)
        extendSpan(span, placed, length - 1)
      }
    } else {
      const { ranks } = moved
      mark = moved.reach
      for (let k = moved.from; k < ranks.length; k++)
        if (ranks[k]! < placed) rewrite(list[ranks[k]!]!, read, ranks[k]!)
      for (let rank = length; rank < placed; rank++) rewrite(list[rank]!, read, rank)
    }
    roots = list
    length = placed
    if (!stands) stamp = [...next]
    if (span.to < span.from) return
    const from = span.from * SCENE_COPY_WORDS,
      to = (span.to + 1) * SCENE_COPY_WORDS
    device.queue.writeBuffer(table, (at + from) * 4, words, from, to - from)
    changed()
  }
}
