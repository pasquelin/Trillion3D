// The rise the pace reads of its costs (`framePaceTrend.ts` `trendOf`): none on costs that hold,
// whatever their value, their count and the time between them — a slope of the sums' rounding is
// no rise —, none on a slope a spread hides, and the slope of costs that rise.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRing, push } from './framePaceWindow.ts'
import { trendOf } from './framePaceTrend.ts'

/** A ring of `count` costs filed `every` ms apart from `from` ms, the `j`-th `gpu(j)` ms: the
 *  slope it reads. */
function trendFrom(count: number, every: number, from: number, gpu: (j: number) => number) {
  const ring = createRing(),
    trend = { slope: NaN, every: 0 }
  for (let j = 0; j < count; j++) push(ring, from + j * every, gpu(j), gpu(j), 0)
  trendOf(ring, trend)
  return trend.slope
}

/** Costs as the pace files them: an opening's or a play's, at the spacings 60, 120 and 144 Hz give
 *  them, two seconds' worth or fewer. */
const COSTS = [8.4, 17.5, 22, 24.5, 31.84, 33.2, 37],
  EVERY = [2000 / 60, 3000 / 120, 4.925 * (1000 / 144), 5000 / 144, 5.5 * (1000 / 144)]

test('costs that hold read no rise, one costlier among them left out wherever it is: 33.2 ms after a 37 at 144 Hz', () => {
  const rises: string[] = []
  for (const cost of COSTS)
    for (const every of EVERY)
      for (let count = 4; count <= 60; count++)
        for (const spike of [-1, 0, count - 1]) {
          const gpu = (j: number) => (j === spike ? cost + 3.8 : cost),
            slope = trendFrom(count, every, 6541.7 - count * every, gpu)
          if (slope !== 0) rises.push(`${cost} ms, ${count} every ${every.toFixed(2)}: ${slope}`)
        }
  assert.deepEqual(rises, [], `${rises.length} rises read:\n${rises.slice(0, 8).join('\n')}`)
})

test('a slope a spread hides reads no rise, and costs that rise read their slope', () => {
  // 0.2 ms a second under a sway of 2 ms from image to image, 80 costs over two seconds: the
  // slope's standard error is near 0.4 ms a second, the slope under three of them.
  const hidden = trendFrom(80, 25, 4000, (j) => 20 + 0.0002 * 25 * j + (j % 2 ? 2 : -2))
  assert.equal(hidden, 0, `${hidden} ms a ms`)
  // 2 ms a second, no sway: read as it is.
  const rising = trendFrom(80, 25, 4000, (j) => 20 + 0.002 * 25 * j)
  assert.ok(Math.abs(rising - 0.002) < 1e-9, `${rising} ms a ms`)
})
