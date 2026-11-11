import test from 'node:test'
import assert from 'node:assert/strict'
import { heapInts } from '../../wasm/arenaInts.ts'
import { nextPass } from './rankStamps.ts'

test('the pass after 0xfffffffe is 1, both stamp tables zeroed: a stamp left from before never hides a rank', () => {
  const passes = heapInts(),
    closed = heapInts()
  passes.view.set([1, 2, 3, 0])
  closed.view.set([0, 1, 0, 3])
  const first = (ints: typeof passes) => [...ints.view.subarray(0, 4)]
  // Before the last stamp: the next one, the stamps kept.
  assert.equal(nextPass(0, passes, closed), 1)
  assert.equal(nextPass(0xfffffffd, passes, closed), 0xfffffffe)
  assert.deepEqual([...first(passes), ...first(closed)], [1, 2, 3, 0, 0, 1, 0, 3])
  // After it: 1 again, the stamp ranks 0 and 1 hold — which would read as marked and closed in
  // that pass, were the stamps kept.
  assert.equal(nextPass(0xfffffffe, passes, closed), 1)
  assert.ok(
    passes.view.every((stamp) => stamp === 0),
    'passes zeroed',
  )
  assert.ok(
    closed.view.every((stamp) => stamp === 0),
    'closed zeroed',
  )
})
