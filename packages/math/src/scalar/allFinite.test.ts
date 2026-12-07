import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allFinite, isFiniteTuple } from './allFinite.ts'

test('allFinite: every number finite, as `every(Number.isFinite)` says on typed and plain arrays', () => {
  const bad = [NaN, Infinity, -Infinity]
  assert.equal(allFinite(new Float64Array([0, -0, 1e308, -5e-324, 3])), true)
  assert.equal(allFinite([]), true)
  for (const x of bad)
    for (let at = 0; at < 6; at++) {
      const numbers = [1, 2, 3, 4, 5, 6]
      numbers[at] = x
      assert.equal(allFinite(numbers), false)
      assert.equal(allFinite(Float64Array.from(numbers)), false)
    }
})

test('isFiniteTuple: an array of the length, every number finite', () => {
  assert.equal(isFiniteTuple([0, -1, 2.5], 3), true)
  assert.equal(isFiniteTuple([], 0), true)
  assert.equal(isFiniteTuple([1, 2], 3), false)
  assert.equal(isFiniteTuple([1, 2, 3, 4], 3), false)
  assert.equal(isFiniteTuple([1, NaN, 3], 3), false)
  assert.equal(isFiniteTuple([1, '2', 3], 3), false)
  assert.equal(isFiniteTuple(new Float64Array(3), 3), false)
  assert.equal(isFiniteTuple(undefined, 3), false)
})
