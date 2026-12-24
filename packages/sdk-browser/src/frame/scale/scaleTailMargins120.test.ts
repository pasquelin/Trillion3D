// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) beside the setting off, on a display of 120 Hz:
// over the hardest loads, steady, risen or fallen, whatever the headroom and the change threshold, every image it shows slower, or with
// fewer pixels at the same cadence, is listed here, a refresh later at the most, and no scale hunts (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from './scaleFit.fixture.ts'
import { gaps } from './scaleLoads.fixture.ts'

/** The gaps left, by headroom: the refreshes an image is shown and its scale, off, then on. Three kinds:
 *  - with no headroom, the setting off changes its scale hundreds of times over 2500 images for one image in eight a refresh sooner:
 *    no scale holds that cadence on the slowest frames, and the setting on settles at the next one, with more pixels;
 *  - at a wide headroom, off stands near the floor and shows part of its images a refresh sooner, for half the pixels: more than the
 *    quarter a faster cadence may cost;
 *  - at the same cadence, a scale the rise left smaller by less than the change threshold, which it holds. */
const GAPS: Record<number, string[]> = {
  0: [
    '2 % steady 24+16: 4.88 at 0.38, 5.00 at 0.47',
    '2 % steady 28+8: 4.88 at 0.41, 5.00 at 0.50',
    '2 % steady 31+3: 4.87 at 0.44, 5.00 at 0.50',
    '2 % steady 32.2+0.5: 4.58 at 0.41, 5.00 at 0.50',
    '2 % rising 24+16: 4.88 at 0.38, 5.00 at 0.47',
    '2 % rising 28+8: 4.88 at 0.41, 5.00 at 0.50',
    '2 % rising 31+3: 4.88 at 0.44, 5.00 at 0.50',
    '2 % rising 32.2+0.5: 4.58 at 0.42, 5.00 at 0.49',
    '2 % falling 31+3: 4.87 at 0.44, 5.00 at 0.50',
    '10 % steady 24+16: 4.88 at 0.38, 5.00 at 0.47',
    '10 % steady 28+8: 4.88 at 0.41, 5.00 at 0.50',
    '10 % steady 31+3: 4.87 at 0.44, 5.00 at 0.50',
    '10 % rising 24+16: 4.88 at 0.38, 5.00 at 0.48',
    '10 % rising 28+8: 4.88 at 0.41, 5.00 at 0.50',
    '10 % rising 31+3: 4.88 at 0.44, 5.00 at 0.50',
    '10 % rising 32.2+0.5: 4.61 at 0.39, 5.00 at 0.50',
    '10 % falling 31+3: 4.87 at 0.44, 5.00 at 0.50',
    '20 % steady 24+16: 4.88 at 0.38, 5.00 at 0.47',
    '20 % steady 28+8: 4.88 at 0.41, 5.00 at 0.50',
    '20 % steady 31+3: 4.87 at 0.44, 5.00 at 0.50',
    '20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42',
    '20 % rising 24+16: 4.88 at 0.38, 5.00 at 0.48',
    '20 % rising 28+8: 4.88 at 0.41, 5.00 at 0.42',
    '20 % rising 31+3: 4.88 at 0.44, 5.00 at 0.50',
    '20 % rising 32.2+0.5: 4.61 at 0.39, 5.00 at 0.42',
    '20 % falling 7+16: 3.00 at 0.50, 3.00 at 0.43',
    '20 % falling 31+3: 4.87 at 0.44, 5.00 at 0.50',
  ],
  10: [
    '20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42',
    '20 % falling 7+16: 3.00 at 0.47, 3.00 at 0.44',
    '20 % falling 10+16: 3.00 at 0.45, 3.00 at 0.40',
  ],
  20: [
    '10 % steady 28+8: 4.41 at 0.36, 5.00 at 0.50',
    '10 % rising 28+8: 4.86 at 0.35, 5.00 at 0.50',
    '20 % steady 28+8: 4.41 at 0.36, 5.00 at 0.50',
    '20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42',
    '20 % rising 28+8: 4.39 at 0.36, 5.00 at 0.42',
    '20 % falling 10+16: 3.00 at 0.42, 3.00 at 0.40',
  ],
  30: ['20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42'],
  40: [
    '10 % steady 28+8: 4.38 at 0.36, 5.00 at 0.50',
    '20 % steady 28+8: 4.38 at 0.36, 5.00 at 0.50',
    '20 % rising 7+16: 3.00 at 0.50, 3.00 at 0.43',
    '20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42',
  ],
  50: [
    '10 % rising 7+16: 3.00 at 0.48, 3.00 at 0.44',
    '20 % rising 7+16: 3.00 at 0.50, 3.00 at 0.43',
    '20 % rising 24+0.5: 4.00 at 0.50, 4.00 at 0.42',
    '20 % falling 7+16: 2.74 at 0.36, 3.00 at 0.44',
  ],
}

for (const headroom of [0, 10, 20, 30, 40, 50])
  test(`at a headroom of ${headroom} %, the setting on is slower or coarser than off on the loads listed alone`, () => {
    assert.deepEqual(gaps(HZ120, headroom), GAPS[headroom] ?? [])
  })

test('a load left by a heavier one or a lighter one: a refresh later at a wide headroom, or smaller within the threshold', () => {
  assert.deepEqual(gaps(HZ120, 10, [[18, 0.5]]), ['20 % rising 18+0.5: 3.00 at 0.50, 3.00 at 0.42'])
  assert.deepEqual(gaps(HZ120, 50, [[18, 8]]), [
    '2 % falling 18+8: 3.00 at 0.35, 4.00 at 0.50',
    '10 % falling 18+8: 3.00 at 0.35, 4.00 at 0.50',
    '20 % falling 18+8: 3.00 at 0.35, 4.00 at 0.49',
  ])
})
