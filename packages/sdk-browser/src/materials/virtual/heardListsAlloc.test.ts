// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHeardLists } from './feedback.ts'

// A copy of the feedback that lands and is heard at each image allocates nothing: it is copied word
// by word into a record reused from one landing to the next, and the lists landed and heard are
// written in place — where each landing made two views of the copy, and the lists, emptied by
// `length = 0`, gave their stores back and the next write made them again.

const CAPACITY = 8

test('a copy that lands and is heard at each image allocates nothing', () => {
  const lists = createHeardLists(CAPACITY)
  const view = new Uint32Array(1 + 2 * CAPACITY)
  view[0] = 3
  for (let k = 1; k < view.length; k++) view[k] = k
  const image = () => {
    lists.land(view)
    return lists.take()
  }
  const heard = image()
  assert.equal(heard.length, 1)
  assert.equal(heard[0]!.count, 3)
  assert.deepEqual([...heard[0]!.index.subarray(0, 3)], [1, 2, 3])
  assert.deepEqual([...heard[0]!.weight.subarray(0, 3)], [1 + CAPACITY, 2 + CAPACITY, 3 + CAPACITY])
  let other = 0
  const bytes = grown(() => {
    if (image().length !== 1) other++
  }, [image, lists.land, lists.take])
  assert.equal(other, 0, 'one list heard at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
