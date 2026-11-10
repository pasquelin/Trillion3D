// The loop's automatic frame pace (`framePace.ts`) on a fake 120 Hz display (`cadence.fixture.ts`):
// a scene the device cannot draw on every refresh is begun and shown on an even cadence of whole
// refreshes, never two images begun a refresh apart and shown three apart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { HISTORY } from './scale/scaleTargets.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { intervals, run } from './cadence.fixture.ts'

/** The set of the intervals, in refreshes, between the images of `times`. */
const cadence = (times: number[]) => new Set(intervals(times))

test('a scene the GPU draws in 22 ms at 120 Hz is begun and shown on every third refresh', () => {
  const control = createScaleControl(undefined)
  // The pace judges two seconds of frames: settled within three.
  const settled = run(control, 3, () => 22)
  const steady = run(control, 2, () => 22, settled.at)
  assert.deepEqual(cadence(steady.begun), new Set([3]), 'each image draws three refreshes on')
  assert.deepEqual(cadence(steady.shown), new Set([3]), 'and is shown three refreshes on')
})

test('a scene drawn within a refresh is drawn on every refresh', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 5)
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at).shown), new Set([1]))
})

test('a frame a hair under three refreshes is paced at four: it is given a margin to be on time', () => {
  const control = createScaleControl(undefined)
  const settled = run(control, 3, () => 24.5)
  assert.deepEqual(cadence(run(control, 2, () => 24.5, settled.at).begun), new Set([4]))
})

test('a main thread that holds each frame two refreshes or so is paced as a slow GPU would be', () => {
  const control = createScaleControl(undefined)
  // 15 then 18 ms of script a frame, 5 of GPU: the frames would begin two and three refreshes apart.
  let frames = 0
  const cpu = () => (frames++ % 2 ? 18 : 15)
  const settled = run(control, 6, () => 5, undefined, { cpu })
  assert.deepEqual(cadence(run(control, 2, () => 5, settled.at, { cpu }).begun), new Set([3]))
})

test('the pace slows as the cost rises and comes back as it falls', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 3, () => 5)
  at = run(control, 3, () => 30, at).at
  const slow = run(control, 2, () => 30, at)
  assert.deepEqual(cadence(slow.begun), new Set([4]), '30 ms: every fourth refresh')
  at = run(control, 3, () => 5, slow.at).at
  assert.deepEqual(cadence(run(control, 2, () => 5, at).begun), new Set([1]), 'back at every one')
})

test("a page's frame cap stays the floor: frames on time under it leave the pace at every refresh", () => {
  // 30 a second at 120 Hz: every fourth refresh. Its frames are on time and slow nothing.
  const capped = createScaleControl(undefined, 30)
  const settled = run(capped, 3, () => 5)
  assert.deepEqual(cadence(run(capped, 2, () => 5, settled.at).begun), new Set([4]))
  // A cost past the cap's interval paces past it.
  const over = createScaleControl(undefined, 30)
  const slowed = run(over, 3, () => 40)
  assert.deepEqual(cadence(run(over, 2, () => 40, slowed.at).begun), new Set([5]))
})

test('a scale the dynamic resolution can still lower is fitted to the refresh, never paced', () => {
  const control = createScaleControl('auto')
  // 10 ms at the scale's least: paced at two refreshes. Then a scene the resolution fits above its
  // least, a little under a refresh — a cost the pace, judging it alone, would hold at two.
  const heavy = run(control, 4, (_, s) => 40 * s * s, undefined, { steer: true })
  assert.equal(control.wanted(), control.bounds.min)
  assert.deepEqual(cadence(heavy.begun.slice(-30)), new Set([2]), 'paced at the least scale')
  const later = run(control, 4, (_, s) => 20 * s * s, heavy.at, { steer: true })
  const steady = run(control, 2, (_, s) => 20 * s * s, later.at, { steer: true })
  assert.ok(control.wanted() > control.bounds.min, `${control.wanted()}`)
  assert.deepEqual(cadence(steady.begun), new Set([1]))
})

test('a GPU timer gone silent puts the pace back at every refresh', () => {
  const control = createScaleControl(undefined)
  const paced = run(control, 3, () => 22)
  // No GPU time read for `HISTORY` images: the timer is none (`tickScale`).
  let { at } = paced
  for (let k = 0; k < HISTORY + 2; k++) {
    control.tick((at.refresh + 3 * k) * HZ120, true)
    control.drew(1, false)
  }
  at = { refresh: at.refresh + 3 * (HISTORY + 2), free: 0 }
  // The device's own admission alone paces it again: two images queued, then one a refresh on.
  const free = run(control, 1, () => 22, at)
  assert.ok(cadence(free.begun).has(2), [...cadence(free.begun)].join(' '))
})

test('the pace wants the GPU times of the images while a frame comes late or it paces, else none', () => {
  const control = createScaleControl(undefined)
  let { at } = run(control, 1, () => 5)
  assert.equal(control.pacing, false, 'on time at every refresh: nothing to time')
  at = run(control, 0.5, () => 22, at).at
  assert.equal(control.pacing, true, 'late frames')
  at = run(control, 3, () => 22, at).at
  assert.equal(control.pacing, true, 'paced')
  run(control, 5, () => 5, at)
  assert.equal(control.pacing, false, 'back on time')
})
