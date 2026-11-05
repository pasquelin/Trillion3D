// The box that holds a placement's two places, written where it is asked, and whether they are near.

import test from 'node:test'
import assert from 'node:assert/strict'
import { holding } from './objectBoxes.ts'

const box = (x: number, half = 1) => Float64Array.of(x - half, -half, -half, x + half, half, half)

test('the box that holds both is written into `out`, the two left as they were', () => {
  const a = box(0)
  const b = box(1)
  const out = new Float64Array(6).fill(NaN)
  assert.equal(holding(out, a, b), true)
  assert.deepEqual([...out], [-1, -1, -1, 2, 1, 1])
  assert.deepEqual([...a], [...box(0)])
  assert.deepEqual([...b], [...box(1)])
})

test('two places are near while the box that holds them grows a half-extent by under 100', () => {
  const out = new Float64Array(6)
  // Half-extents of 1 and 1, 202 apart: the box that holds them has half-extent 102, 100 over the two.
  assert.equal(holding(out, box(0), box(201.999)), true, 'just under')
  assert.equal(holding(out, box(0), box(202)), false, 'exactly 100')
  assert.equal(holding(out, box(0), box(5000)), false, 'far')
  const up = Float64Array.of(-1, 5000, -1, 1, 5002, 1)
  assert.equal(holding(out, box(0), up), false, 'any axis tells')
})

test('a place with a NaN bound is never near, and the NaN reaches the box that holds it', () => {
  const out = new Float64Array(6)
  const lost = box(0)
  lost[0] = NaN
  assert.equal(holding(out, box(0), lost), false)
  assert.ok(Number.isNaN(out[0]))
  assert.equal(out[3], 1)
})
