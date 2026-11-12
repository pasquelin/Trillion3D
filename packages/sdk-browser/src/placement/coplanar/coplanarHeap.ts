import { grownLength } from '../../../../math/src/sequence/resized.ts'

/** A typed list of numbers. */
type Words = Float64Array | Uint8Array | Int32Array | Uint32Array

/** `list` with room for `count`, grown by the one growth rule, the new words `fill`: itself when it holds them. */
export function grownWords<T extends Words>(list: T, count: number, fill = 0): T {
  if (count <= list.length) return list
  const next = new (list.constructor as new (n: number) => T)(grownLength(list.length, count))
  next.fill(fill as never)
  next.set(list as never)
  return next
}

/** Marks a placement holds (`RankWords.mark`): looked at again this flush, queued this flush, met by the neighbour walk
 *  `stamp`, waiting to be looked at again (1, 0 once looked at), the flush it was last marked before (it moved since the
 *  flush before when it is the coming one), and whether a placement was found above it since it was last looked at. */
export const MARK_WORDS = 6

/** What the coplanar detector holds by placement rank: its serial (0, not placed), its order, its layer, whether it is drawn
 *  over the faces it lies on (1, `CoplanarSource.drawnOver`), its first placed face, and its marks (`MARK_WORDS`). */
export type RankWords = {
  serial: Float64Array
  order: Float64Array
  layer: Uint8Array
  over: Uint8Array
  head: Int32Array
  mark: Uint32Array
  stamp: number
}

/** Whether placement `a` comes under `b`: a lower order, else an earlier serial. */
export const under = (ranks: RankWords, a: number, b: number) =>
  ranks.order[a] < ranks.order[b] ||
  (ranks.order[a] === ranks.order[b] && ranks.serial[a] < ranks.serial[b])

/**
 * THE QUEUE OF A FLUSH (`coplanarLayers.ts`): the placements whose layer is to be found, each once a flush (`flush` is its
 * mark), kept aside while the dirty placements take their new orders, then a binary heap by order (`under`) once every order
 * is final (`open`): a placement comes out after every placement under it, its layer found from layers already final.
 */
export function createCoplanarQueue() {
  let heap = new Int32Array(8),
    count = 0,
    aside = new Int32Array(8),
    asideCount = 0,
    open = false
  const insert = (ranks: RankWords, r: number) => {
    heap = grownWords(heap, count + 1)
    let i = count++
    while (i > 0) {
      const up = (i - 1) >> 1
      if (!under(ranks, r, heap[up])) break
      heap[i] = heap[up]
      i = up
    }
    heap[i] = r
  }
  const queue = {
    /** The flush's mark. */
    flush: 1,
    /** `r` queued, once a flush. */
    push(ranks: RankWords, r: number) {
      if (ranks.mark[MARK_WORDS * r + 1] === queue.flush) return
      ranks.mark[MARK_WORDS * r + 1] = queue.flush
      if (open) return insert(ranks, r)
      aside = grownWords(aside, asideCount + 1)
      aside[asideCount++] = r
    },
    /** Every order final: the placements kept aside go to the heap. */
    open(ranks: RankWords) {
      open = true
      for (let i = 0; i < asideCount; i++) insert(ranks, aside[i])
      asideCount = 0
    },
    /** The lowest placement queued, -1 for none. */
    pop(ranks: RankWords) {
      if (!count) return -1
      const top = heap[0],
        last = heap[--count]
      let i = 0
      for (let child = 1; child < count; child = 2 * i + 1) {
        if (child + 1 < count && under(ranks, heap[child + 1], heap[child])) child++
        if (!under(ranks, heap[child], last)) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = last
      return top
    },
    /** The flush is over: the next marks are new. */
    close() {
      open = false
      queue.flush++
    },
  }
  return queue
}

export type CoplanarQueue = ReturnType<typeof createCoplanarQueue>
