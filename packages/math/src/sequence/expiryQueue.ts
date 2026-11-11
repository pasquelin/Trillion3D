import { resized } from './resized.ts'

/**
 * THE MONOTONE EXPIRY QUEUE: indices, each held until a counter that only grows passes its key — whole numbers below
 * 2^53 —, in buckets of keys over the counter's last reading each twice as long as the one before (a radix heap's
 * buckets). Holding or letting go of an index is a few writes. A reading lets go of the buckets below the one it falls
 * in, every key of which it passed, and walks that bucket alone, its passed indices let go and the others put in the
 * buckets below it over the new reading: an index is walked once a bucket at most before it is passed, so a reading
 * costs what it passes, not what is held. Where the keys do not follow a counter, or an item is taken by its rank
 * rather than let go once passed, the one heap (`heap.ts`). The surface cache's answers held under the eyes' odometer
 * are this queue (`sdk-core/src/lighting/surfaceCache/eyeTravel.ts`).
 */

/** No key held at an index: never passed. */
const NONE = Infinity

/** The buckets: 0 holds the keys at the base or below it, `b` above it those that first differ from the base at bit
 *  `b - 1`. */
const BUCKETS = 54

/** The bucket of `key` over `base`, both whole numbers below 2^53 (`BUCKETS`): 0 at the base or below, else one more
 *  than the highest bit where they differ. */
function bucketOf(key: number, base: number) {
  if (!(key > base)) return 0
  const high = Math.floor(key / 2 ** 32) ^ Math.floor(base / 2 ** 32)
  return high !== 0 ? 64 - Math.clz32(high) : 32 - Math.clz32(key ^ base)
}

/** The indices a queue holds, each in the bucket of its key over `base` (`bucketOf`), a list linked through the
 *  indices. */
interface Buckets {
  /** By index: the key it is held until, `NONE` where it is not held; the next and the previous index of its bucket,
   *  -1 for none. */
  until: Float64Array
  next: Int32Array
  prev: Int32Array
  /** By bucket: its first index, -1 for none, and how many it holds; and how many are held in all. */
  readonly first: Int32Array
  readonly sizes: Int32Array
  held: number
  /** No key held is below it: the counter's last reading. */
  base: number
  /** What a reading takes out: by bucket below the one it fell in, its first index; then the indices of that bucket
   *  it passed, linked through `next`; -1 for none. */
  readonly taken: Int32Array
  passed: number
}

/** Puts `index`, held until `until[index]`, first in its bucket over the base. */
function link(held: Buckets, index: number) {
  const bucket = bucketOf(held.until[index], held.base)
  const head = held.first[bucket]
  held.next[index] = head
  held.prev[index] = -1
  if (head >= 0) held.prev[head] = index
  held.first[bucket] = index
  held.sizes[bucket]++
  held.held++
}

/** Lets `index` go, where it is held. */
function release(held: Buckets, index: number) {
  if (!(index < held.until.length) || held.until[index] === NONE) return
  const bucket = bucketOf(held.until[index], held.base)
  const after = held.next[index],
    before = held.prev[index]
  if (before >= 0) held.next[before] = after
  else held.first[bucket] = after
  if (after >= 0) held.prev[after] = before
  held.sizes[bucket]--
  held.held--
  held.until[index] = NONE
}

/** Holds `index` until the counter passes `until`, in place of what it held; never passed (`NONE`), not held. */
function hold(held: Buckets, index: number, until: number) {
  if (index >= held.until.length) {
    held.until = resized(held.until, index + 1, NONE)
    held.next = resized(held.next, held.until.length)
    held.prev = resized(held.prev, held.until.length)
  }
  release(held, index)
  if (until === NONE) return
  held.until[index] = until
  link(held, index)
}

/** Takes the buckets of `held` below `top` out whole: every key of them is below the reading that fell in `top`.
 *  How many they held. */
function takeBelow(held: Buckets, top: number) {
  let passed = 0
  for (let bucket = 0; bucket < top; bucket++) {
    held.taken[bucket] = held.first[bucket]
    passed += held.sizes[bucket]
    held.first[bucket] = -1
    held.sizes[bucket] = 0
  }
  held.held -= passed
  return passed
}

/** Walks the bucket `top` of `held`, the reading `now` in it: its indices `now` passed are taken out (`passed`), the
 *  others put in the buckets below over `now`, the new base. How many it passed. */
function splitTop(held: Buckets, now: number, top: number) {
  const { until, next, first, sizes } = held
  let index = first[top],
    passed = 0
  held.held -= sizes[top]
  first[top] = -1
  sizes[top] = 0
  held.base = now
  held.passed = -1
  while (index >= 0) {
    const after = next[index]
    if (until[index] < now) {
      next[index] = held.passed
      held.passed = index
      passed++
    } else link(held, index)
    index = after
  }
  return passed
}

/** Lists into `due` the indices of the list linked from `index` through `next`, let go. */
function listFrom(held: Buckets, index: number, due: { add(index: number): unknown }) {
  while (index >= 0) {
    const after = held.next[index]
    held.until[index] = NONE
    due.add(index)
    index = after
  }
}

/** Lets every index of `held` go, the counter read at `base`. */
function clear(held: Buckets, base: number) {
  held.until.fill(NONE)
  held.first.fill(-1)
  held.sizes.fill(0)
  held.held = 0
  held.base = base
}

/** A monotone expiry queue that holds no index, the counter read at 0. */
export function createExpiryQueue() {
  const held: Buckets = {
    until: new Float64Array(64).fill(NONE),
    next: new Int32Array(64),
    prev: new Int32Array(64),
    first: new Int32Array(BUCKETS).fill(-1),
    sizes: new Int32Array(BUCKETS),
    held: 0,
    base: 0,
    taken: new Int32Array(BUCKETS),
    passed: -1,
  }
  return {
    /** Holds `index` until the counter passes `until`, in place of what it held; one never passed (`Infinity`) is
     *  not held. */
    hold: (index: number, until: number) => hold(held, index, until),
    /** Lets `index` go, where it is held. */
    release: (index: number) => release(held, index),
    /**
     * Reads the counter at `now`, never below its last reading: lists into `due` the indices it passed, let go, and
     * returns how many indices it walked — those it passed, and the others of the bucket it fell in; -1, every index
     * let go with none listed, where it passed most of them — one walk of every item costs less than one at a time.
     */
    expire(now: number, due: { add(index: number): unknown }) {
      if (!(now > held.base)) return 0
      const top = bucketOf(now, held.base)
      const all = held.held,
        walked = held.sizes[top]
      const below = takeBelow(held, top)
      let passed = below
      if (passed + passed <= all) passed += splitTop(held, now, top)
      if (passed + passed > all) {
        clear(held, now)
        return -1
      }
      for (let bucket = 0; bucket < top; bucket++) listFrom(held, held.taken[bucket], due)
      listFrom(held, held.passed, due)
      return below + walked
    },
    /** Lets every index go, the counter read at `base`, from which it grows again. */
    clear: (base: number) => clear(held, base),
  }
}

/** A monotone expiry queue (`createExpiryQueue`). */
export type ExpiryQueue = ReturnType<typeof createExpiryQueue>
