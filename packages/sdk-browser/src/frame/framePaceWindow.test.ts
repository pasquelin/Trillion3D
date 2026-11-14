// The rise the pace reads of its costs (`framePaceTrend.ts` `trendOf`): none on costs that hold,
// whatever their value, their count and the time between them — a slope of the sums' rounding is
// no rise —, none about one costlier or one cheaper among them, no fall where they step down,
// none on a slope a spread hides, the slope of costs that rise, the slope of a rise that begins
// after costs that held, read from where it began, no such slope at a step, and a fall where they
// fall. And one cheaper cost among costs that hold moves nothing the pace reads of them
// (`framePaceWindow.ts` `measure`, `errorOf`): their mean, their noise, their trend.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRing,
  errorOf,
  measure,
  push,
  slide,
  type Reading,
  type Ring,
} from './framePaceWindow.ts'
import { trendOf } from './framePaceTrend.ts'

/** A cost filed into `ring` at `at` ms: its work `work`, its GPU time `gpu`, its CPU time `cpu`. */
const file = (ring: Ring, at: number, work: number, gpu: number, cpu = 0) =>
  push(ring, { at, work, gpu, cpu })

/** A ring of `count` costs filed `every` ms apart from `from` ms, the `j`-th `gpu(j)` ms: the rise
 *  it reads. */
function trendFrom(count: number, every: number, from: number, gpu: (j: number) => number) {
  const ring = createRing(),
    trend = { slope: NaN, falls: false, every: 0 }
  for (let j = 0; j < count; j++) file(ring, from + j * every, gpu(j), gpu(j), 0)
  trendOf(ring, trend)
  return trend
}

/** Costs as the pace files them: an opening's or a play's, at the spacings 60, 120 and 144 Hz give
 *  them, two seconds' worth or fewer. */
const COSTS = [8.4, 17.5, 22, 24.5, 31.84, 33.2, 37],
  EVERY = [2000 / 60, 3000 / 120, 4.925 * (1000 / 144), 5000 / 144, 5.5 * (1000 / 144)]

test('costs that hold read no rise nor fall, one costlier among them left out wherever it is: 33.2 ms after a 37 at 144 Hz', () => {
  const rises: string[] = []
  for (const cost of COSTS)
    for (const every of EVERY)
      for (let count = 4; count <= 60; count++)
        for (const spike of [-1, 0, count - 1]) {
          const gpu = (j: number) => (j === spike ? cost + 3.8 : cost),
            { slope, falls } = trendFrom(count, every, 6541.7 - count * every, gpu)
          if (slope !== 0 || falls)
            rises.push(`${cost} ms, ${count} every ${every.toFixed(2)}: ${slope}, falls ${falls}`)
        }
  assert.deepEqual(rises, [], `${rises.length} rises read:\n${rises.slice(0, 8).join('\n')}`)
})

test('costs that hold read no rise nor fall about one cheaper among them, wherever it is: a dip of 3.8 ms, the costs after it as before', () => {
  // One frame cheaper than the others, as one spike is costlier: the costs that follow it, back
  // at their level, read as a rise from it where it is kept (60 Hz, 43 ms, one of 40).
  const read: string[] = []
  for (const cost of COSTS)
    for (const every of EVERY)
      for (let count = 4; count <= 60; count++)
        for (const dip of [0, count >> 1, count - 1]) {
          const gpu = (j: number) => (j === dip ? cost - 3.8 : cost),
            { slope, falls } = trendFrom(count, every, 6541.7 - count * every, gpu)
          if (slope !== 0 || falls)
            read.push(`${cost} ms, ${count} every ${every.toFixed(2)}: ${slope}, falls ${falls}`)
        }
  assert.deepEqual(read, [], `${read.length} trends read:\n${read.slice(0, 8).join('\n')}`)
})

test('costs that step down read no fall while the step is in the window: 37 ms to 31.84, a cost filed every 25 ms', () => {
  // An opening's costs, then the play's, lower: two levels, each held — the cost holds at the new
  // one, no drift, whose turn to an earlier delay the pace would hold back (`framePace.ts` `turned`).
  const ring = createRing(),
    trend = { slope: 0, falls: false, every: 0 },
    read: string[] = []
  for (let at = 0; at <= 5000; at += 25) {
    const cost = at < 2010 ? 37 : 31.84
    file(ring, at, cost, cost, 0)
    slide(ring)
    trendOf(ring, trend)
    if (trend.slope !== 0 || trend.falls)
      read.push(`${at} ms: ${trend.slope}, falls ${trend.falls}`)
  }
  assert.deepEqual(read, [], read.slice(0, 8).join('\n'))
})

test('a slope a spread hides reads no rise, and costs that rise read their slope', () => {
  // 0.2 ms a second under a sway of 2 ms from image to image, 80 costs over two seconds: the
  // slope's standard error is near 0.4 ms a second, the slope under three of them.
  const hidden = trendFrom(80, 25, 4000, (j) => 20 + 0.0002 * 25 * j + (j % 2 ? 2 : -2)).slope
  assert.equal(hidden, 0, `${hidden} ms a ms`)
  // 2 ms a second, no sway: read as it is.
  const rising = trendFrom(80, 25, 4000, (j) => 20 + 0.002 * 25 * j).slope
  assert.ok(Math.abs(rising - 0.002) < 1e-9, `${rising} ms a ms`)
})

