// Batch H2: the pure off-thread page-task contract — no platform here, only the pool bound.
// Hostile inputs: missing or non-integer sizes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageWorkerCount } from './taskContracts.ts'

test("the pool takes every core but the main thread's, within the admission", () => {
  assert.equal(pageWorkerCount(12, 128), 11) // cores, the main thread's left
  assert.equal(pageWorkerCount(8, 2), 2) // tightest admission
  assert.equal(pageWorkerCount(2, 10), 1) // one core left
  assert.equal(pageWorkerCount(1, 10), 1) // at least one
})

test('missing or non-integer cores equal a single executor', () => {
  assert.equal(pageWorkerCount(undefined, 10), 1)
  assert.equal(pageWorkerCount(Number.NaN, 10), 1)
  assert.equal(pageWorkerCount(3.5, 10), 1)
  assert.equal(pageWorkerCount(Number.POSITIVE_INFINITY, 10), 1)
})

test('a missing or non-integer admission equals a single admitted executor', () => {
  assert.equal(pageWorkerCount(8, undefined as unknown as number), 1)
  assert.equal(pageWorkerCount(8, Number.NaN), 1)
  assert.equal(pageWorkerCount(8, 2.9), 1)
})

test('the bound never falls under a single executor, even at zero or negative', () => {
  assert.equal(pageWorkerCount(8, 0), 1)
  assert.equal(pageWorkerCount(0, 10), 1)
  assert.equal(pageWorkerCount(8, -5), 1)
})
