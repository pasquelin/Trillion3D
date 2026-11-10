import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alignUp,
  floorLog2,
  gcd,
  isImageSize,
  mipSize,
  nextPow2,
  slotsWithin,
  uniqueSortedInPlace,
} from './integers.ts'
import { hasBit, setBit } from './bits.ts'
import { bucketsOf, lastAtMost, lastAtMostIn, lastTrue } from './search.ts'
import { HALTON_SWEEP, haltonSpan } from '../sequence/sweep.fixture.ts'

test('nextPow2 is exact on its whole domain: each power, either side of it, and reals', () => {
  for (let k = 1; k <= 32; k++) {
    const p = 2 ** k
    assert.equal(nextPow2(p), p, `2^${k}`)
    assert.equal(nextPow2(p - 1), k === 1 ? 1 : p, `2^${k} − 1`)
    assert.equal(nextPow2(p / 2 + 1), p, `2^${k - 1} + 1`)
    assert.equal(nextPow2(p - 0.5), p, `2^${k} − 0.5`)
    assert.equal(nextPow2(p / 2 + 2 ** -20), p, `just past 2^${k - 1}`)
  }
  // The logarithm form rounded 2^31 + 1 and 2^32 − 1 to their power of two below.
  assert.equal(nextPow2(2 ** 32 - 1), 2 ** 32)
  assert.equal(nextPow2(2 ** 31 + 1), 2 ** 32)
  assert.equal(nextPow2(1 + 2 ** -52), 2)
})

test('setBit and hasBit: each bit alone, the top bit of a word, and the signed read', () => {
  const words = new Uint32Array(3)
  for (const i of [0, 31, 32, 63, 70]) setBit(words, i)
  assert.deepEqual([...words], [0x80000001, 0x80000001, 1 << 6])
  for (let i = 0; i < 96; i++) {
    const set = [0, 31, 32, 63, 70].includes(i) ? 1 : 0
    assert.equal(hasBit(words, i), set === 1, `${i}`)
    // The signed form a word read through `>>` gives: the same bit.
    assert.equal((words[i >> 5] >> (i & 31)) & 1, set, `${i}`)
  }
})

test('nextPow2 outside its domain: 1 up to 1, NaN for NaN, a throw past 2^32', () => {
  for (const v of [-Infinity, -5, -0, 0, 2 ** -1074, 0.5, 1]) assert.equal(nextPow2(v), 1, `${v}`)
  assert.ok(Number.isNaN(nextPow2(NaN)))
  for (const v of [2 ** 32 + 1, 2 ** 50 + 1, Infinity]) assert.throws(() => nextPow2(v), RangeError)
})

test('lastAtMost is lastTrue over a sorted array, with repeats and either end', () => {
  for (let length = 1; length <= 9; length++)
    for (let seed = 0; seed < 20; seed++) {
      const sorted: number[] = []
      for (let i = 0, value = seed % 3; i < length; i++) sorted.push((value += (seed * i) % 3))
      for (let value = -1; value <= sorted[length - 1] + 1; value++)
        assert.equal(
          lastAtMost(sorted, value),
          lastTrue(0, length - 1, (i) => sorted[i] <= value),
          `${sorted} at ${value}`,
        )
    }
})

test('lastAtMostIn is lastAtMost for every value, whatever the shift and the spread', () => {
  for (let length = 1; length <= 12; length++)
    for (let seed = 0; seed < 30; seed++)
      for (let shift = 0; shift <= 4; shift++) {
        const sorted: number[] = []
        for (let i = 0, value = 0; i < length; i++) sorted.push((value += (seed * (i + 1)) % 7))
        const span = sorted[length - 1] + 5,
          buckets = bucketsOf(sorted, span, shift)
        assert.equal(buckets.length, Math.ceil(span / 2 ** shift))
        for (let value = 0; value < span; value++)
          assert.equal(
            lastAtMostIn(sorted, buckets, shift, value),
            lastAtMost(sorted, value),
            `${sorted} at ${value}, shift ${shift}`,
          )
      }
})

test('lastTrue: past 2^31 the division does not wrap', () => {
  // Past 2^31 the shift wraps; the division does not.
  assert.equal(
    lastTrue(0, 2 ** 32, (i) => i <= 2 ** 32 - 5),
    2 ** 32 - 5,
  )
})

