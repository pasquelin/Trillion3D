// box.ts: the empty box and the in-place matrix transformation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxCornersInto, boxEmpty, boxIsEmpty, boxTransform } from './box.ts'
import { assertBits } from '../float/bits.fixture.ts'

test('boxIsEmpty reports an inverted box, not a point box nor a NaN bound', () => {
  assert.equal(boxIsEmpty([1, 1, 1, 0, 0, 0], 0), true) // inverted
  assert.equal(boxIsEmpty([2, 3, 4, 2, 3, 4], 0), false) // point: equal bounds
  assert.equal(boxIsEmpty([NaN, 0, 0, 1, 1, 1], 0), false) // a NaN bound does not empty the box
  assert.equal(boxIsEmpty([0, 0, 0, 1, NaN, 1], 0), false)
})

test('boxTransform in place (out === box) yields same result as a fresh output', () => {
  const m = [2, 0, 0, 0, 0, -3, 0, 0, 0, 0, 0.5, 0, 1, 1, 1, 1] // scale (2, -3, 0.5), moved by (1, 1, 1)
  const b = [-1, -2, -3, 4, 5, 6]
  const fresh = new Float64Array(6)
  boxTransform(fresh, 0, b, 0, m)
  const inPlace = Float64Array.from(b)
  boxTransform(inPlace, 0, inPlace, 0, m)
  assertBits(inPlace, fresh)
})

test('boxTransform keeps an empty box unchanged, bounds included', () => {
  const blank = new Float64Array(6)
  boxEmpty(blank, 0)
  const before = Float64Array.from(blank)
  boxTransform(blank, 0, blank, 0, [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1])
  assertBits(blank, before)
})

/** The union of the eight corners, as the fold over them leaves it. */
function foldedCorners(box: readonly number[], m: readonly number[]) {
  const corners = new Float64Array(24)
  boxCornersInto(corners, 0, box[0], box[1], box[2], box[3], box[4], box[5], m)
  const out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < 24; i++) {
    out[i % 3] = Math.min(out[i % 3], corners[i])
    out[(i % 3) + 3] = Math.max(out[(i % 3) + 3], corners[i])
  }
  return out
}

const affine = (c0: number[], c1: number[], c2: number[], t: number[]) => [
  ...c0,
  0,
  ...c1,
  0,
  ...c2,
  0,
  ...t,
  1,
]
const IDENTITY_COLUMNS = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

test('boxTransform by column keeps the bits of the corners: the sign of a zero', () => {
  const [a, b, c] = IDENTITY_COLUMNS
  for (const [box, t] of [
    [
      [-0, -0, -0, -0, -0, -0],
      [-0, -0, -0],
    ], // all -0: both bounds stay -0
    [
      [-0, 0, -0, 0, -0, 0],
      [-0, -0, -0],
    ], // the two zeros on an axis: -0 below, +0 above
    [
      [0, 0, 0, 0, 0, 0],
      [-0, -0, -0],
    ], // +0 + -0 is +0
    [
      [-1, -2, -3, 1, 2, 3],
      [1, 2, 3],
    ], // a bound cancels exactly: +0
  ]) {
    const out = new Float64Array(6)
    const m = affine(a, b, c, t)
    boxTransform(out, 0, box, 0, m)
    assertBits(out, foldedCorners(box, m))
  }
  // A product of -0 in one column and of a negative in another: the bound is not a zero's.
  const sheared = affine([-0, 1, 0], [1, -0, 0], [0, 0, -1], [0, -0, 0])
  const out = new Float64Array(6)
  boxTransform(out, 0, [-0, -1, 0, 0, 0, 1], 0, sheared)
  assertBits(out, foldedCorners([-0, -1, 0, 0, 0, 1], sheared))
})

test('boxTransform by column keeps the bits of the corners: each sum rounded in its order', () => {
  // Left to right each 1 is lost to rounding on 2^53; summed first, the three would count.
  const box = [-1, -1, -1, 1, 1, 1]
  const m = affine([2 ** 53, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0])
  const out = new Float64Array(6)
  boxTransform(out, 0, box, 0, m)
  assertBits(out, foldedCorners(box, m))
  assert.equal(out[3], 2 ** 53)
  const tiny = affine([1, 2 ** -53, 0], [2 ** -53, 1, 0], [2 ** -54, 2 ** -54, 1], [-1, 1, 2 ** 52])
  boxTransform(out, 0, box, 0, tiny)
  assertBits(out, foldedCorners(box, tiny))
})

test('boxTransform past the finite range gives the corners’ bits, NaN and infinities in their place', () => {
  const big = 1.7976931348623157e308
  const unit = [-1, -1, -1, 1, 1, 1]
  for (const [box, m] of [
    // A partial sum overflows at a corner: +inf - big is +inf there, NaN at another.
    [unit, affine([big, 0, 0], [big, 0, 0], [big, 0, 0], [0, 0, 0])],
    // Each result finite, their sum not: the long way, to the same bits.
    [[big, big, big, big, big, big], affine([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0])],
    [unit, affine([NaN, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0])],
    [unit, affine([1, 0, 0], [0, 1, 0], [0, 0, 1], [Infinity, -Infinity, NaN])],
    [[-Infinity, 0, 0, Infinity, 1, 1], affine([0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0])],
    [[NaN, 0, 0, 1, 1, 1], affine([1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0])],
    [[0, 0, 0, 1, 1, Infinity], affine([1, 2, 3], [4, 5, 6], [7, 8, 9], [1, 2, 3])],
    // A turned matrix, one term of a row past the range, the others to the bit: every product counts.
    [unit, affine([big, 3, 5], [7, 11, 13], [17, 19, 23], [29, 31, 37])],
    [unit, affine([2, 3, 5], [7, big, 13], [17, 19, 23], [29, 31, 37])],
    [unit, affine([2, 3, 5], [7, 11, 13], [17, 19, big], [29, 31, 37])],
    [unit, affine([2, 3, 5], [7, 11, 13], [17, 19, 23], [NaN, 31, 37])],
    [
      [-2, -3, -5, 7, 11, 13],
      affine([0.1, 0.2, 0.3], [0.4, 0.5, 0.6], [0.7, 0.8, 0.9], [Infinity, 1, 2]),
    ],
    // Not affine: each corner divided by its w.
    [unit, [1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 3]],
  ] as const) {
    const out = new Float64Array(6)
    boxTransform(out, 0, box, 0, m)
    assertBits(out, foldedCorners(box as number[], m as number[]))
  }
})

test('boxTransform leaves a finite inverted box as it is under any matrix, zero or NaN included', () => {
  const inverted = [1, 2, 3, 0, 5, 6]
  for (const m of [affine([NaN, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]), new Array(16).fill(0)]) {
    const out = new Float64Array(6)
    boxTransform(out, 0, inverted, 0, m)
    assertBits(out, inverted)
  }
})
