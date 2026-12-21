// Batch H2: the pure off-thread page-task contract — no platform here, only the pool bound.
// Hostile inputs: missing or non-integer sizes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageWorkerCount } from './taskContracts.ts'

test("the pool takes every core but the main thread's, two at least on two cores or more, one on one, and eight at most, within the admission", () => {
  assert.equal(pageWorkerCount(6, 128), 5) // cores, the main thread's left
  assert.equal(pageWorkerCount(12, 128), 11) // the main thread's left, under the ceiling: the 11 the load was measured with
  assert.equal(pageWorkerCount(17, 128), 16) // the main thread's left, at the ceiling
  assert.equal(pageWorkerCount(64, 128), 16) // sixteen at most: an instance's memory each
  assert.equal(pageWorkerCount(8, 2), 2) // tightest admission
  assert.equal(pageWorkerCount(24, 3), 3) // the admission under the ceiling
  assert.equal(pageWorkerCount(2, 10), 2) // two at least: a cut shared out on one worker waits on its slowest task
  assert.equal(pageWorkerCount(1, 10), 1) // one core reported: one worker, no parallelism invented (#1677)
  assert.equal(pageWorkerCount(2, 1), 1) // never more than the admission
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
  assert.equal(pageWorkerCount(0, 10), 1) // no core reported: no parallelism invented
  assert.equal(pageWorkerCount(-3, 10), 1)
  assert.equal(pageWorkerCount(8, -5), 1)
})
