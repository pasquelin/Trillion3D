// The pace's delay (`framePaceJudge.ts` `turned`) on the pace alone: kept while the costs as filed stay
// within its band, turned once where the cost crosses one of the law's bounds — on the grid's drift,
// and on a drift drawn at random whose costs sway from image to image about it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { createFramePace, paceCost, paceFrame, presentsAfter, type FramePace } from './framePace.ts'
import { choose, delayOf, FRAME_MARGIN_MS, holds, stay } from './framePaceLaw.ts'

/** Images a GPU time is filed after its frame's begin, as the engine's timer files them. */
const LAG = 2
/** The run before the drift, ms: the pace settled on its first cost. */
const SETTLE_MS = 6000
/** The longest spacing the pace takes at 120 Hz: frames under a pause apart. */
const MOST = 11

/** The pace alone at 120 Hz for `ms`: frames four refreshes apart till it spaces them — late at
 *  every refresh —, then at its interval; the GPU timing one image in `every` and the next of
 *  `gpu(t, image)` ms, each filed `LAG` images on; `seen`, the pace after each frame judged at
 *  `now`, the next image due at `due` ms as it stood before. When each frame began, and the delay
 *  its image is shown at. */
function paced(
  gpu: (t: number, image: number) => number,
  ms: number,
  every: number,
  seen?: (pace: FramePace, now: number, due: number) => void,
) {
  const pace = createFramePace(),
    timed: { image: number; ms: number }[] = [],
    begun: number[] = [],
    delays: number[] = []
  for (let now = 0, image = 0; now < ms; image++) {
    const gap = (pace.spacing === 1 && !begun.length ? 4 : pace.interval) * HZ120
    now += gap
    if (image % every < 2) timed.push({ image, ms: gpu(now, image) })
    while (timed.length && image - timed[0].image >= LAG) paceCost(pace, now, timed.shift()!.ms, 0)
    const due = now + (Math.ceil(pace.spacing) + presentsAfter(pace) + 1) * HZ120
    paceFrame(pace, now, gap, HZ120, pace.interval)
    seen?.(pace, now, due)
    if (pace.spacing > 1 || begun.length) begun.push(now)
    if (begun.length) delays.push(presentsAfter(pace) + 1)
  }
  return { begun, delays }
}

/** The delay the law takes for a steady cost of `cost` ms at 120 Hz, no script before it. */
function lawDelay(cost: number) {
  const reading = {
    work: cost,
    gpuMean: cost,
    gpu: cost,
    cpuMean: 0,
    cpu: 0,
    gpuAt: 0,
    gpuHighAt: 0,
  }
  return delayOf(choose(reading, HZ120, FRAME_MARGIN_MS, true, MOST, { spacing: 1, late: false }))
}

/** The changes from frame to frame, from the drift's start, of `of` over the frames begun at
 *  `begun`. */
function changes(begun: number[], of: (k: number) => number) {
  const first = begun.findIndex((t) => t >= SETTLE_MS)
  let n = 0
  for (let k = first + 1; k < begun.length; k++) n += Number(of(k) !== of(k - 1))
  return n
}

/** `drift(t)` played from `SETTLE_MS` for 20 s, timed one image in `every` and the next, its costs
 *  `sway` of it either way from image to image: the delay's turns and the law's own along the
 *  drift's path. */
function turnsAndCrossings(
  drift: (t: number) => number,
  every: number,
  sway: (image: number) => number = () => 0,
) {
  const { begun, delays } = paced((t, i) => drift(t) * (1 + sway(i)), SETTLE_MS + 20000, every)
  return {
    turns: changes(begun, (k) => delays[k]),
    crossings: changes(begun, (k) => lawDelay(drift(begun[k]))),
  }
}

/** A cost of `base` ms drifting ±20 % over 20 s from `SETTLE_MS`, as the pace grid's. */
const gridDrift = (base: number) => (t: number) =>
  base * (1 + 0.2 * Math.sin((2 * Math.PI * Math.max(0, t - SETTLE_MS)) / 20000))

test('a drift of ±20 % over 20 s turns the delay once a crossing of the law’s bounds, timed one image in twelve and the next: 20 and 37 ms at 120 Hz', () => {
  for (const base of [20, 37]) {
    const { turns, crossings } = turnsAndCrossings(gridDrift(base), 12)
    assert.ok(turns <= crossings, `${base} ms: ${turns} turns, ${crossings} crossings`)
  }
})

