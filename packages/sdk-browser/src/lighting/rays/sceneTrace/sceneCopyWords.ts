import { SCENE_COPY_WORDS, type TracedCopyReader } from './sceneCopyWgsl.ts'

/**
 * The writer of the placements' copy words (`SCENE_COPY_WORDS` a placement, `sceneCopies.ts`) into `table` from the word `at`, room
 * for `count` (none: nothing written). The words a table holds are kept beside it: a root's are made again where its rank is new
 * (the cut's roots only ever grow by appending) or its copy moved since the reader's mark (`TracedCopyReader.moved`), and every root's
 * only where the roots' list or the reader's stamp (the fade groups' table) is another, or the marks were let go. The words that
 * differ from those held are sent, the span from the first to the last, and `changed` is told then — what an accumulation over the
 * traced image restarts at —, never for a word written as it was.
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
    floats = new Float32Array(one.buffer)
  let roots: readonly unknown[] | undefined,
    length = 0,
    stamp: readonly unknown[] = [],
    mark = 0,
    low = 0,
    high = -1
  /** Rank `rank`'s words made again, held where they moved. */
  const rewrite = <Root>(root: Root, read: TracedCopyReader<Root>, rank: number) => {
    one.fill(0)
    read(root, one, floats, 0)
    const base = rank * SCENE_COPY_WORDS
    let same = true
    for (let k = 0; k < SCENE_COPY_WORDS; k++) same &&= words[base + k] === one[k]
    if (same) return
    words.set(one, base)
    low = Math.min(low, rank)
    high = Math.max(high, rank)
  }
  const sameStamp = (next: readonly unknown[]) =>
    next.length === stamp.length && next.every((part, k) => part === stamp[k])
  return <Root>(list: readonly Root[], read?: TracedCopyReader<Root>) => {
    if (!count || !read) return
    const placed = Math.min(list.length, count),
      next = read.stamp
    const moved = list === roots && sameStamp(next) ? read.moved(mark) : undefined
    low = count
    high = -1
    if (!moved) {
      // Another list, another table of fade groups, or the marks let go: every root's words, from
      // the mark that stands now.
      mark = read.moved(Infinity)?.mark ?? mark
      for (let rank = 0; rank < placed; rank++) rewrite(list[rank]!, read, rank)
      // A list that holds fewer roots holds no word past them.
      if (length > placed) {
        words.fill(0, placed * SCENE_COPY_WORDS, length * SCENE_COPY_WORDS)
        low = Math.min(low, placed)
        high = length - 1
      }
    } else {
      mark = moved.mark
      for (const rank of moved.ranks) if (rank < placed) rewrite(list[rank]!, read, rank)
      for (let rank = length; rank < placed; rank++) rewrite(list[rank]!, read, rank)
    }
    roots = list
    length = placed
    stamp = [...next]
    if (high < low) return
    const from = low * SCENE_COPY_WORDS,
      to = (high + 1) * SCENE_COPY_WORDS
    device.queue.writeBuffer(table, (at + from) * 4, words, from, to - from)
    changed()
  }
}
