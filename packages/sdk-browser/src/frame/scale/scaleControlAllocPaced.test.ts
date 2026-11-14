import test from 'node:test'
import assert from 'node:assert/strict'
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import { createScaleControl } from './scaleControl.ts'

// The pace judged a fixed scale's frames on its law with fractions passed and returned at every
// step (`../framePaceLaw.ts`), which a call the optimiser does not inline boxes: some 200 bytes a
// frame where the pace spaced a page's frames — the default fraction's at 24 a second among them.
test('ten thousand display frames of a fixed scale the pace spaces create no object', () => {
  // A fixed scale of a half, the number the page names, on a 120 Hz display read by a timer rounded
  // to the millisecond — integers, which a call passes without a box of the caller's —, its refresh
  // measured first. Then images of 37 and 38 ms, each filed: frames four refreshes apart till the
  // pace spaces them, late, then at its interval; it judges each on its law, run whole.
  const control = createScaleControl(0.5)
  let refresh = 0
  for (; refresh < 120; refresh++) control.tick(Math.round((refresh * 1000) / 120), true)
  const frames = grown(() => {
    const { pace } = control
    refresh += pace.spacing > 1 ? pace.interval : 4
    control.drew(0.5, true)
    control.tick(Math.round((refresh * 1000) / 120), true)
    control.observe(37 + (refresh % 2), 0.5, true)
  }, [control.tick, control.observe, control.drew])
  assert.ok(control.pace.spacing > 4, `the pace spaces the frames: ${control.pace.spacing}`)
  assert.ok(frames < SAMPLES, `paced frames: ${frames} bytes over ${SAMPLES} frames`)
})
