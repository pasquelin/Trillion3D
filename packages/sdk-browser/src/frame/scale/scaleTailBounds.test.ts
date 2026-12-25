// What holds the guard on its slowest frames (`scaleTail.ts`) beside the GPU times: the throttling's most, the display's frame cap and
// a wide headroom. The guard passed a page's throttling, lowered the image for a cadence the cap never shows, and at a headroom of 50 %
// never gave the scale back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { simulate } from './scaleFit.fixture.ts'
import {
  FLOOR,
  FRACTION,
  guardedControl,
  guardRun,
  guardWindow,
  series,
} from './scaleTail.fixture.ts'

test('the page’s throttling holds the guard: a cheap scene never draws past it', () => {
  const w = guardWindow()
  w.rules.dynamicResolutionThrottlingMaxPercent = 40
  w.s = 0.4
  const { scales } = guardRun(w, series(3, 4), 1200)
  assert.equal(maxOf(scales), 0.4)
  assert.equal(w.aim.tail, 1, 'the fastest cadence, within it')
})

test('under a frame cap of 24 images a second, a tail within the cap’s interval lowers nothing', () => {
  const w = guardWindow()
  // 24 a second at 120 Hz: five refreshes, 41.7 ms, over 30 a second's four.
  const { aims, scales } = guardRun(w, series(30, 35), 1200, 5)
  assert.equal(aims.at(-1), 5)
  assert.equal(scales.at(-1), FRACTION)
})

test('a cap set while the guard aims faster holds the aim at once, and lifted gives it back', () => {
  const w = guardWindow()
  guardRun(w, series(4, 5), 400)
  assert.equal(w.aim.tail, 1)
  guardRun(w, series(4, 5), 2, 5)
  assert.equal(w.aim.tail, 5)
  guardRun(w, series(4, 5), 900)
  assert.equal(w.aim.tail, 1)
})

test('a memory cap on the targets lowers what a cadence is judged on: 120 images a second held within it are aimed at', () => {
  const w = guardWindow()
  w.s = w.max = 0.4
  // 6.2 ms at the capped scale, within a refresh; 9.7 at the engine's fraction, over it.
  const { scales } = guardRun(w, (s) => 38.75 * s * s, 1200)
  assert.equal(w.aim.tail, 1)
  assert.ok(scales.every((s) => s === 0.4))
})

test('with a headroom of 50 %, the scale a heavy moment lowered is given back once it is over', () => {
  const control = guardedControl(),
    clock = { now: 0, frame: 0 }
  control.rules.dynamicResolutionFasterCadence = true
  control.rules.dynamicResolutionHeadroomPercent = 50
  simulate(control, 600, { gpu: series(38, 44) }, clock)
  assert.ok(control.wanted() < FLOOR * 1.05, `lowered: ${control.wanted()}`)
  simulate(control, 3000, { gpu: series(0.4, 0.5) }, clock)
  assert.ok(control.wanted() > 0.99 * FRACTION, `${control.wanted()} of ${FRACTION}`)
})

test('the headroom tells how low a faster cadence may draw: 40 images a second refused with none, taken at 50 %', () => {
  for (const [headroom, refreshes] of [
    [0, 4],
    [50, 3],
  ] as const) {
    const control = guardedControl()
    control.rules.dynamicResolutionFasterCadence = true
    control.rules.dynamicResolutionHeadroomPercent = headroom
    // 22.8 ms at 0.40 of the display: under a quarter fewer pixels than the 0.48 drawn with no headroom, not than the 0.35 at 50 %.
    const { shown } = simulate(control, 1500, { gpu: (s) => 1 + 136 * s * s })
    assert.equal(shown.at(-1), refreshes, `headroom ${headroom}, at ${control.wanted()}`)
  }
})
