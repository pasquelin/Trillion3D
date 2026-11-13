// The loop's frame whose image goes on the canvas at a later tick's slot is drawn in a task after
// its tick's rendering update, at its tick's time (`frameScheduler.ts` `later`): the image the tick
// put on the canvas is handed to the display before the frame's script runs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createExplorerFrameScheduler } from './frameScheduler.ts'
import { drawnFor, frameStart, frameStartInto } from '../scheduling.ts'
import { imageTimeMs } from '../../materials/graph/clocks.ts'

/** The tasks posted so far run: a few turns of the event loop. */
async function tasksRun() {
  for (let turn = 0; turn < 3; turn++) await new Promise(setImmediate)
}

/** A loop on a display the test ticks by hand (`tick(time)`), each frame drawn after its tick's
 *  update where `later` says: what each frame drawn was told and the time it read, the feedbacks
 *  asked, the errors. */
function loop(later: boolean, throws = false) {
  let asked: FrameRequestCallback | undefined
  const drawn: { afterUpdate: boolean; at: number; inTick: boolean }[] = [],
    errors: unknown[] = [],
    state = { inTick: false, pending: 0 }
  const scheduler = createExplorerFrameScheduler({
    request: (callback) => ((asked = callback), 1),
    cancel: () => void (asked = undefined),
    render: (afterUpdate) => {
      if (throws && afterUpdate) throw new Error('FRAME_FAILED')
      drawn.push({ afterUpdate, at: frameStart(), inTick: state.inTick })
    },
    pending: () => (state.pending++, new Promise(() => {})),
    error: (error) => void errors.push(error),
    later: () => later,
  })
  scheduler.invalidate()
  const tick = (time: number) => {
    const callback = asked!
    asked = undefined
    state.inTick = true
    try {
      callback(time)
    } finally {
      state.inTick = false
    }
  }
  return { scheduler, tick, drawn, errors, state, asked: () => asked }
}

test('a frame whose image waits for a later slot is drawn in a task after its tick, at its tick’s time, its feedback asked then', async () => {
  const { tick, drawn, state } = loop(true)
  tick(1000)
  assert.deepEqual(drawn, [], 'nothing drawn in the tick')
  assert.equal(state.pending, 0, 'nor asked')
  await tasksRun()
  assert.deepEqual(drawn, [{ afterUpdate: true, at: 1000, inTick: false }])
  assert.equal(state.pending, 1, 'its feedback asked once it is drawn')
})

test('a frame whose image goes on the canvas with it is drawn in its tick', () => {
  const { tick, drawn } = loop(false)
  tick(1000)
  assert.equal(drawn.length, 1)
  assert.deepEqual([drawn[0].afterUpdate, drawn[0].inTick], [false, true])
})

test('a tick whose frame is still owed draws it first at its own tick’s time, then owes its own', async () => {
  const { tick, drawn } = loop(true)
  tick(1000)
  // The browser ran the next tick before the task: the frame owed is drawn at its start.
  tick(1008.25)
  assert.deepEqual(drawn, [{ afterUpdate: true, at: 1000, inTick: true }])
  await tasksRun()
  assert.deepEqual(
    drawn.map(({ at }) => at),
    [1000, 1008.25],
    'each frame once, in order, at its own tick',
  )
})

test('a frame drawn for a tick reads that tick’s time through every reader, and the clock again after it', () => {
  const slot = new Float64Array(1),
    read: number[] = []
  drawnFor(1000, () => {
    frameStartInto(slot)
    read.push(frameStart(), slot[0], imageTimeMs({ context: {} }))
  })
  assert.deepEqual(
    read,
    [1000, 1000, 1000],
    'the world’s frame grid, the engine and the image’s clocks read the tick',
  )
  assert.notEqual(frameStart(), 1000, 'no tick held once the frame is drawn')
})

test('a loop disposed before the task draws nothing owed, and a frame owed that throws is said and the loop goes on', async () => {
  const disposed = loop(true)
  disposed.tick(1000)
  disposed.scheduler.dispose()
  await tasksRun()
  assert.deepEqual(disposed.drawn, [], 'disposed: nothing drawn')
  const failing = loop(true, true)
  failing.tick(1000)
  assert.ok(failing.asked(), 'the next tick asked')
  await tasksRun()
  assert.equal(failing.errors.length, 1, 'the failure said')
  assert.ok(failing.asked(), 'and the loop goes on: its next tick still asked')
  failing.tick(1016)
  await tasksRun()
  assert.equal(failing.errors.length, 2, 'the next frame owed drawn again, its failure said too')
})
