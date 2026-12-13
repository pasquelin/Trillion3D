// The rise the pace reads of its costs (`framePaceTrend.ts` `trendOf`): none on costs that hold,
// whatever their value, their count and the time between them — a slope of the sums' rounding is
// no rise —, none about one costlier or one cheaper among them, a step where they step down,
// none on a slope a spread hides, the slope of costs that rise, the slope of a rise that begins
// after costs that held, read from where it began, no such slope at a step, and a fall where they
// fall, a sway no step at all; the noise of costs that drift read about their line (`noiseOf`).
// And the costs filed from a time on, counted back from the newest (`filedFrom`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRing, errorOf, filedFrom, push, slide } from './framePaceWindow.ts'
import { noiseOf, trendOf } from './framePaceTrend.ts'
import { drifting } from './cadence.fixture.ts'

/** A ring of `count` costs filed `every` ms apart from `from` ms, the `j`-th `gpu(j)` ms: the rise
 *  it reads. */
function trendFrom(count: number, every: number, from: number, gpu: (j: number) => number) {
  const ring = createRing(),
    trend = { slope: NaN, falls: false, stepped: false, noise: 0 }
  for (let j = 0; j < count; j++) push(ring, from + j * every, gpu(j), gpu(j), 0)
  trendOf(ring, trend)
  return trend
}

type Trend = ReturnType<typeof trendFrom>

/** Costs filed into one ring at each of `times`, ms, the `cost(at)` ms each: the rise the ring
 *  reads once each is filed handed to `seen`, with its time. */
function trendsAlong(
  times: Iterable<number>,
  cost: (at: number) => number,
  seen: (trend: Trend, at: number) => void,
) {
  const ring = createRing(),
    trend = { slope: 0, falls: false, stepped: false, noise: 0 }
  for (const at of times) {
    const ms = cost(at)
    push(ring, at, ms, ms, 0)
    slide(ring, at)
    trendOf(ring, trend)
    seen(trend, at)
  }
}

/** The times from 0 to `end` ms, every 25 ms. */
function every25(end: number) {
  return Array.from({ length: end / 25 + 1 }, (_, k) => k * 25)
}

/** Costs filed every 25 ms for five seconds, `before` ms then `after` from 2010 ms on: each
 *  reading `wrong` says it should not be, with its time, and the readings of a step. */
function steppedAt(before: number, after: number, wrong: (trend: Trend) => boolean) {
  const read: string[] = []
  let steps = 0
  trendsAlong(
    every25(5000),
    (at) => (at < 2010 ? before : after),
    (trend, at) => {
      if (trend.stepped) steps++
      if (wrong(trend)) read.push(`${at} ms: ${trend.slope}, falls ${trend.falls}`)
    },
  )
  return { read, steps }
}

/** Costs as the pace files them: an opening's or a play's, at the spacings 60, 120 and 144 Hz give
 *  them, two seconds' worth or fewer. */
const COSTS = [8.4, 17.5, 22, 24.5, 31.84, 33.2, 37],
  EVERY = [2000 / 60, 3000 / 120, 4.925 * (1000 / 144), 5000 / 144, 5.5 * (1000 / 144)]

/** The costs, spacings and counts — `COSTS`, `EVERY`, 4 to 60 — whose costs that hold, one of them
 *  `by` ms off at each place `at(count)` names, read a rise or a fall. */
function readAbout(by: number, at: (count: number) => number[]) {
  const read: string[] = []
  for (const cost of COSTS)
    for (const every of EVERY)
      for (let count = 4; count <= 60; count++)
        for (const off of at(count)) {
          const gpu = (j: number) => (j === off ? cost + by : cost),
            { slope, falls } = trendFrom(count, every, 6541.7 - count * every, gpu)
          if (slope !== 0 || falls)
            read.push(`${cost} ms, ${count} every ${every.toFixed(2)}: ${slope}, falls ${falls}`)
        }
  return read
}

test('costs that hold read no rise nor fall, one costlier among them left out wherever it is: 33.2 ms after a 37 at 144 Hz', () => {
  const rises = readAbout(3.8, (count) => [-1, 0, count - 1])
  assert.deepEqual(rises, [], `${rises.length} rises read:\n${rises.slice(0, 8).join('\n')}`)
})

test('costs that hold read no rise nor fall about one cheaper among them, wherever it is: a dip of 3.8 ms, the costs after it as before', () => {
  // One frame cheaper than the others, as one spike is costlier: the costs that follow it, back
  // at their level, read as a rise from it where it is kept (60 Hz, 43 ms, one of 40).
  const read = readAbout(-3.8, (count) => [0, count >> 1, count - 1])
  assert.deepEqual(read, [], `${read.length} trends read:\n${read.slice(0, 8).join('\n')}`)
})

test('costs that step down read a step, never a drift, while it is in the window: 37 ms to 31.84, a cost filed every 25 ms', () => {
  // An opening's costs, then the play's, lower: two levels, each held — the cost holds at the new
  // one, no drift, whose turn to an earlier delay the pace would hold back (`framePaceTurn.ts` `turned`);
  // a fall all the same, the reading mixing both levels (`upward`).
  const { read, steps } = steppedAt(
    37,
    31.84,
    (trend) => trend.slope !== 0 || (trend.falls && !trend.stepped),
  )
  assert.deepEqual(read, [], read.slice(0, 8).join('\n'))
  assert.ok(steps > 0, 'read as a step')
})

