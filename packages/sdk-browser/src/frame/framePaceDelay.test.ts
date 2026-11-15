// The pace's delay (`framePace.ts` `turned`) on the pace alone: kept while the costs as filed stay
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
  return delayOf(
    choose(reading, HZ120, FRAME_MARGIN_MS, true, true, MOST, { spacing: 1, late: false }),
  )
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

test('where the display refreshes between the ticks the page is given, each image goes on the canvas once its work ended: 40 ms at every other refresh of 60 Hz is held 4/3 at delay 3, not 1.25 at delay 2', () => {
  // Put on before its work ends, an image is shown at the display's first refresh after that end:
  // a delay apart from one done by its tick (`framePaceLaw.ts` `shownBy`).
  const r = { work: 40, gpuMean: 40, gpu: 40, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 },
    given = 2000 / 60,
    out = { spacing: 1, late: false }
  choose(r, given, FRAME_MARGIN_MS, true, true, MOST, out)
  assert.deepEqual([delayOf(out), out.spacing], [2, 1.25], 'the ticks the display’s')
  choose(r, given, FRAME_MARGIN_MS, true, true, MOST, out, 1000 / 60)
  assert.equal(delayOf(out), 3, 'a refresh given later')
  assert.ok(Math.abs(out.spacing - 4 / 3) < 1e-9, `${out.spacing}`)
})

test('in a held band two frames a refresh apart read high sum their spread once: 10 ms swaying 5 % behind 6 ms at 144 Hz is held 1.58 at delay 3, not whole 2', () => {
  // Each read at its high, the two end 0.15 ms past the second's slot with the margin; their sum
  // read high, the spread of one grown √2, ends within it.
  const r = { work: 10, gpuMean: 10, gpu: 10.46, cpuMean: 6, cpu: 6, gpuAt: 0, gpuHighAt: 0 },
    out = { spacing: 1, late: false }
  choose(r, 1000 / 144, FRAME_MARGIN_MS, true, true, MOST, out)
  assert.equal(delayOf(out), 3)
  assert.ok(Math.abs(out.spacing - 1.584) < 0.001, `${out.spacing}: its work and margin`)
})

test('in a held band a frame begun after a short interval waits for the run behind it from a frame begun on an idle device: 1.584 refreshes at delay 3 hold 10.3 ms behind 6 ms at 144 Hz, not 10.4', () => {
  // Five intervals that end in a short one span 7 refreshes at 1.584: six frames of 10.4 ms and
  // their presents behind 6 ms of script end 0.46 ms past the sixth's slot, though it held its
  // submit, where the first began its work as its script ended.
  const reading = (gpu: number) => ({
      ...{ work: gpu, gpuMean: gpu, gpu, cpuMean: 6, cpu: 6, gpuAt: 0, gpuHighAt: 0 },
    }),
    held = { spacing: 1.584, late: true }
  assert.equal(holds(held, reading(10.3), 1000 / 144, true, true), true, '10.3 ms with room')
  assert.equal(holds(held, reading(10.4), 1000 / 144, true, true), false, '10.4 ms after 7')
})

test('a schedule holds a cost with no margin only where each interval holds its work and its present: 1.305 refreshes at 144 Hz holds 8.6 ms, not 8.9', () => {
  // 8.9 ms and a present of 0.25 are 1.318 refreshes: at 1.305 the device falls 0.09 ms behind at
  // each image, past the ten intervals a run is checked over, till an image misses its refresh —
  // a cost drifting up through 8.9 ms behind it, delay 3 kept, images shown at 4.
  const reading = (gpu: number) => ({
      ...{ work: gpu, gpuMean: gpu, gpu, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 },
    }),
    held = { spacing: 1.305, late: true }
  assert.equal(holds(held, reading(8.6), 1000 / 144, true, true), true, '8.6 ms with room')
  assert.equal(holds(held, reading(8.9), 1000 / 144, true, true), false, '8.9 ms and its present')
})

test('a run of frames read high sums its spread once, its last frame among them: 9.6 ms read 10 high at 144 Hz, no script, is held 1.53 refreshes at delay 2, not whole 2', () => {
  // Two frames a refresh apart read high are 19.2 ms and the spread of one grown √2, 19.77, and
  // 20.77 with the margin, within the 20.83 the second's image is shown by — where each was read
  // at its high, 21 with the margin.
  const r = { work: 9.6, gpuMean: 9.6, gpu: 10, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 },
    period = 1000 / 144,
    out = stay(2, r, period, FRAME_MARGIN_MS, true, false, { spacing: 1, late: false })
  assert.equal(delayOf(out), 2)
  assert.ok(Math.abs(out.spacing - 10.6 / period) < 0.001, `${out.spacing}: its work and margin`)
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
