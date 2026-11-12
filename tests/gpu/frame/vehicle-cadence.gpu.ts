// A generated car driven over a generated terrain, its chase camera written ahead of each frame
// (`vehicleCadencePage.ts`), on a 120 Hz display the page plays, at a light GPU load, a load a
// fraction of a refresh past two, and a heavy one. Once the car is under way and the frame pace has
// had its windows (`UNDER_WAY`), on `JUDGED` frames at least whatever the load:
//
//  - even intervals: the images are shown at the pace's spacing (`frame/framePace.ts`) — at one
//    interval where it is a whole number of refreshes, else at the two whole numbers around it,
//    spread as evenly as whole refreshes allow: every run of images spans the spacing's whole
//    number of refreshes or the next, never two long intervals where the spacing has one;
//  - smooth motion: every frame steps the world by the display's time from the frame before's
//    start to its own, a whole number of refreshes (the display's grid, `frames/frameGrid.ts`), and
//    that is the time the display shows its image after the one before — an image put on the
//    canvas a fixed number of refreshes after its frame began, at its slot (`frame/loop/hold.ts`),
//    whatever its own work's end —, no image left unshown: the car's speed read from image to image
//    in the time the display shows them does not jump;
//  - as many images a second as the cost allows: the pace spaces them by the GPU and CPU time of a
//    frame and a margin, never by a whole number of refreshes past it, nor closer than the
//    refreshes its script time read high and the margin fill — the main thread busy till then;
//  - the chase camera aims at the car as the frame draws it: written in `world.beforeFrame`, it
//    reads the pose this frame draws, never the last one's.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/vehicle-cadence.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { CadenceFrame, CadenceReading } from './vehicleCadencePage.ts'
import { JUDGED, REFRESH, UNDER_WAY } from './playedDisplay.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { countBy } from '../../../packages/math/src/sequence/counts.ts'

/** The share of the intervals and of the runs of them that must be even, and of the car's speeds
 *  that must not jump; and of the images a second the cost allows that must be shown. */
const STEADY = 0.95
/** The margin the pace gives a frame's cost, ms (`frame/framePace.ts`, `FRAME_MARGIN_MS`). */
const MARGIN_MS = 1
/** The longest run of intervals judged even: a spacing an eighth of a refresh past a whole number
 *  has its long interval once in eight. */
const RUN = 8

/** How many times each value of `values` comes. */
function tally(values: readonly number[]) {
  const counts = new Map<number, number>()
  for (const value of values) countBy(counts, value, 1)
  return counts
}

/** Whether `refreshes` are `span` rounded down or up. */
const around = (refreshes: number, span: number) =>
  refreshes >= Math.floor(span + 1e-9) && refreshes <= Math.ceil(span - 1e-9)

/** The runs of 1 to `RUN` intervals of `intervals`, and those spanning `spacing` times their count
 *  in whole refreshes, rounded down or up: an even spread of the two intervals around it. */
function evenRuns(intervals: readonly number[], spacing: number) {
  let runs = 0,
    even = 0
  for (let length = 1; length <= RUN; length++)
    for (let i = 0, sum = 0; i < intervals.length; i++) {
      sum += intervals[i] - (i >= length ? intervals[i - length] : 0)
      if (i < length - 1) continue
      runs++
      if (around(sum, length * spacing)) even++
    }
  return { runs, even }
}

/** The median of the frames' `key`, ms. */
const median = (frames: readonly CadenceFrame[], key: 'gpu' | 'cpu' | 'answer') =>
  quantileOf(
    frames.map((frame) => frame[key]),
    0.5,
  )

/** The images a second the frames were shown at, and the most their cost allows: one image every
 *  GPU or CPU time of a frame — the larger — and the margin, at most every `fewest` refreshes: the
 *  frame's script time read high (its mean and two deviations, as the pace reads it) and the
 *  margin fit no shorter interval of the display, the main thread busy till then. */
function rates(frames: readonly CadenceFrame[]) {
  const span = ((frames.at(-1)!.shown - frames[0].shown) * REFRESH) / 1000,
    cost = Math.max(median(frames, 'gpu'), median(frames, 'cpu')),
    cpus = frames.map((frame) => frame.cpu),
    mean = cpus.reduce((sum, ms) => sum + ms, 0) / cpus.length,
    high = mean + 2 * Math.sqrt(cpus.reduce((sum, ms) => sum + (ms - mean) ** 2, 0) / cpus.length),
    fewest = Math.max(1, Math.ceil((high + MARGIN_MS) / REFRESH - 1e-9))
  const allowed = 1000 / Math.max(fewest * REFRESH, cost + MARGIN_MS)
  return { shown: (frames.length - 1) / span, allowed, fewest }
}