test('costs that step up read no slope while the step is in the window, held at their new level: 14 ms to 18.2, a cost filed every 25 ms', () => {
  // A step of +30 %: read as a slope and carried to the frames to come (`carry`), the reading ran
  // past the new level — 18.2 ms at 60 Hz spaced two refreshes where 1.2 holds it.
  const { read } = steppedAt(14, 18.2, (trend) => trend.slope !== 0 || trend.stepped)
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
  const misread: string[] = []
  trendsAlong(
    every25(4000),
    (at) => 24 - Math.max(0, at - 2010) / 1000,
    (trend, at) => {
      const fallen = Math.ceil((at - 2010) / 25),
        wrong = trend.slope !== 0 || (fallen <= 0 ? trend.falls : fallen >= 6 && !trend.falls)
      if (wrong) misread.push(`${fallen} costs into the fall: ${trend.slope}, falls ${trend.falls}`)
    },
  )
  assert.deepEqual(misread, [], misread.slice(0, 8).join('\n'))
})

test('a drift that begins at its steepest after costs that held reads its slope from its sixth cost on, within 20 %: 20 ms drifting ±20 % over 20 s, a cost filed every 25 ms', () => {
  // The pace grid's drift at 120 Hz, begun between two costs after two seconds of costs that held:
  // the line through the window, most of it before the rise, reads its slope some ten times low.
  const begins = 2010,
    turn = (at: number) => (2 * Math.PI * Math.max(0, at - begins)) / 20000,
    misread: string[] = []
  trendsAlong(every25(begins + 1000), drifting(20, begins), (trend, at) => {
    const risen = Math.ceil((at - begins) / 25),
      slope = ((20 * 0.2 * 2 * Math.PI) / 20000) * Math.cos(turn(at))
    if (risen <= 0 ? trend.slope !== 0 : risen >= 6 && Math.abs(trend.slope / slope - 1) > 0.2)
      misread.push(`${risen} costs into the rise: ${trend.slope} ms a ms for ${slope}`)
  })
  assert.deepEqual(misread, [], misread.slice(0, 8).join('\n'))
})

test('a step after costs that held reads no rise steeper than the step over half the window: 22 ms to 26, a pair of costs filed every 240 ms', () => {
  // One image in twelve and the next timed at 120 Hz. The newest of the step's first two costs is
  // left out as the costliest: a line from the costs before the step through the other would read
  // it a rise of 16 ms a second, which the costs to come would carry to each frame that follows.
  const steep: string[] = [],
    pairs = Array.from({ length: 13 }, (_, pair) => [pair * 240, pair * 240 + 20]).flat()
  trendsAlong(
    pairs,
    (at) => (at < 2000 ? 22 : 26),
    (trend, at) => {
      if (trend.slope > 4 / 1000) steep.push(`${at} ms: ${trend.slope} ms a ms`)
    },
  )
  assert.deepEqual(steep, [], steep.join('\n'))
})

test('the noise of costs that drift is their spread about the line their trend reads, not about their mean: 20 ms rising 2 ms a second, a cost filed every 25 ms', () => {
  // 80 costs over two seconds spread 1.1 ms about their mean, the rise itself: a standard error of
  // 0.13 ms, which the pace would raise its reading by three times over; about their line, none.
  const ring = createRing(),
    trend = { slope: 0, falls: false, stepped: false, noise: 0 }
  for (let j = 0; j < 80; j++) push(ring, 4000 + 25 * j, 20 + 0.05 * j, 20 + 0.05 * j, 0)
  trendOf(ring, trend)
  assert.ok(trend.slope > 0, 'a rise read')
  assert.ok(errorOf(ring) > 0.1, `${errorOf(ring)} ms about their mean`)
  assert.ok(noiseOf(ring, trend) < 1e-6, `${noiseOf(ring, trend)} ms about their line`)
  // Costs that sway, no slope read: their spread about their mean.
  const swaying = createRing(),
    sways = { ...trend }
  for (let j = 0; j < 80; j++) push(swaying, 4000 + 25 * j, j % 2 ? 22 : 18, j % 2 ? 22 : 18, 0)
  trendOf(swaying, sways)
  assert.equal(sways.slope, 0)
  assert.equal(noiseOf(swaying, sways), errorOf(swaying))
})

test('a sway reads no step, its crest a rise and its fall a fall, where a step jumps from one cost to the next: 24 ms swaying 0.3 over 5 s, a cost filed every 25 ms', () => {
  // Over two seconds the halves' means stand 0.16 ms apart, many standard errors of two levels,
  // while each cost moves 0.008 ms from the last; a step's costs jump the whole drop at it.
  const read = (from: number) => {
    const ring = createRing(),
      trend = { slope: 0, falls: false, stepped: false, noise: 0 }
    for (let at = from; at <= from + 2000; at += 25) {
      const cost = 24 + 0.3 * Math.sin((2 * Math.PI * at) / 5000)
      push(ring, at, cost, cost, 0)
    }
    trendOf(ring, trend)
    return trend
  }
  const crest = read(5017),
    fall = read(7575)
  assert.ok(crest.slope > 0 && !crest.stepped, `crest ${crest.slope}, stepped ${crest.stepped}`)
  assert.ok(fall.falls && !fall.stepped, `fall ${fall.falls}, stepped ${fall.stepped}`)
})

test('the costs filed from a time on are counted back from the newest', () => {
  const costs = createRing()
  for (const at of [100, 200, 300]) push(costs, at, 10)
  assert.equal(filedFrom(costs, 150), 2)
  assert.equal(filedFrom(costs, 0), 3)
  assert.equal(filedFrom(costs, 400), 0)
})
