// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 60 Hz:
// over the hardest loads, steady, risen or fallen, whatever the headroom and the change threshold, every image it shows slower, or with
// fewer pixels at the same cadence, is listed here, a refresh later at the most, and no scale hunts (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ60 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. Three kinds:
 *  - with no headroom, the setting off changes its scale hundreds of times over 2500 images for one image in eight a refresh sooner:
 *    no scale holds that cadence on the slowest frames, and the setting on settles at the next one, with more pixels;
 *  - at a wide headroom, off stands near the floor and shows part of its images a refresh sooner, for half the pixels: more than the
 *    quarter a faster cadence may cost;
 *  - at the same cadence, a scale the rise left smaller by less than the change threshold, which it holds. */
const GAPS: Record<number, string[]> = {
  0: [
    '2 % steady 24+16: 2.88 at 0.38, 3.00 at 0.50',
    '2 % steady 28+8: 2.88 at 0.41, 3.00 at 0.50',
    '2 % steady 31+3: 2.87 at 0.44, 3.00 at 0.50',
    '2 % steady 32.2+0.5: 2.58 at 0.41, 3.00 at 0.50',
    '2 % rising 24+16: 2.88 at 0.38, 3.00 at 0.50',
    '2 % rising 28+8: 2.88 at 0.41, 3.00 at 0.50',
    '2 % rising 31+3: 2.88 at 0.44, 3.00 at 0.50',
    '2 % rising 32.2+0.5: 2.58 at 0.42, 3.00 at 0.50',
    '10 % steady 24+16: 2.88 at 0.38, 3.00 at 0.50',
    '10 % steady 28+8: 2.88 at 0.41, 3.00 at 0.50',
    '10 % steady 31+3: 2.87 at 0.44, 3.00 at 0.50',
    '10 % steady 32.2+0.5: 2.90 at 0.36, 3.00 at 0.50',
    '10 % rising 24+16: 2.88 at 0.38, 3.00 at 0.50',
    '10 % rising 28+8: 2.88 at 0.41, 3.00 at 0.50',
    '10 % rising 31+3: 2.88 at 0.44, 3.00 at 0.50',
    '10 % rising 32.2+0.5: 2.61 at 0.39, 3.00 at 0.50',
    '10 % falling 10+16: 2.00 at 0.50, 2.00 at 0.46',
    '20 % steady 24+16: 2.88 at 0.38, 3.00 at 0.50',
    '20 % steady 28+8: 2.88 at 0.41, 3.00 at 0.50',
    '20 % steady 31+3: 2.87 at 0.44, 3.00 at 0.50',
    '20 % steady 32.2+0.5: 2.90 at 0.36, 3.00 at 0.50',
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
    '20 % rising 24+16: 2.88 at 0.38, 3.00 at 0.43',
    '20 % rising 28+8: 2.88 at 0.41, 3.00 at 0.43',
    '20 % rising 31+3: 2.88 at 0.44, 3.00 at 0.50',
    '20 % rising 32.2+0.5: 2.61 at 0.39, 3.00 at 0.42',
    '20 % falling 10+16: 2.00 at 0.47, 2.00 at 0.43',
  ],
  10: [
    '10 % falling 10+16: 2.00 at 0.50, 2.00 at 0.46',
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
  ],
  20: [
    '10 % rising 28+8: 2.87 at 0.35, 3.00 at 0.50',
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
    '20 % rising 28+8: 2.39 at 0.36, 3.00 at 0.43',
  ],
  30: [
    '2 % steady 24+16: 2.39 at 0.35, 3.00 at 0.50',
    '10 % steady 24+16: 2.40 at 0.36, 3.00 at 0.50',
    '20 % steady 24+16: 2.40 at 0.36, 3.00 at 0.50',
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
  ],
  40: [
    '10 % steady 28+8: 2.38 at 0.35, 3.00 at 0.50',
    '20 % steady 28+8: 2.38 at 0.35, 3.00 at 0.50',
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
  ],
  50: [
    '20 % rising 24+0.5: 2.00 at 0.50, 2.00 at 0.44',
    '20 % falling 7+16: 1.58 at 0.36, 2.00 at 0.50',
  ],
}

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting on is slower or coarser than off on the loads listed alone`, () => {
    assert.deepEqual(gaps(HZ60, headroom), GAPS[headroom] ?? [])
  })

test('a load left by a heavier one or a lighter one: a refresh later at a wide headroom, or smaller within the threshold', () => {
  assert.deepEqual(gaps(HZ60, 40, [[18, 8]]), ['20 % rising 18+8: 2.00 at 0.50, 2.00 at 0.46'])
  assert.deepEqual(gaps(HZ60, 50, [[24, 3]]), ['20 % rising 24+3: 2.00 at 0.50, 2.00 at 0.42'])
})
