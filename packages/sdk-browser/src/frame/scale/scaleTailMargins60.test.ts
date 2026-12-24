// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 60 Hz:
// whatever the headroom and the change threshold, on a load that is steady, rose or fell, never a slower cadence, nor fewer
// pixels for nothing, nor a scale that hunts. A load over its budget by less than the threshold kept its scale and lost the cadence, and
// at a wide headroom a faster cadence was refused where the setting off showed it (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ60 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. */
const GAPS: Record<number, string[]> = {
  // Both are at the floor, whose slowest frames, 33.2 ms, pass the slowest budget, 32.3 ms: no scale is left to change, and
  // the pace alone, on another history, shows more of them late.
  20: [
    '10 % rising 28+8: 2.87 at 0.35, 2.97 at 0.35',
    '20 % rising 28+8: 2.39 at 0.36, 2.97 at 0.35',
  ],
  // The floor's slowest frames, 15.5 ms, leave 60 images a second 0.1 ms free, under the 5 % a cadence is taken with: off shows
  // three images in seven at 60 a second and the others at 30, the setting a steady 30 at full scale.
  50: ['20 % falling 7+16: 1.58 at 0.36, 2.00 at 0.50'],
}

test('at a wide headroom, the pixels a rise took are not always given back at the slowest cadence', () => {
  // The setting off's own fit, steering at the slowest cadence, holds the scale the rise left: it asks for no more pixels where the
  // fixed part alone passes its target, 18 ms at 40 % and 15 ms at 50 %.
  assert.deepEqual(gaps(HZ60, 40, [[18, 8]]), ['2 % rising 18+8: 2.00 at 0.50, 2.00 at 0.35'])
  assert.deepEqual(gaps(HZ60, 50, [[24, 3]]), ['20 % rising 24+3: 2.00 at 0.50, 2.00 at 0.35'])
})

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting is no slower than off`, () => {
    assert.deepEqual(gaps(HZ60, headroom), GAPS[headroom] ?? [])
  })
