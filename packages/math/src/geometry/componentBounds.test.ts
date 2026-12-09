import test from 'node:test'
import assert from 'node:assert/strict'
import { componentBounds } from './componentBounds.ts'

test('componentBounds takes each component of interleaved vectors apart, at any width', () => {
  assert.deepEqual(componentBounds([1, 5, -2, 3, 0, 4, -1, 9], 2), { min: [-2, 0], max: [1, 9] })
  assert.deepEqual(componentBounds(Float32Array.of(3, -1, 2), 3), {
    min: [3, -1, 2],
    max: [3, -1, 2],
  })
  assert.deepEqual(componentBounds([], 3), { min: [], max: [] })
})

test('componentBounds keeps a NaN after the first vector out of the bounds', () => {
  assert.deepEqual(componentBounds([1, 2, NaN, 0], 1), { min: [0], max: [2] })
})
