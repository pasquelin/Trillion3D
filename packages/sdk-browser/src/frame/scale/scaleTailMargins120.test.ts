// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 120 Hz:
// over the hardest loads, steady, risen or fallen, whatever the headroom and the change threshold, every image it shows slower, or with
// fewer pixels at the same cadence, is listed here, a refresh later at the most, and no scale hunts (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. Two kinds:
 *  - a load that fell while a faster cadence was tried, at a wide change threshold: a rise under it is not made;
 *  - a wide headroom, where the setting off ends at another scale by the loads it has seen, half the pixels or all of them. */
const GAPS: Record<number, string[]> = {
  10: [
    '10 % falling 24+0.5: 4.00 at 0.50, 4.00 at 0.47',
    '20 % falling 10+16: 3.00 at 0.45, 3.00 at 0.36',
  ],
  20: [
    '20 % falling 7+16: 3.00 at 0.45, 3.00 at 0.42',
    '20 % falling 10+16: 3.00 at 0.42, 3.00 at 0.35',
  ],
  50: [
    '10 % rising 18+16: 4.10 at 0.46, 4.38 at 0.47',
    '20 % rising 18+16: 4.10 at 0.46, 4.34 at 0.47',
    '20 % falling 7+16: 2.74 at 0.36, 3.00 at 0.50',
  ],
}

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting on is slower or coarser than off on the loads listed alone`, () => {
    assert.deepEqual(gaps(HZ120, headroom), GAPS[headroom] ?? [])
  })

test('a load left by a heavier one or a lighter one: a refresh later at a wide headroom alone', () => {
  assert.deepEqual(gaps(HZ120, 10, [[18, 0.5]]), [])
  assert.deepEqual(gaps(HZ120, 50, [[18, 8]]), [
    '2 % falling 18+8: 3.00 at 0.35, 4.00 at 0.50',
    '10 % falling 18+8: 3.00 at 0.35, 4.00 at 0.50',
  ])
})
