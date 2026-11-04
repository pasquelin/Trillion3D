import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allFinite } from './allFinite.ts'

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
