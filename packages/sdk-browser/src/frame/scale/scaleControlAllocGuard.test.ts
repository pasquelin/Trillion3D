import test from 'node:test'
import assert from 'node:assert/strict'
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import { createScaleControl } from './scaleControl.ts'

test("ten thousand display frames of the default fraction's guard create no object", () => {
  // The default fraction of a 2880×1800 buffer, read once — the frames pass that one number —, on
  // a 120 Hz display read by a timer rounded to the millisecond; images of 40 and 41 ms, past
  // 30 a second's target: the guard steps under the fraction in the warm-up, then reads its newest
  // times at its rung at each GPU time (`newestCosts`, `judgeGuard`).
  const control = createScaleControl(undefined)
  control.fit(2880, 1800)
  const fraction = control.wanted()
  let j = 0
  const frames = grown(() => {
    control.drew(fraction, true)
    control.tick(Math.round((j * 1000) / 120), true)
    control.observe(40 + (j++ % 2), fraction, true)
  }, [control.tick, control.observe, control.drew])
  assert.ok(control.wanted() < fraction, 'the guard stepped under the fraction')
  assert.ok(frames < SAMPLES, `GPU times: ${frames} bytes over ${SAMPLES} frames`)
})
