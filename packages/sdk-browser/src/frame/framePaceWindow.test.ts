// The rise the pace reads of its costs (`framePaceTrend.ts` `trendOf`): none on costs that hold,
// whatever their value, their count and the time between them — a slope of the sums' rounding is
// no rise —, none on a slope a spread hides, the slope of costs that rise, and the slope of a rise
// that begins after costs that held, read from where it began.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRing, push, slide } from './framePaceWindow.ts'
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

test('a drift that begins at its steepest after costs that held reads its slope from its sixth cost on, within 20 %: 20 ms drifting ±20 % over 20 s, a cost filed every 25 ms', () => {
  // The pace grid's drift at 120 Hz, begun between two costs after two seconds of costs that held:
  // the line through the window, most of it before the rise, reads its slope some ten times low.
  const ring = createRing(),
    trend = { slope: 0, every: 0 },
    begins = 2010,
    turn = (at: number) => (2 * Math.PI * Math.max(0, at - begins)) / 20000,
    misread: string[] = []
  for (let at = 0; at <= begins + 1000; at += 25) {
    const cost = 20 * (1 + 0.2 * Math.sin(turn(at)))
    push(ring, at, cost, cost, 0)
    slide(ring, at)
    trendOf(ring, trend)
    const risen = Math.ceil((at - begins) / 25),
      slope = ((20 * 0.2 * 2 * Math.PI) / 20000) * Math.cos(turn(at))
    if (risen <= 0 ? trend.slope !== 0 : risen >= 6 && Math.abs(trend.slope / slope - 1) > 0.2)
      misread.push(`${risen} costs into the rise: ${trend.slope} ms a ms for ${slope}`)
  }
  assert.deepEqual(misread, [], misread.slice(0, 8).join('\n'))
})
