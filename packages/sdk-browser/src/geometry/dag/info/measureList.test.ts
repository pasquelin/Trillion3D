// The records listed for the measure of the clusters' edges (`measureList.ts`), with no GPU: a list taken for an image is listed again
// where that image is dropped — its edges never measured —, ahead of what was listed since; once the image is submitted, never.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMeasureList } from './measureList.ts'

const records = (...values: number[]) => Uint32Array.from(values)

// Mutant: `dropped` doing nothing, red: the records an image dropped are never measured.
test('records an image took are listed again where it is dropped, never once it is submitted', () => {
  const list = createMeasureList()
  list.queue(records(1, 2, 3), 3)
  assert.deepEqual(Array.from(list.take()), [1, 2, 3])
  assert.equal(list.pending, 0)
  list.queue(records(4), 1)
  list.dropped()
  assert.equal(list.pending, 4)
  assert.deepEqual(Array.from(list.take()), [1, 2, 3, 4])
  list.submitted()
  list.dropped()
  assert.equal(list.pending, 0, 'submitted: nothing listed again')
  // An image that took nothing gives nothing back, whatever an image before it took.
  list.queue(records(5), 1)
  list.take()
  list.submitted()
  list.take()
  list.dropped()
  assert.equal(list.pending, 0)
})
