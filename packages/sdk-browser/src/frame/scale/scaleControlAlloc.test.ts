import test from 'node:test'
import assert from 'node:assert/strict'
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import { createScaleControl } from './scaleControl.ts'
import { FRACTION, guardedControl } from './scaleTail.fixture.ts'
import { createRefreshClock } from '../refreshClock.ts'

test('ten thousand display frames create no object: the refresh clock and the control', () => {
  // A 120 Hz display read by a timer rounded to the millisecond — integers, which a call passes
  // without a box of the caller's —, a frame now and then two refreshes long.
  const at = (i: number) => Math.round(((i + Math.floor(i / 7)) * 1000) / 120)
  const clock = createRefreshClock(1000 / 60)
  let i = 0
  const clocked = grown(() => clock.tick(at(i++)), [clock.tick])
  assert.ok(clocked < SAMPLES, `the clock: ${clocked} bytes over ${SAMPLES} frames`)
  // A frame as the engine runs it: drawn at the control's scale, the display's frame, the GPU
  // time of an image and of its cut and raster, the cut's edge scale fitted beside the render
  // scale. Light images on time: the scales stay whole, so the page boxes no scale either.
  const timed = createScaleControl('auto')
  timed.edge.ask(10, 30)
  let j = 0
  const frames = grown(() => {
    timed.drew(1, true)
    timed.tick(Math.round((j * 1000) / 120), true)
    timed.observe(3 + (j++ % 2), 1, true, 2 + (j % 2))
  }, [timed.tick, timed.observe, timed.drew, clock.tick])
  assert.deepEqual([timed.wanted(), timed.edge.now], [1, 1])
  assert.ok(frames < SAMPLES, `GPU times: ${frames} bytes over ${SAMPLES} frames`)
})

test('the guard on its slowest frames creates nothing: a frame boxes no number the setting off does not', () => {
  /** The bytes a frame of a steady load of `ms` at the control's scale, the setting `on` or not. */
  const frame = (on: boolean, ms: number) => {
    const control = guardedControl()
    control.rules.dynamicResolutionFasterCadence = on
    let j = 0
    const step = () => {
      control.drew(FRACTION, true)
      control.tick(Math.round((j * 1000) / 120), true)
      control.observe(ms + (j++ % 2), FRACTION, true)
    }
    for (let i = 0; i < 2000; i++) step()
    return grown(step, [control.tick, control.observe, control.drew]) / SAMPLES
  }
  for (const ms of [3, 14, 24]) {
    const off = frame(false, ms),
      on = frame(true, ms)
    // The cadence judged once in 128 images boxes a few, half a number a frame at most.
    assert.ok(on < off + 8, `${ms} ms: ${on} bytes a frame on, ${off} off`)
  }
})
