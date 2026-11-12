import test from 'node:test'
import assert from 'node:assert/strict'
import { invertMatrix4 } from './matrix4Inverse.ts'
import { multiplyMatrix4 } from './matrix4.ts'
import { assertBits } from '../float/bits.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const translation = (x: number, y: number, z: number) =>
  Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])

test('invertMatrix4: inverts a translation, the product yields exactly the identity', () => {
  const m = translation(3, -5, 7)
  const inv = invertMatrix4(new Float64Array(16), m)
  assert.deepEqual([inv[12], inv[13], inv[14]], [-3, 5, -7])
  const produit = multiplyMatrix4(new Float64Array(16), m, inv)
  assert.deepEqual([...produit], IDENTITY)
})

test('invertMatrix4: inverts a non-uniform scale, reciprocal diagonal', () => {
  const m = Float64Array.from([2, 0, 0, 0, 0, 4, 0, 0, 0, 0, 5, 0, 0, 0, 0, 1])
  const inv = invertMatrix4(new Float64Array(16), m)
  assert.deepEqual([inv[0], inv[5], inv[10]], [0.5, 0.25, 0.2])
})

test('invertMatrix4: an exactly zero determinant yields the zero matrix, as documented', () => {
  const singuliere = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) // two equal columns
  const out = invertMatrix4(new Float64Array(16).fill(9), singuliere)
  assert.deepEqual([...out], new Array(16).fill(0))
})

test('invertMatrix4: the output may alias the input, sixteen reads before write', () => {
  const m = translation(1, 2, 3)
  const expected = invertMatrix4(new Float64Array(16), m)
  const alias = Float64Array.from(m)
  invertMatrix4(alias, alias)
  assert.deepEqual([...alias], [...expected])
})

/** The rule the closed form spells out, in loops, as `invertMatrix4` once ran it: the four cofactors
 *  of three rows, each six terms in one fixed order, then scaled by the inverse determinant. */
function cofactorsThenScale(m: ArrayLike<number>) {
  const out = new Float64Array(16)
  const rows = [
    [1, 2, 3, 1],
    [0, 2, 3, 0],
    [0, 1, 3, 1],
    [0, 1, 2, 0],
  ]
  rows.forEach(([a, b, c, lower], row) => {
    for (let d = 0; d < 4; d++) {
      const i = d === 0 ? 1 : 0,
        j = d <= 1 ? 2 : 1,
        k = d === 3 ? 2 : 3,
        u = (lower === 1) === (d % 2 === 0) ? 1 : -1
      const term = (x: number, y: number, z: number) =>
        u * (m[a + 4 * x] * m[b + 4 * y] * m[c + 4 * z])
      let v = term(j, k, i) - term(k, j, i)
      v += term(k, i, j)
      v -= term(i, k, j)
      v -= term(j, i, k)
      v += term(i, j, k)
      out[row * 4 + d] = v
    }
  })
  const determinant = m[0] * out[0] + m[1] * out[4] + m[2] * out[8] + m[3] * out[12]
  if (determinant === 0) return out.fill(0)
  const r = 1 / determinant
  return out.map((v) => v * r)
}

test('invertMatrix4: the bits of the cofactor rule, signs of zero, rounding and non-finite included', () => {
  const sets = [
    [0, -0, 0, -0, 1, -1], // zeros of either sign: a negated term, a singular matrix
    [0, -0, 1, -1, 2, -2, 0.5, -0.5, 3], // exact cancellation
    [1, -1, 2 ** 53, -(2 ** 53), 2 ** 26, 2 ** 27 + 1, 1 + 2 ** -52, 2 ** -52, 3], // each sum rounds
    [1e-300, -1e-300, 1e300, 5e-324, 1e-160, 1e160, 1, -1, 0], // the determinant under- or overflows
    [Infinity, -Infinity, NaN, 0, -0, 1, -1, 1e308], // not finite
  ]
  let seed = 1527
  const next = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
  const m = new Float64Array(16),
    out = new Float64Array(16)
  let singular = 0
  for (let n = 0; n < 40000; n++) {
    const set = sets[n % sets.length]
    for (let i = 0; i < 16; i++) m[i] = set[next(set.length)]
    // Every other input a list: read into doubles first, the same numbers, the same bits.
    invertMatrix4(out, n % 2 === 0 ? m : Array.from(m))
    if (out.every((v) => v === 0)) singular++
    assertBits(out, cofactorsThenScale(m), `input ${n}: ${m}`)
  }
  assert.ok(singular > 100 && singular < 39000, `${singular} singular of 40000`)
})

test('invertMatrix4: an exactly singular matrix leaves sixteen positive zeros over what was there', () => {
  const out = new Float64Array(18).fill(9)
  const view = out.subarray(1, 17)
  assert.equal(invertMatrix4(view, new Float64Array(16)), view)
  assertBits(out, [9, ...new Array(16).fill(0), 9])
})

test("invertMatrix4: an output sharing the input's buffer, at any offset and of any kind", () => {
  const m = [2, 1, 0, 0.5, 0, 3, 1, 0, 1, 0, 4, 0, 5, 6, 7, 1]
  const expected = invertMatrix4(new Float64Array(16), m)
  const lap = new Float64Array(24)
  lap.set(m, 5)
  invertMatrix4(lap.subarray(0, 16), lap.subarray(5, 21))
  assertBits(lap.subarray(0, 16), expected)
  const after = new Float64Array(24)
  after.set(m, 0)
  invertMatrix4(after.subarray(5, 21), after.subarray(0, 16))
  assertBits(after.subarray(5, 21), expected)
  const shared = new Float64Array(16)
  new Float32Array(shared.buffer, 8, 16).set(m)
  invertMatrix4(shared, new Float32Array(shared.buffer, 8, 16))
  assertBits(shared, expected)
})

test('invertMatrix4: reads an input of any kind, a missing number as NaN', () => {
  const m = [2, 1, 0, 0.5, 0, 3, 1, 0, 1, 0, 4, 0, 5, 6, 7, 1]
  const expected = invertMatrix4(new Float64Array(16), Float64Array.from(m))
  assertBits(invertMatrix4(new Float64Array(16), m), expected)
  assertBits(invertMatrix4(new Float64Array(16), Float32Array.from(m)), expected)
  assertBits(invertMatrix4(new Float64Array(16), m.slice(0, 15)), new Array(16).fill(NaN))
})
