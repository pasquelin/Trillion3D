import test from 'node:test'
import assert from 'node:assert/strict'
// A blend space's weights at a reading of its parameters, in one and two dimensions.
import { blendSpaceOf, blendWeights } from './blendSpace.ts'

const near = (actual: Float64Array, expected: number[], what = '') =>
  expected.forEach((e, i) =>
    assert.ok(Math.abs(actual[i] - e) < 1e-9, `${what} weight ${i}: ${actual[i]} ≠ ${e}`),
  )

test('in one dimension the two samples around the reading share it linearly', () => {
  // Out of order on purpose: the line sorts them.
  const run = blendSpaceOf([{ x: 4 }, { x: 0 }, { x: 1.5 }], false)
  const w = new Float64Array(3)
  near(blendWeights(run, [0.75, 0], 0, 1, w), [0, 0.5, 0.5], 'between idle and walk')
  near(blendWeights(run, [2.75, 0], 0, 1, w), [0.5, 0, 0.5], 'between walk and run')
  near(blendWeights(run, [1.5, 0], 0, 1, w), [0, 0, 1], 'on a sample')
  near(blendWeights(run, [-3, 0], 0, 1, w), [0, 1, 0], 'below the first')
  near(blendWeights(run, [9, 0], 0, 1, w), [1, 0, 0], 'above the last')
})

test('a blend space of one sample gives it all', () => {
  const w = new Float64Array(1)
  near(blendWeights(blendSpaceOf([{ x: 2, y: 3 }], true), [7, -1], 0, 1, w), [1])
})

test('in two dimensions a reading inside a triangle weighs its corners barycentrically', () => {
  // Idle at the centre, walks forward, back, left and right.
  const run = blendSpaceOf(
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
  near(blendWeights(run, [0, 1], 0, 1, w), [0.5, 0.5, 0, 0, 0], 'half way forward')
  near(blendWeights(run, [1, 1], 0, 1, w), [0, 0.5, 0, 0, 0.5], 'forward and right')
  near(blendWeights(run, [0.5, 0.5], 0, 1, w), [0.5, 0.25, 0, 0, 0.25], 'inside')
  near(blendWeights(run, [0, 0], 0, 1, w), [1, 0, 0, 0, 0], 'the centre')
  const sum = blendWeights(run, [-0.3, 1.1], 0, 1, w).reduce((a, b) => a + b)
  assert.ok(Math.abs(sum - 1) < 1e-12)
})

test('in two dimensions a reading outside the samples takes the nearest point of their hull', () => {
  const run = blendSpaceOf(
    [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 2 },
    ],
    true,
  )
  const w = new Float64Array(3)
  near(blendWeights(run, [1, -5], 0, 1, w), [0.5, 0.5, 0], 'below the bottom edge')
  near(blendWeights(run, [5, 5], 0, 1, w), [0, 0.5, 0.5], 'beyond the long edge')
  near(blendWeights(run, [-1, -1], 0, 1, w), [1, 0, 0], 'beyond a corner')
})

test('the axes are read in their box made unit, as Unreal normalises them', () => {
  // A speed in metres a second against a direction in degrees: the triangulation of the unit box.
  const run = blendSpaceOf(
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
  const run = blendSpaceOf(
    [
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 1, y: 1 },
    ],
    true,
  )
  assert.equal(run.triangles.length, 0)
  const w = new Float64Array(3)
  near(blendWeights(run, [0.5, 0.5], 0, 1, w), [0.5, 0, 0.5])
})

test('two samples at one place, or none, are refused', () => {
  assert.throws(() => blendSpaceOf([], false), RangeError)
  assert.throws(() => blendSpaceOf([{ x: 1 }, { x: 1 }], false), /one place/)
})
