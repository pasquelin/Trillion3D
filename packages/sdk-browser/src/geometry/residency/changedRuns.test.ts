// The one changed list: indices marked in any order, any number of times, reach no size given
// beforehand, and come out once each — as runs under its coalescer, or increasing for a writer
// that joins them by its records' bytes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createChangedRuns } from './ranges.ts'

test('marks need no size: each index once, taken increasing, the list then empty', () => {
  const changed = createChangedRuns()
  for (const index of [40, 3, 40, 2, 1 << 20, 3]) changed.mark(index)
  assert.equal(changed.count, 4)
  assert.deepEqual([...changed.take()], [2, 3, 40, 1 << 20])
  assert.equal(changed.count, 0)
  // The marks cleared by the take: an index taken is listed again when it changes again.
  changed.mark(40)
  assert.deepEqual([...changed.take()], [40])
})

test('runs join neighbours within the gap, every mark cleared after', () => {
  // Records of 64 words: the write rule spans one unchanged record (256 bytes), a gap of 2.
  const changed = createChangedRuns(64)
  for (const index of [9, 1, 2, 4, 20, 21]) changed.mark(index)
  const { count, pairs } = changed.runs()
  assert.deepEqual([...pairs.subarray(0, count * 2)], [1, 4, 9, 9, 20, 21])
  changed.clear()
  // No stride: a walk of the indices themselves, every run of neighbours apart.
  const walk = createChangedRuns()
  for (const index of [9, 1, 2, 4, 20, 21]) walk.mark(index)
  const apart = walk.runs()
  assert.deepEqual([...apart.pairs.subarray(0, apart.count * 2)], [1, 2, 4, 4, 9, 9, 20, 21])
  changed.mark(4)
  assert.deepEqual([...changed.take()], [4])
})

test('rows marked from the last to the first come back as one increasing run', () => {
  const marks = createChangedRuns()
  for (const row of [5, 4, 3, 1, 0]) marks.mark(row)
  const { count, pairs } = marks.runs()
  assert.deepEqual(Array.from(pairs).slice(0, 2 * count), [0, 1, 3, 5])
})
