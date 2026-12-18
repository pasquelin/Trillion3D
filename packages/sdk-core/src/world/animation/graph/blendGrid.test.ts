import test from 'node:test'
import assert from 'node:assert/strict'
// A blend grid's weights at a reading of its parameters, in one and two dimensions.
import { blendGridOf, blendWeights } from './blendGrid.ts'
import { near } from '../../../../../math/src/float/near.fixture.ts'

const weights = (actual: Float64Array, expected: number[], what = 'the weights') =>
  near(actual.subarray(0, expected.length), expected, what)

test('in one dimension the two samples around the reading share it linearly', () => {
  // Out of order on purpose: the line sorts them.
  const run = blendGridOf([{ x: 4 }, { x: 0 }, { x: 1.5 }], false)
  const w = new Float64Array(3)
  weights(blendWeights(run, [0.75, 0], 0, 1, w), [0, 0.5, 0.5], 'between idle and walk')
  weights(blendWeights(run, [2.75, 0], 0, 1, w), [0.5, 0, 0.5], 'between walk and run')
  weights(blendWeights(run, [1.5, 0], 0, 1, w), [0, 0, 1], 'on a sample')
  weights(blendWeights(run, [-3, 0], 0, 1, w), [0, 1, 0], 'below the first')
  weights(blendWeights(run, [9, 0], 0, 1, w), [1, 0, 0], 'above the last')
})

test('a blend grid of one sample gives it all', () => {
  const w = new Float64Array(1)
  weights(blendWeights(blendGridOf([{ x: 2, y: 3 }], true), [7, -1], 0, 1, w), [1])
})

test('in two dimensions a reading inside a triangle weighs its corners barycentrically', () => {
  // Idle at the centre, walks forward, back, left and right.
  const run = blendGridOf(
    [
      { x: 0, y: 0 },
      { x: 0, y: 2 },
      { x: 0, y: -2 },
      { x: -2, y: 0 },
      { x: 2, y: 0 },
    ],
    true,
  )
  assert.equal(run.triangles.length / 3, 4)
  const w = new Float64Array(5)
  weights(blendWeights(run, [0, 1], 0, 1, w), [0.5, 0.5, 0, 0, 0], 'half way forward')
  weights(blendWeights(run, [1, 1], 0, 1, w), [0, 0.5, 0, 0, 0.5], 'forward and right')
  weights(blendWeights(run, [0.5, 0.5], 0, 1, w), [0.5, 0.25, 0, 0, 0.25], 'inside')
  weights(blendWeights(run, [0, 0], 0, 1, w), [1, 0, 0, 0, 0], 'the centre')
  const sum = blendWeights(run, [-0.3, 1.1], 0, 1, w).reduce((a, b) => a + b)
  assert.ok(Math.abs(sum - 1) < 1e-12)
})

test('in two dimensions a reading outside the samples takes the nearest point of their hull', () => {
  const run = blendGridOf(
    [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 2 },
    ],
    true,
  )
  const w = new Float64Array(3)
  weights(blendWeights(run, [1, -5], 0, 1, w), [0.5, 0.5, 0], 'below the bottom edge')
  weights(blendWeights(run, [5, 5], 0, 1, w), [0, 0.5, 0.5], 'beyond the long edge')
  weights(blendWeights(run, [-1, -1], 0, 1, w), [1, 0, 0], 'beyond a corner')
})

test('the axes are read in their box made unit', () => {
  // A speed in metres a second against a direction in degrees: the triangulation of the unit box.
  const run = blendGridOf(
    [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 0, y: 1 },
      { x: 400, y: 1 },
    ],
    true,
  )
  assert.deepEqual([...run.at], [0, 0, 1, 0, 0, 1, 1, 1])
  const w = new Float64Array(4)
  const sum = blendWeights(run, [200, 0.5], 0, 1, w).reduce((a, b) => a + b)
  assert.ok(Math.abs(sum - 1) < 1e-12)
  // The middle of the square lies on its diagonal: two corners share it.
  assert.equal([...w].filter((v) => v > 1e-9).length, 2)
})

test('two-dimensional samples on one line blend along it', () => {
  const run = blendGridOf(
    [
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 1, y: 1 },
    ],
    true,
  )
  assert.equal(run.triangles.length, 0)
  const w = new Float64Array(3)
  weights(blendWeights(run, [0.5, 0.5], 0, 1, w), [0.5, 0, 0.5])
})

test('two samples at one place, or none, are refused', () => {
  assert.throws(() => blendGridOf([], false), RangeError)
  assert.throws(() => blendGridOf([{ x: 1 }, { x: 1 }], false), /one place/)
})