/** Numbers in [0, 1) drawn from `seed`, the same each run (a 32-bit linear congruence). */
function drawn(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

test('a drift drawn at random whose costs sway 3 % from image to image turns the delay once a crossing of the law’s bounds by its path: 22 ms at 120 Hz', () => {
  for (const seed of [1, 7, 1339]) {
    const next = drawn(seed),
      waves = [0, 1, 2].map(() => ({ ms: 4000 + 11000 * next(), phase: 2 * Math.PI * next() })),
      sways = Array.from({ length: 4096 }, () => 0.03 * (2 * next() - 1))
    const drift = (t: number) => {
      const since = Math.max(0, t - SETTLE_MS)
      let wave = 0
      for (const { ms, phase } of waves) wave += Math.sin((2 * Math.PI * since) / ms + phase) / 3
      return 22 * (1 + 0.2 * wave)
    }
    const { turns, crossings } = turnsAndCrossings(drift, 12, (i) => sways[i % sways.length])
    assert.ok(turns <= crossings, `seed ${seed}: ${turns} turns, ${crossings} crossings`)
  }
})

/** A reading of `gpu` ms high about a mean of `mean`, behind `cpu` ms of script. */
const readOf = (gpu: number, mean = gpu, cpu = 0) => ({
  ...{ work: Math.max(mean, cpu), gpuMean: mean, gpu, cpuMean: cpu, cpu, gpuAt: 0, gpuHighAt: 0 },
})

test('where the display refreshes between the ticks the page is given, each image goes on the canvas once its work ended: 28 ms at every other refresh of 60 Hz is every tick at delay 1 on the display’s ticks, a tick later between them', () => {
  // Put on before its work ends, an image is shown at the display's first refresh after that end:
  // a delay apart from one done by its tick (`framePaceLaw.ts` `shownBy`).
  const given = 2000 / 60,
    out = { spacing: 1, late: false }
  choose(readOf(28), given, FRAME_MARGIN_MS, true, MOST, out)
  assert.deepEqual([delayOf(out), out.spacing], [1, 1], 'the ticks the display’s')
  choose(readOf(28), given, FRAME_MARGIN_MS, true, MOST, out, 1000 / 60)
  assert.deepEqual([delayOf(out), out.spacing], [2, 1], 'a tick later')
})

test('a cadence holds every image read high, never the mean alone: 19 to 22 ms behind 2.2 ms of script at 120 Hz is every third refresh, a refresh later, never two and three in turn', () => {
  const out = { spacing: 1, late: false }
  choose(readOf(22, 20.5, 2.2), HZ120, FRAME_MARGIN_MS, true, MOST, out)
  assert.deepEqual([out.spacing, delayOf(out)], [3, 4], 'the measured charts’ costs')
  // 15 ms on average fits two refreshes and its margin; an image of 22 behind its script ends
  // past the refresh it would be shown at, two refreshes on or three.
  choose(readOf(22, 15, 2.2), HZ120, FRAME_MARGIN_MS, true, MOST, out)
  assert.deepEqual([out.spacing, delayOf(out)], [3, 4], 'read high')
  // 12 to 17 ms: the runs of costlier images end within the refresh later every second refresh.
  choose(readOf(17, 14.5, 2.2), HZ120, FRAME_MARGIN_MS, true, MOST, out)
  assert.deepEqual([out.spacing, delayOf(out)], [2, 3], 'runs within their room')
  choose(readOf(14, 14, 2.2), HZ120, FRAME_MARGIN_MS, true, MOST, out)
  assert.deepEqual([out.spacing, delayOf(out)], [2, 3], 'every image within two refreshes')
})

test('a schedule holds a cost with no margin only where each interval holds its work and its present: every second refresh at 120 Hz holds 16.4 ms, not 16.5', () => {
  const two = { spacing: 2, late: true }
  assert.equal(holds(two, readOf(16.4), HZ120, true), true, '16.4 ms and its present')
  assert.equal(holds(two, readOf(16.5), HZ120, true), false, '16.5 ms and its present')
})

test('the least cadence at a delay is its whole refreshes, a refresh fewer where each image put on the canvas at the next frame’s tick is done by its refresh: 14 ms behind 2.2 ms at 120 Hz', () => {
  const out = { spacing: 1, late: false }
  assert.deepEqual(stay(3, readOf(14, 14, 2.2), HZ120, FRAME_MARGIN_MS, true, out), {
    spacing: 2,
    late: true,
  })
  assert.equal(stay(2, readOf(14, 14, 2.2), HZ120, FRAME_MARGIN_MS, true, out).spacing, Infinity)
  assert.deepEqual(stay(3, readOf(14, 14, 2.2), HZ120, FRAME_MARGIN_MS, false, out), {
    spacing: 3,
    late: false,
  })
})

test('the costs to come are carried to the due of the next image, never ahead to the next cost filed: 30 ms rising 3 ms a second at 120 Hz, one image in twelve and the next timed', () => {
  // The pairs of costs come a dozen frames apart: carried over that gap, the costs to come read the
  // cost of a frame begun some 0.3 s on as a pair lands, 0.9 ms over the frame begun next — the pace
  // is judged again at each frame.
  const gpu = (t: number) => 30 + 0.003 * Math.max(0, t - SETTLE_MS),
    past: string[] = []
  let read = 0
  paced(gpu, SETTLE_MS + 3000, 12, (pace, now, due) => {
    if (!(pace.trend.slope > 0)) return
    read++
    if (pace.coming.gpu > gpu(due) + 1e-9)
      past.push(`${now.toFixed(1)} ms: ${pace.coming.gpu} for ${gpu(due)} at the next image's due`)
  })
  assert.ok(read > 0, 'a rise read')
  assert.deepEqual(past, [], past.slice(0, 8).join('\n'))
})