test('uniqueSortedInPlace: sorted, each value once in front, the array cut and the typed tail kept', () => {
  const list = [5, 1, 5, 3, 1, 9, 3]
  assert.equal(uniqueSortedInPlace(list), 4)
  assert.deepEqual(list, [1, 3, 5, 9])
  const typed = Int32Array.of(7, -2, 7, 0, -2)
  assert.equal(uniqueSortedInPlace(typed), 3)
  assert.deepEqual([...typed.subarray(0, 3)], [-2, 0, 7])
  assert.equal(typed.length, 5)
  const empty: number[] = []
  assert.equal(uniqueSortedInPlace(empty), 0)
  assert.equal(uniqueSortedInPlace(new Uint32Array(0)), 0)
  // Numeric, not by string: 10 after 9.
  const words = Uint32Array.of(10, 9, 2 ** 32 - 1, 9)
  assert.equal(uniqueSortedInPlace(words), 3)
  assert.deepEqual([...words.subarray(0, 3)], [9, 10, 2 ** 32 - 1])
})

test('mipSize halves by integer division, one texel at least, as `Math.max(1, size >> level)`', () => {
  for (const size of [1, 2, 3, 5, 255, 1000, 4096, 2 ** 30, 2 ** 31 - 1]) {
    for (let level = 0; level < 32; level++) {
      assert.equal(mipSize(size, level), Math.max(1, size >> level), `${size} >> ${level}`)
    }
  }
  assert.equal(mipSize(1000, 40), 1)
})

test('alignUp to four is the mask (offset + 3) & ~3 on every byte offset of 16 bits and at 2³¹', () => {
  for (let offset = 0; offset < 1 << 16; offset++)
    assert.equal(alignUp(offset, 4), (offset + 3) & ~3, `${offset}`)
  for (const offset of [2 ** 31 - 8, 2 ** 31 - 5, 2 ** 31 - 4])
    assert.equal(alignUp(offset, 4), (offset + 3) & ~3, `${offset}`)
})

test('floorLog2 is floor(log2) on every side of 1 to 2³² − 1: a full mip chain counts the same levels', () => {
  // On that span `Math.clz32` reads the side whole, and below 2³² `Math.log2` keeps every integer
  // apart from the power of two above it; a fractional side truncates in `clz32` as `Math.floor`
  // rounds the logarithm. Every side to 2¹⁴, the powers of two and their neighbours, Halton sides.
  const sides: number[] = [2 ** 32 - 1]
  for (let side = 1; side <= 2 ** 14; side++) sides.push(side)
  for (let k = 0; k < 32; k++) sides.push(2 ** k - 1, 2 ** k, 2 ** k + 1)
  for (let i = 1; i <= HALTON_SWEEP; i++)
    sides.push(Math.floor(haltonSpan(i, 2, 1, 2 ** 32)), haltonSpan(i, 3, 1, 2 ** 32))
  for (const side of sides.filter((side) => side >= 1 && side < 2 ** 32))
    assert.equal(floorLog2(side), Math.floor(Math.log2(side)), `side ${side}`)
})

test('isImageSize holds two safe integers of one or more, and nothing else', () => {
  assert.ok(isImageSize(1, 1) && isImageSize(3840, 2160))
  for (const [w, h] of [
    [0, 1],
    [1, 0],
    [-1, 4],
    [1.5, 2],
    [Number.NaN, 2],
    [2, Infinity],
    [2 ** 53, 1],
  ])
    assert.equal(isImageSize(w, h), false, `${w} × ${h}`)
})

test('slotsWithin is the largest power of two of slots the bytes hold, as the doubling loop found it', () => {
  const doubled = (bytes: number, slotBytes: number) => {
    const fit = Math.floor(bytes / slotBytes)
    if (fit < 1) return 0
    let slots = 1
    while (slots * 2 <= fit) slots *= 2
    return slots
  }
  const sizes = [-12, 0, 1, 11, 12, 13, 24, 47, 48, 1000, 2 ** 27, 2 ** 31 - 1, 2 ** 40 + 5]
  for (const slotBytes of [1, 4, 12])
    for (const b of sizes) assert.equal(slotsWithin(b, slotBytes), doubled(b, slotBytes), `${b}`)
  assert.equal(slotsWithin(2 ** 36 - 1, 1), 2 ** 35)
  assert.equal(slotsWithin(Infinity, 12), Infinity)
  assert.equal(slotsWithin(NaN, 12), 0)
})

test('floorLog2 is the bits an unsigned 32-bit integer spans less one, as the WGSL bitLength: -1 for 0', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 255, 256, 0xffffffff].map(floorLog2), [-1, 0, 1, 1, 2, 7, 8, 31])
})

test('gcd: the greatest divisor, 0 the start of a running one', () => {
  assert.equal(gcd(300_000, 500_000), 100_000)
  assert.equal(gcd(0, 16_900_000), 16_900_000)
  assert.equal(gcd(7, 0), 7)
  assert.equal(gcd(1_000_003, 100_000), 1)
})
