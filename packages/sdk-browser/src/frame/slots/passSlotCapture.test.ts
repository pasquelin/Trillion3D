// The pass slots' runner (`./run.ts`) over the occlusion's row, its family served by the test, as a
// capture and a runtime that asked a code meet it: a capture waits for the code its view wants,
// arrived or refused, for none its view does not want nor for one refused within its pause, and
// leaves its wait when its session closes; a runtime that asked a code is told of its arrival
// whichever round brings it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { askPassSlots, passSlotsArrived } from './run.ts'
import { servedOcclusion, turn } from './passSlot.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { heard, recordingCode, runtime } from './passSlotRun.fixture.ts'

installGpuGlobals()

test('a capture waits for the code its view wants, arrived or refused, and for none its view does not want', async () => {
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 1)
  try {
    assert.equal(passSlotsArrived(runtime(false)), undefined, 'a raw view waits for nothing')
    assert.equal(served.tries(), 0)
    const waiting = passSlotsArrived(runtime())
    assert.ok(waiting, 'the lit view waits for the code')
    let ended = false
    void waiting.then(() => void (ended = true))
    await turn()
    assert.equal(ended, false, 'its round is on its way')
    // Every load of the round refused: the capture goes on without the row, the refusal told.
    served.open()
    await waiting
    assert.deepEqual([served.demand.arrived, served.refusals()], [false, 1])
  } finally {
    served.restore()
  }
})

test('a runtime that asked a code is told of its arrival whichever round brings it', async () => {
  const { device } = fakeDevice()
  // Its own round refused whole (its one import); the clock moved past the family's pause, another
  // path's round — a capture's wait — brings the code.
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 1)
  served.open()
  const before = stillClock(1000)
  const causes: number[] = []
  try {
    // Kept alive to the end: the arrival reaches a runtime weakly.
    const rt = heard(causes)
    askPassSlots(rt, device, false)
    await served.demand.settled()
    assert.deepEqual(causes, [], 'its own round refused: nothing to draw again')
    const after = stillClock(1000 + RETRY_AFTER_CAP_MS)
    try {
      await passSlotsArrived(runtime())
      await turn()
      assert.equal(served.demand.arrived, true)
      assert.deepEqual(causes, [CAUSE.programLanded], 'told of the arrival another round brought')
      assert.ok(rt.run.gate)
    } finally {
      after()
    }
  } finally {
    before()
    served.restore()
  }
})

test('a capture waits for no code refused within its pause, and leaves its wait when its session closes', async () => {
  const served = servedOcclusion(async () => ({ passSlot: recordingCode([]) }), 1)
  served.open()
  const before = stillClock(1000)
  try {
    // A round refused whole (its one import) a moment ago: its pause runs.
    served.demand.get()
    await served.demand.settled()
    assert.equal(served.demand.resting(), true)
    assert.equal(passSlotsArrived(runtime()), undefined, 'drawn without it, at once')
    assert.equal(served.tries(), 1, 'no round asked')
  } finally {
    before()
    served.restore()
  }
  const waiting = servedOcclusion(async () => ({ passSlot: recordingCode([]) }))
  const closing = new AbortController()
  try {
    const capture = passSlotsArrived(Object.assign(runtime(), { signal: closing.signal }))
    assert.ok(capture, 'the code on its way: the capture waits')
    closing.abort(new Error('SESSION_CLOSED'))
    await assert.rejects(capture, /SESSION_CLOSED/)
  } finally {
    waiting.restore()
  }
})
