// The loop's cadence counted (`cadenceTally.ts`): each display tick the main view's loop reads, each
// it leaves out by what left it out, in the loop's own order (`interactiveFrame.ts`
// `skipsWebgpuFrame`); the refreshes the browser gave no tick for (`ScaleControl.ticked`); the
// submits a frame held for its slot and, while the frame's time is read, how long (`slot.ts`); the
// device's work-done answer timed from a main image's submit (`../render/encoder.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CADENCE, createAnswers } from './cadenceTally.ts'
import { holdsImage } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'
import { flightSent } from '../framePace.ts'
import { createScaleControl } from '../scale/scaleControl.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { createImagePart, submitColorCopy } from '../render/encoder.ts'
import { listedTimer, makerDevice, submitting } from '../render/encoder.fixture.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { createTimeRecord, FRAME_WORD } from '../../diagnostic/time/record.ts'
import { openTime } from '../../diagnostic/time/window.ts'
import { fileRow } from '../../diagnostic/rowRing.ts'

/** What each running total of `tally` gained since `from`, by its word. */
const gained = (tally: Float64Array, from: Float64Array) =>
  Object.fromEntries(Object.entries(CADENCE).map(([word, at]) => [word, tally[at] - from[at]]))

test('each tick the loop reads is counted, and each it leaves out by the first cause in its order', async () => {
  const quad = await slottedQuad(4)
  const { scale } = quad.rt.views.main,
    from = scale.tally.slice()
  // Two of its images on the device: the admission leaves the tick out.
  quad.rt.run.gpuFramesInFlight = 2
  quad.tick(1, false, true)
  quad.rt.run.gpuFramesInFlight = 0
  quad.tick(2, false)
  // Left out where the pace's interval spans more refreshes than the page's cap: the pace's.
  scale.pace.interval = 5
  quad.tick(3, true)
  quad.tick(4, true)
  // The pace's interval no longer than the cap's: the cap's.
  scale.pace.interval = 1
  quad.tick(5, true)
  // An image still on the device a refresh past its due: the wait for the device to run out comes
  // first, though the cap would leave the tick out too.
  flightSent(scale.flight, 6 * HZ120)
  quad.rt.run.gpuFramesInFlight = 1
  quad.tick(7, true)
  quad.rt.run.gpuFramesInFlight = 0
  quad.tick(8, false)
  assert.deepEqual(gained(scale.tally, from), {
    ticks: 7,
    missedTicks: 0,
    drainTicks: 1,
    saturatedTicks: 1,
    paceTicks: 2,
    capTicks: 1,
    measuringTicks: 0,
    heldSubmits: 0,
    heldSubmitMs: 0,
    heldSubmitsTimed: 0,
  })
})

test('the refreshes the browser gave no tick for are counted once the refresh is known: n − 1 for a gap of n, none for a pause or a tick read twice', () => {
  const control = createScaleControl(undefined)
  for (let k = 0; k < 60; k++) control.tick(k * HZ120)
  assert.ok(Math.abs(control.refreshMs! - HZ120) < 0.01, 'the refresh measured')
  const from = control.tally.slice()
  for (const k of [60, 61, 64, 64]) control.ticked(k * HZ120)
  control.ticked(64 * HZ120 + 150)
  control.ticked(64 * HZ120 + 150 + 2 * HZ120)
  const counted = gained(control.tally, from)
  assert.deepEqual([counted.ticks, counted.missedTicks], [5, 2 + 1])
})

test('a frame that holds its submit for its slot is counted, and timed from its hold to its send while the time is read', async (t) => {
  const { rt, tick } = await slottedQuad(2)
  const time = createTimeRecord()
  Object.assign(rt.context, { time })
  const reader = openTime(time)
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { tally } = rt.views.main.scale,
    from = tally.slice()
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  now += 6.5
  tick(2, true)
  reader.close()
  const counted = gained(tally, from)
  assert.deepEqual(
    [counted.heldSubmits, counted.heldSubmitsTimed, counted.heldSubmitMs],
    [1, 1, 6.5],
    'held 6.5 ms, from where its frame would have sent it to its send at the next tick',
  )
})

test("the device's answer is timed from a main image's submit and joined to its frame's row, the clock read only while the time is", async (t) => {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const device = makerDevice('takes')
  const rt = submitting(device)
  listedTimer(rt, [])
  Object.assign(rt.views, { main: rt.views.active })
  Object.assign(device.queue, { onSubmittedWorkDone: () => Promise.resolve() })
  Object.assign(rt.run, { gpuFramesInFlight: 0 })
  Object.assign(rt.timing, { answers: createAnswers(), round: 7, timeSession: 1 })
  const time = createTimeRecord()
  Object.assign(rt.context, { time })
  submitColorCopy(rt, device, createImagePart(rt, device), 1, 1, true)
  await new Promise(setImmediate)
  assert.equal(rt.timing.answers.next, 0, 'no reader: no submit stamped')
  const reader = openTime(time)
  // The row of the frame of round 7, as its frame filed it.
  const at = fileRow(time.frames),
    rows = time.frames.rows!
  rows.fill(Number.NaN, at, at + time.frames.width)
  rows[at + FRAME_WORD.session] = 1
  rows[at + FRAME_WORD.round] = 7
  submitColorCopy(rt, device, createImagePart(rt, device), 1, 1, true)
  now = 104.25
  await new Promise(setImmediate)
  assert.equal(rows[at + FRAME_WORD.answerMs], 4.25, 'answered 4.25 ms after its submit')
  reader.close()
})
