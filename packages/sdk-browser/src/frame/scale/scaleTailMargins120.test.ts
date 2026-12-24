// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 120 Hz:
// whatever the headroom and the change threshold, on a load that is steady, rose or fell, never a slower cadence, nor fewer
// pixels for nothing, nor a scale that hunts. A load over its budget by less than the threshold kept its scale and lost the cadence, and
// at a wide headroom a faster cadence was refused where the setting off showed it (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. */
const GAPS: Record<number, string[]> = {
  0: [
    // The setting off changes the scale of these loads without end, some 640 times in 2500 images, 120 for 32.2+0.5: at the
    // slowest cadence the setting on leaves the scale to it, on the history a faster cadence left. No scale holds that cadence on
    // the slowest frames.
    '2 % rising 31+3: 4.88 at 0.44, 5.00 at 0.44',
    '2 % rising 32.2+0.5: 4.58 at 0.42, 5.00 at 0.40',
    '10 % rising 31+3: 4.88 at 0.44, 5.00 at 0.44',
    '10 % rising 32.2+0.5: 4.61 at 0.39, 5.00 at 0.35',
    '20 % rising 31+3: 4.88 at 0.44, 5.00 at 0.44',
    '20 % rising 32.2+0.5: 4.61 at 0.39, 5.00 at 0.35',
    // 24+0.5: the scale stays where the heavy load left it, as off at other headrooms: the threshold holds it, at the same cadence.
    '20 % falling 24+0.5: 4.00 at 0.50, 4.00 at 0.35',
    '20 % falling 31+3: 4.87 at 0.44, 5.00 at 0.44',
  ],
  // Both are at the floor, whose slowest frames, 33.2 ms, pass the slowest budget, 32.3 ms: no scale is left to change, and
  // the pace alone, on another history, shows more of them late.
  20: ['20 % rising 28+8: 4.39 at 0.36, 4.97 at 0.35'],
  // The setting off's own fit, steering at the slowest cadence, holds the scale the rise left, as it does by itself on a load that fell.
  50: ['20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.36'],
}

test('a load almost all fixed tries a faster cadence again while its cost model forgets that part', () => {
  // Three lowerings in 2500 images, 21 s: at one scale the model cannot tell the fixed part, so 60 images a second is tried, and refused.
  const tried = ['2 % rising 18+0.5: 3.00 at 0.50, 3.00 at 0.49']
  for (const headroom of [0, 10, 20, 30])
    assert.deepEqual(gaps(HZ120, headroom, [[18, 0.5]]), tried)
  assert.deepEqual(gaps(HZ120, 40, [[18, 0.5]]), [
    ...tried,
    '2 % falling 18+0.5: 3.00 at 0.50, 3.00 at 0.47',
  ])
})

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting is no slower than off`, () => {
    assert.deepEqual(gaps(HZ120, headroom), GAPS[headroom] ?? [])
  })
