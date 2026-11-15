// The pace's law over a run of frames queued on one another (`framePaceLaw.ts` `spareOf`), on a
// fake display whose device runs each image's present at its slot as a submit of its own
// (`cadence.fixture.ts` `present`): every image of a cycle shown at the schedule's one delay, the
// last of a run of short intervals as the first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { delaysOf, imagesPerSecond, intervals, run } from './cadence.fixture.ts'

/** A present's own GPU time, ms: the display colour copied onto the canvas. */
const PRESENT = 0.25

/** `gpu` played behind `cpu` for nine seconds at `hz`, each present `PRESENT` ms on the device: what
 *  the frames begun from six seconds on show. */
function played(hz: number, gpu: (k: number) => number, cpu: (k: number) => number) {
  const period = 1000 / hz,
    ran = run(createScaleControl(undefined), 9, gpu, undefined, { period, cpu, present: PRESENT })
  const from = ran.begun.findIndex((when) => when >= 6000),
    begun = ran.begun.slice(from),
    shown = ran.shown.slice(from)
  return {
    delays: [...new Set(delaysOf({ begun, shown }, period))],
    rate: imagesPerSecond(begun),
    even: intervals(shown, period).join() === intervals(begun, period).join(),
  }
}

test('a run of one-refresh intervals owes every image’s present: 8.4 ms behind 6 ms of script at 120 Hz, each image two on', () => {
  // Spaced by the cycle's mean, 1.13 refreshes, seven one-refresh intervals in a row put 8.65 ms of
  // work and present in each 8.33-ms refresh, and the eighth image ends 0.2 ms past its slot, a
  // refresh late. Its runs held to six, 8/7 refreshes: 105 a second, where its cost allows 106.4.
  const shown = played(
    120,
    () => 8.4,
    () => 6,
  )
  assert.deepEqual(shown.delays, [2], shown.delays.join(' '))
  assert.ok(Math.abs(shown.rate - 105) < 1, `${shown.rate} a second`)
  assert.ok(shown.even, 'shown as begun')
})

test('a cost of 60 ms swaying 5 % from image to image at 60 Hz shows every image at one delay', () => {
  // 57 to 63 ms, the images' turns of the golden ratio: a frame after a short interval holding its
  // submit, 3.67 refreshes apart.
  let images = 0
  const gpu = () => 60 * (1 + 0.05 * (2 * ((images++ * 0.618034) % 1) - 1))
  const shown = played(60, gpu, () => 0)
  assert.equal(shown.delays.length, 1, shown.delays.join(' '))
  assert.ok(shown.rate >= 0.95 * (1000 / 61), `${shown.rate} a second`)
})