for (const pixelRatio of [1, 2, 3])
  test(`a car driven over a terrain at a ratio of ${pixelRatio} is shown at an even interval, moving smoothly`, async (t) => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'vehicleCadencePage.ts'),
      'vehicleCadence',
    )) as typeof import('./vehicleCadencePage.ts')
    const result = (await runOnDawn(page.run, {
      seconds: 8,
      pixelRatio,
    })) as Partial<CadenceReading> & {
      error?: string
      errors?: string[]
    }
    assert.equal(result.error, undefined, result.error)
    assert.deepEqual(result.errors, [])
    // The cadence reads the GPU time by the engine's timer: a device without GPU timestamps has
    // none, and draws on every refresh by design (`frame/cadence.ts`) — named, never passed.
    if (!result.timestampQuery) {
      t.skip("the world's device was not granted 'timestamp-query': the cadence reads no GPU time")
      return
    }
    // Under way: past the car's start and the pace's first windows, from the engine timer's first
    // reading on — the display places each image by it.
    const under = result.frames!.filter((frame) => frame.drawn >= UNDER_WAY)
    const frames = under.filter((frame) => frame.timer !== null)
    assert.ok(
      frames.length >= JUDGED,
      `'timestamp-query' granted: ${JUDGED} frames under way are judged, each placed by the engine's GPU timer, yet ${under.length} images drawn under way were shown in the ${result.refreshes! - UNDER_WAY} refreshes from refresh ${UNDER_WAY} on (${result.refreshes} past the first frame, after an opening of ${result.opening}), ${frames.length} placed by the timer: ${JSON.stringify(result.timer)}`,
    )
    assert.ok(result.speed! > 5, `driven: ${result.speed} m/s`)
    // Every reading first, printed whole, then judged: a check that fails hides none after it.
    // Even: the intervals between the images shown, at the spacing's whole numbers, evenly spread.
    const intervals = frames.slice(1).map((frame, i) => Math.round(frame.shown - frames[i].shown))
    const spacing = (frames.at(-1)!.shown - frames[0].shown) / intervals.length
    const runs = evenRuns(intervals, spacing),
      kept = intervals.filter((n) => around(n, spacing)).length
    // The refreshes from each frame's start to its image shown: one fixed number where it is even.
    const delays = tally(frames.map((frame) => Math.round(frame.shown - frame.drawn)))
    // Smooth: every frame steps the world by the display's time from the frame before's start to
    // its own (`offGrid`), and by the time the display shows its image after the one before
    // (`strayed`); no image drawn under way is left unshown (`dropped`).
    let strayed = 0,
      offGrid = 0
    for (let i = 1; i < frames.length; i++) {
      const step = frames[i].delta * 1000
      if (Math.abs(step - (frames[i].drawn - frames[i - 1].drawn) * REFRESH) >= 1e-6) offGrid++
      if (Math.abs(step - (frames[i].shown - frames[i - 1].shown) * REFRESH) >= 1e-6) strayed++
    }
    const dropped = result.dropped!.filter((drawn) => drawn >= UNDER_WAY).length
    // The car's speed in the display's time does not jump: a tenth at most from image to image.
    const speeds = frames.slice(1).map((frame, i) => {
      const [x, y, z] = frame.at.map((v, c) => v - frames[i].at[c])
      return length3(x, y, z) / (((frame.shown - frames[i].shown) * REFRESH) / 1000)
    })
    let even = 0
    for (let i = 1; i < speeds.length; i++)
      if (Math.abs(speeds[i] / speeds[i - 1] - 1) <= 0.1) even++
    const rate = rates(frames)
    // The chase camera aims at the car as drawn.
    const aim = maxOf(frames.map((frame) => frame.aim))
    console.log(
      JSON.stringify({
        pixelRatio,
        opening: result.opening,
        intervals: Object.fromEntries(tally(intervals)),
        spacing,
        evenRuns: `${runs.even} of ${runs.runs}`,
        delays: Object.fromEntries(delays),
        answerMs: median(frames, 'answer'),
        gpuMs: median(frames, 'gpu'),
        cpuMs: median(frames, 'cpu'),
        imagesPerSecond: rate.shown,
        allowed: rate.allowed,
        fewest: rate.fewest,
        strayed,
        offGrid,
        dropped,
        even: `${even} of ${speeds.length - 1}`,
        aim,
      }),
    )
    assert.ok(
      kept >= STEADY * intervals.length && runs.even >= STEADY * runs.runs,
      `even at ${spacing}: ${kept} of ${intervals.length} intervals at its whole numbers, ${runs.even} of ${runs.runs} runs: ${JSON.stringify(result.timer)}`,
    )
    assert.equal(
      strayed,
      0,
      `the world's step is the time the display shows its image: ${strayed} of ${frames.length - 1} strayed`,
    )
    assert.equal(offGrid, 0, `the world's step is the display's time from frame to frame`)
    assert.equal(dropped, 0, `every image drawn under way is shown`)
    assert.ok(even >= STEADY * (speeds.length - 1), `even speed: ${even} of ${speeds.length - 1}`)
    assert.ok(
      rate.shown >= STEADY * rate.allowed,
      `${rate.shown} images a second, where the cost allows ${rate.allowed} (${rate.fewest} refreshes apart at least, by the script time)`,
    )
    assert.ok(aim < 1e-4, `the camera aims at the drawn car: ${aim} rad off`)
  })
