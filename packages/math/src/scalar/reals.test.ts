// reals.ts fract, floorMod, lerpArray, snap and smoothstep, quantile.ts median, mean and summary:
// exact values, NaN and negatives, and the expressions they replace bit for bit.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decayFactor, decayRate, fract, lerp, lerpArray, smoothstep, snap, wrap } from './reals.ts'
import { floorMod } from './reals.fixture.ts'
import { mean, quantileOf, summaryOf } from './quantile.ts'
import { HALTON_SWEEP, haltonSpan } from '../sequence/sweep.fixture.ts'

test('fract: the part above the floor, negatives counted from below, NaN through', () => {
  assert.equal(fract(2.75), 0.75)
  assert.equal(fract(-2.75), 0.25)
  assert.equal(fract(3), 0)
  assert.equal(fract(-0.5), 0.5)
  // A negative below half an ulp of 1 rounds up to 1.
  assert.equal(fract(-1e-17), 1)
  assert.ok(Number.isNaN(fract(NaN)) && Number.isNaN(fract(Infinity)))
})

test('floorMod: the sign of the divisor, the sampler fold, and wrap on a positive divisor', () => {
  assert.equal(floorMod(7, 3), 1)
  assert.equal(floorMod(-7, 3), 2)
  assert.equal(floorMod(7, -3), -2)
  assert.equal(floorMod(-1.5, 2), 0.5)
  assert.ok(Number.isNaN(floorMod(NaN, 2)) && Number.isNaN(floorMod(1, 0)))
  for (let i = 1; i <= HALTON_SWEEP; i++) {
    const t = haltonSpan(i, 2, -40, 40)
    // The sampler's mirror fold over two periods.
    assert.ok(Object.is(floorMod(t, 2), t - 2 * Math.floor(t / 2)), `${i}`)
    // Exact on integers, where the two forms cannot round apart.
    const k = Math.round(t * 1000)
    assert.equal(floorMod(k, 7), wrap(k, 7), `${k}`)
  }
})

test('lerpArray: each element lerped, t = 1 an exact copy, into float32 too', () => {
  const from = [0.7, -3, 1e9],
    to = [0.1, 5, -1e-9]
  const out = lerpArray(new Float64Array(3), from, to, 0.25)
  for (let k = 0; k < 3; k++) assert.ok(Object.is(out[k], lerp(from[k], to[k], 0.25)), `${k}`)
  assert.deepEqual([...lerpArray(new Float64Array(3), from, to, 1)], to)
  // 0.7 + (0.1 − 0.7) · 1 misses 0.1 by a rounding: the copy does not.
  assert.notEqual(lerp(0.7, 0.1, 1), 0.1)
  assert.deepEqual([...lerpArray(new Float64Array(3), from, to, 0)], from)
  const single = lerpArray(new Float32Array(2), [1, 2], [3, 6], 0.5)
  assert.deepEqual([...single], [2, 4])
  assert.ok(lerpArray(new Float64Array(1), [NaN], [1], 0.5).every(Number.isNaN))
})

test('snap: the nearest multiple of the step', () => {
  assert.equal(snap(13, 8), 16)
  assert.equal(snap(12, 8), 16)
  assert.equal(snap(-12, 8), -8)
  assert.ok(Object.is(snap(-1, 8), -0))
  assert.ok(Number.isNaN(snap(NaN, 8)) && Number.isNaN(snap(1, 0)))
})

test('smoothstep: 0 at 0 and 1 at 1, half at half, exact on quarters, no slope at either end, unclamped past them', () => {
  assert.ok(Object.is(smoothstep(0), 0))
  assert.equal(smoothstep(1), 1)
  assert.equal(smoothstep(0.5), 0.5)
  assert.equal(smoothstep(0.25), 0.15625)
  assert.equal(smoothstep(0.75), 0.84375)
  // Its turn about the middle: s(1 − x) = 1 − s(x), exact on dyadic inputs.
  for (let k = 0; k <= 64; k++) assert.equal(smoothstep(1 - k / 64), 1 - smoothstep(k / 64), `${k}`)
  // Flat at its ends: a step h from either moves it by 3h² less 2h³, exact on this h.
  const h = 2 ** -16
  assert.equal(smoothstep(h), 3 * h * h - 2 * h * h * h)
  assert.equal(1 - smoothstep(1 - h), 3 * h * h - 2 * h * h * h)
  // Unclamped: past its ends it turns back, as its cubic does.
  assert.equal(smoothstep(2), -4)
  assert.equal(smoothstep(-1), 5)
  assert.ok(Number.isNaN(smoothstep(NaN)))
})

test('mean: the left-to-right sum over the length, NaN for an empty list', () => {
  assert.ok(Number.isNaN(mean([])))
  assert.equal(mean([1, 2, 6]), 3)
  assert.equal(mean(Float32Array.from([0.5, 1.5])), 1)
})

test('quantileOf: the sorted rank of an unsorted list, which stays as it was', () => {
  const values = [9, 1, 5, 3, 7, 2]
  assert.equal(quantileOf(values, 0.95), 9)
  assert.equal(quantileOf(values, 0.5), 3)
  assert.deepEqual(values, [9, 1, 5, 3, 7, 2])
})

test('summaryOf: count, mean, extremes, median and nearest-rank percentiles of an unsorted list', () => {
  const values = Array.from({ length: 100 }, (_, k) => (k * 37) % 100)
  assert.deepEqual(summaryOf(values), {
    n: 100,
    mean: 49.5,
    min: 0,
    max: 99,
    p50: 49,
    p95: 94,
    p99: 98,
  })
  assert.equal(summaryOf([]), null)
  assert.equal(summaryOf([4])?.p95, 4)
  assert.equal(values[0], 0)
})

test('decayRate and decayFactor: the exponential decay, the factor of the rate returning the share left', () => {
  assert.equal(decayRate(0.5, 2), -Math.log(0.5) / 2)
  assert.equal(decayFactor(3, 0.25), Math.exp(-3 * 0.25))
  assert.ok(Math.abs(decayFactor(decayRate(0.01, 0.3), 0.3) - 0.01) < 1e-15)
})

test('quantileOf is the nearest rank ceil(q n) − 1 at every length, the median and the 95th alike', () => {
  // A `floor(q n)` index is the same rank when `q n` is not a whole number and the one after when
  // it is (the 95th of twenty: the 20th, not the 19th).
  for (let n = 0; n <= 2000; n++) {
    const t = Array.from({ length: n }, (_, i) => i)
    for (const q of [0.5, 0.95])
      assert.equal(quantileOf(t, q), t[Math.min(Math.ceil(n * q) - 1, n - 1)], `${q} of ${n}`)
  }
})