test('costs that fall after costs that held read a fall from its sixth cost on, and never a rise: 24 ms falling a millisecond a second, a cost filed every 25 ms', () => {
  // The fall of framePaceDwell's 'a cost that falls never turns the delay later', begun between two
  // costs after two seconds that held: no turn to a later delay is taken while it is read.
  const ring = createRing(),
    trend = { slope: 0, falls: false, every: 0 },
    misread: string[] = []
  for (let at = 0; at <= 4000; at += 25) {
    const cost = 24 - Math.max(0, at - 2010) / 1000
    file(ring, at, cost, cost, 0)
    slide(ring)
    trendOf(ring, trend)
    const fallen = Math.ceil((at - 2010) / 25),
      wrong = trend.slope !== 0 || (fallen <= 0 ? trend.falls : fallen >= 6 && !trend.falls)
    if (wrong) misread.push(`${fallen} costs into the fall: ${trend.slope}, falls ${trend.falls}`)
  }
  assert.deepEqual(misread, [], misread.slice(0, 8).join('\n'))
})

test('a drift that begins at its steepest after costs that held reads its slope from its sixth cost on, within 20 %: 20 ms drifting ±20 % over 20 s, a cost filed every 25 ms', () => {
  // The pace grid's drift at 120 Hz, begun between two costs after two seconds of costs that held:
  // the line through the window, most of it before the rise, reads its slope some ten times low.
  const ring = createRing(),
    trend = { slope: 0, falls: false, every: 0 },
    begins = 2010,
    turn = (at: number) => (2 * Math.PI * Math.max(0, at - begins)) / 20000,
    misread: string[] = []
  for (let at = 0; at <= begins + 1000; at += 25) {
    const cost = 20 * (1 + 0.2 * Math.sin(turn(at)))
    file(ring, at, cost, cost, 0)
    slide(ring)
    trendOf(ring, trend)
    const risen = Math.ceil((at - begins) / 25),
      slope = ((20 * 0.2 * 2 * Math.PI) / 20000) * Math.cos(turn(at))
    if (risen <= 0 ? trend.slope !== 0 : risen >= 6 && Math.abs(trend.slope / slope - 1) > 0.2)
      misread.push(`${risen} costs into the rise: ${trend.slope} ms a ms for ${slope}`)
  }
  assert.deepEqual(misread, [], misread.slice(0, 8).join('\n'))
})

test('a step after costs that held reads no rise steeper than the step over half the window: 22 ms to 26, a pair of costs filed every 240 ms', () => {
  // One image in twelve and the next timed at 120 Hz. The newest of the step's first two costs is
  // left out as the costliest: a line from the costs before the step through the other would read
  // it a rise of 16 ms a second, which the costs to come would carry the 240 ms to the next pair.
  const ring = createRing(),
    trend = { slope: 0, falls: false, every: 0 },
    steep: string[] = []
  for (let pair = 0; pair * 240 <= 3000; pair++)
    for (const at of [pair * 240, pair * 240 + 20]) {
      const cost = at < 2000 ? 22 : 26
      file(ring, at, cost, cost, 0)
      slide(ring)
      trendOf(ring, trend)
      if (trend.slope > 4 / 1000) steep.push(`${at} ms: ${trend.slope} ms a ms`)
    }
  assert.deepEqual(steep, [], steep.join('\n'))
})

test('one cheaper cost among costs that hold moves neither their mean, nor their noise, nor their trend, wherever it is: 40 ms once among 43 at 60 Hz', () => {
  // The pace grid's "60 Hz 43 ms spike 40": the dip read 42.93 ms, a noise of 0.2 ms and, as the
  // costs came back from it, a rise — the held schedule at delay 4 refused for 3.08 refreshes.
  const moved: string[] = [],
    reading: Reading = {
      work: 0,
      gpuMean: 0,
      gpu: 0,
      cpuMean: 0,
      cpu: 0,
      gpuAt: 0,
      gpuHighAt: 0,
      untimed: Number.NaN,
    },
    trend = { slope: 0, falls: false, every: 0 },
    error = { error: Number.NaN }
  for (let count = 5; count <= 48; count++)
    for (let dip = 0; dip < count; dip++) {
      const ring = createRing(),
        cost = (j: number) => (j === dip ? 40 : 43)
      for (let j = 0; j < count; j++) file(ring, j * 50, cost(j), cost(j))
      measure(ring, 0, reading)
      trendOf(ring, trend)
      errorOf(ring, error)
      const read = `mean ${reading.gpuMean}, work ${reading.work}, noise ${error.error}`
      if (read !== 'mean 43, work 43, noise 0' || trend.slope !== 0 || trend.falls)
        moved.push(`${count} costs, the ${dip}-th 40: ${read}, ${trend.slope}, ${trend.falls}`)
    }
  assert.deepEqual(moved, [], `${moved.length} moved:\n${moved.slice(0, 8).join('\n')}`)
})
