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

/** Marks a placement holds (`RankWords.mark`): the stamp of the look that found it above the
 *  placement looked at, where that one stood (`settle`, `nextLook`), queued this flush, met by the
 *  neighbour walk of that stamp (`nextWalk`), waiting to be looked at again (1, 0 once looked at),
 *  the flush it was last marked before (it moved since the flush before when it is the coming
 *  one), and whether a placement was found above it since it was last looked at. */
export const MARK_WORDS = 6

/** What the coplanar detector holds by placement rank: its serial as last looked at (0, not
 *  yet), the serial a placement or a seat gave it since, which it takes when next looked at (0,
 *  none), the second key that orders the placements of one serial (`after`, `nextAfter`, beside
 *  them), its order, its layer, whether it is drawn over the faces it lies on (1,
 *  `CoplanarSource.drawnOver`), its first placed face, its marks (`MARK_WORDS`), and the last
 *  stamps of a look and of a walk (`nextLook`, `nextWalk`). */
export type RankWords = {
  serial: Float64Array
  nextSerial: Float64Array
  after: Float64Array
  nextAfter: Float64Array
  order: Float64Array
  layer: Uint8Array
  over: Uint8Array
  head: Int32Array
  mark: Uint32Array
  look: number
  walk: number
  /** The detector's work its visits leave out, counted over its life: the queue's moves, the marks
   *  a stamp's round clears, the faces placed and let go, the layers scanned, the placements told
   *  changed (`CoplanarFlush.steps`). */
  steps: number
}

/** The stamp after `last` of the marks' word `word`, counted within the range of the words, never
 *  0: once the count runs round, that word of every mark is cleared, so that none holds a stamp of
 *  the round before. Each word has a count of its own: a walk's count running round within a look
 *  clears none of the stamps that look wrote. */
function stampAfter(ranks: RankWords, word: number, last: number) {
  const next = (last + 1) >>> 0
  if (next) return next
  for (let at = word; at < ranks.mark.length; at += MARK_WORDS) ranks.mark[at] = 0
  ranks.steps += ranks.mark.length / MARK_WORDS
  return 1
}

/** The next stamp of a look (`settle`): the marks' first word. */
export const nextLook = (ranks: RankWords) => (ranks.look = stampAfter(ranks, 0, ranks.look))

/** The next stamp of a walk (`neighbours`): the marks' third word. */
export const nextWalk = (ranks: RankWords) => (ranks.walk = stampAfter(ranks, 2, ranks.walk))

/** Whether placement `a` comes under `b`: a lower order, else an earlier serial, else a lower
 *  second key (a model's meshes, then rows, `../coplanar/placedSerial.ts`), else — the primitives of
 *  one mesh — a lower rank. */
export function under(ranks: RankWords, a: number, b: number) {
  const { order, serial, after } = ranks
  if (order[a] !== order[b]) return order[a] < order[b]
  if (serial[a] !== serial[b]) return serial[a] < serial[b]
  return after[a] !== after[b] ? after[a] < after[b] : a < b
}

/** `r` set in `heap` from its slot `i` up, past each placement over it (`under`), each step
 *  counted (`RankWords.steps`). */
function siftUp(ranks: RankWords, heap: Int32Array, i: number, r: number) {
  while (i > 0) {
    ranks.steps++
    const up = (i - 1) >> 1
    if (!under(ranks, r, heap[up])) break
    heap[i] = heap[up]
    i = up
  }
  heap[i] = r
}

/** `last` set in the first `count` slots of `heap` from its top down, past each placement under it
 *  (`under`), each step counted (`RankWords.steps`). */
function siftDown(ranks: RankWords, heap: Int32Array, count: number, last: number) {
  let i = 0
  for (let child = 1; child < count; child = 2 * i + 1) {
    ranks.steps++
    if (child + 1 < count && under(ranks, heap[child + 1], heap[child])) child++
    if (!under(ranks, heap[child], last)) break
    heap[i] = heap[child]
    i = child
  }
  heap[i] = last
}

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
    ranks.steps++
    siftUp(ranks, heap, count++, r)
  }
  const queue = {
    /** The flush's mark. */
    flush: 1,
    /** `r` queued, once a flush. */
    push(ranks: RankWords, r: number) {
      ranks.steps++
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
      ranks.steps++
      if (!count) return -1
      const top = heap[0],
        last = heap[--count]
      siftDown(ranks, heap, count, last)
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
