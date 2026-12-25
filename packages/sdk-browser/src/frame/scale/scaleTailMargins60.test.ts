// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 60 Hz:
// over the hardest loads, steady, risen or fallen, whatever the headroom and the change threshold, every image it shows slower, or with
// fewer pixels at the same cadence, is listed here, a refresh later at the most, and no scale hunts (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ60 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. Three kinds:
 *  - a load on the edge of a budget: the scale of the setting off, with a try more, or a tail either side of the budget;
 *  - a load that fell while a faster cadence was tried, at a wide change threshold: a rise under it is not made;
 *  - a wide headroom, where the setting off ends at another scale by the loads it has seen, half the pixels or all of them. */
const GAPS: Record<number, string[]> = {
  20: ['20 % falling 7+16: 2.00 at 0.45, 1.95 at 0.44'],
}

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting on is slower or coarser than off on the loads listed alone`, () => {
    assert.deepEqual(gaps(HZ60, headroom), GAPS[headroom] ?? [])
  })

test('a load left by a heavier one or a lighter one is shown as fast, with as many pixels', () => {
  assert.deepEqual(gaps(HZ60, 40, [[18, 8]]), [])
  assert.deepEqual(gaps(HZ60, 50, [[24, 3]]), [])
})
