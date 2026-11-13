// The browser's order the pace grids and the device's played display share
// (`paceGridQueue.fixture.ts`): what a tick's callbacks put on the canvas is handed by the update
// that follows them and shown at the next refresh, however long the loop's frame drawn after that
// update runs; what that frame's task puts is handed by the next tick's update, late where the task
// ran past its refresh, and shown a refresh after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createQueue,
  handOver,
  put,
  shotOf,
  showAll,
  updateAfter,
} from './paceGridQueue.fixture.ts'

const PERIOD = 1000 / 120,
  vsyncs = Float64Array.from({ length: 8 }, (_, k) => k * PERIOD),
  vsyncAt = (refresh: number) => vsyncs[refresh] ?? Infinity

/** Tick 0 in the browser's order: the slot's present in its callbacks, its work ending at 0.25 ms,
 *  handed by the update at 0; then the loop's frame in a task of its own to `ends` ms, putting an
 *  image whose work ends 0.25 ms after the task. The refreshes each is shown at. */
function tickZero(ends: number) {
  const queue = createQueue(),
    slot = shotOf(0, 0, 1, 0, 1, PERIOD),
    frame = shotOf(0, 0, 1, 0, 1, PERIOD)
  put(queue, slot, 0, 0.25)
  handOver([slot], 0, 0)
  put(queue, frame, 0, ends + 0.25)
  handOver([frame], ends, updateAfter(vsyncAt, ends, 0))
  showAll([slot, frame], vsyncs)
  return { slot: slot.shown, frame: frame.shown }
}

test('a put of the tick’s callbacks is shown at the next refresh whatever the frame drawn after the update runs; a put of that frame’s task a refresh after the update that hands it', () => {
  assert.deepEqual(tickZero(3), { slot: 1, frame: 2 }, 'a task ended within the refresh')
  assert.deepEqual(tickZero(9), { slot: 1, frame: 2 }, 'a task past refresh 1: its tick runs late')
  assert.deepEqual(tickZero(17), { slot: 1, frame: 3 }, 'a task past refresh 2: tick 1 never runs')
  assert.equal(updateAfter(vsyncAt, 9, 0), 1, 'the next tick’s update, late as the task ends')
  assert.equal(updateAfter(vsyncAt, 17, 0), 2, 'the last tick come by the task’s end')
})
