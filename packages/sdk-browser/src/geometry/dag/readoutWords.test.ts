import test from 'node:test'
import assert from 'node:assert/strict'
import { readSortedList, sortCounted, SELECTION_HEADER_WORDS } from './readoutWords.ts'

function randomOf(seed: number) {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

/** Ranks shaped as the readouts are, and as they are not: the whole 32 bits, a few digits, one
 *  digit, many repeats, already sorted, reversed. */
const shapes: Record<string, (random: () => number, n: number) => number[]> = {
  'the whole 32 bits': (r, n) => Array.from({ length: n }, () => Math.floor(r() * 2 ** 32)),
  'under 2^11': (r, n) => Array.from({ length: n }, () => Math.floor(r() * 2 ** 11)),
  'under 2^22': (r, n) => Array.from({ length: n }, () => Math.floor(r() * 2 ** 22)),
  'near 2^31, past the sign bit': (r, n) =>
    Array.from({ length: n }, () => 2 ** 31 - 40 + Math.floor(r() * 80)),
  'many repeats': (r, n) => Array.from({ length: n }, () => Math.floor(r() * 30) * 70001),
  'one value': (_, n) => Array.from({ length: n }, () => 123456),
  sorted: (r, n) => Array.from({ length: n }, (_, i) => i * 3 + Math.floor(r() * 3)),
  reversed: (_, n) => Array.from({ length: n }, (_, i) => 5 * (n - i)),
}
const sizes = [0, 1, 2, 100, 4999, 5000, 5001, 19332, 60000]

const nativeSort = (ranks: number[]) => Uint32Array.from(ranks).sort()

test('the sorted lists of a readback equal the native sort, around the size where the radix takes over', () => {
  const random = randomOf(1)
  // One buffer is shared by every readback: sizes go up and down.
  for (const n of [...sizes, 7000, 300, 12000]) {
    for (const [name, make] of Object.entries(shapes)) {
      const ranks = make(random, n)
      const ints = new Uint32Array(SELECTION_HEADER_WORDS + n + 3)
      ints[0] = n
      ints.set(ranks, SELECTION_HEADER_WORDS)
      const read = readSortedList(ints, 0, [-1, -2], n)
      assert.deepEqual(read, [...nativeSort(ranks)], `read ${n} ranks, ${name}`)
      // A list read by its count is sorted in place up to it, its tail left as it was.
      const counted = Uint32Array.from([...ranks, 7, 3])
      sortCounted(counted, n)
      assert.deepEqual([...counted], [...nativeSort(ranks), 7, 3], `sort ${n} ranks, ${name}`)
    }
  }
})

test('a list read by its count is sorted without a view of it, whatever its count', () => {
  const subarray = Uint32Array.prototype.subarray
  let views = 0
  Uint32Array.prototype.subarray = function (this: Uint32Array, ...range) {
    views++
    return subarray.apply(this, range)
  }
  try {
    for (const n of [0, 1, 2, 100, 4999, 5000, 7000]) {
      const counted = Uint32Array.from({ length: n + 3 }, (_, at) => (at * 2654435761) >>> 0)
      sortCounted(counted, n)
    }
  } finally {
    Uint32Array.prototype.subarray = subarray
  }
  assert.equal(views, 0)
})

test('a list is read up to its cap, and a list longer than what was read is cut to what is there', () => {
  const ranks = shapes['the whole 32 bits'](randomOf(2), 9000)
  const ints = new Uint32Array(SELECTION_HEADER_WORDS + 9000)
  ints[0] = 20000
  ints.set(ranks, SELECTION_HEADER_WORDS)
  assert.deepEqual(readSortedList(ints, 0, [], 6000), [...nativeSort(ranks.slice(0, 6000))])
  assert.deepEqual(readSortedList(ints, 0, [], 20000), [...nativeSort(ranks)])
})
