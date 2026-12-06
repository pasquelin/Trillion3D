// A generated car driven over a generated terrain, its chase camera written ahead of each frame
// (`vehicleCadencePage.ts`), on a 120 Hz display the page plays — the pace grid's display and one
// GPU queue fed with the submits the page really made and each frame's GPU time as the device timed
// it (`playedQueue.ts`) —, at a light GPU load, a load a fraction of a refresh past two, and a heavy
// one. Once the car is under way and the frame pace has had its windows (`UNDER_WAY`), on `JUDGED`
// frames at least whatever the load:
//
//  - the pace's rule (`packages/sdk-browser/src/frame/paceGridRule.fixture.ts`): (b) every image
//    shown the same refreshes after its frame began, every interval the same whole number of
//    refreshes, none shown twice, left unshown or out of order; (c) and (d) 95 % of the images a
//    second the whole cadence its GPU time allows (`hz / ceil((gpu + 1 ms) / refresh)`, the
//    display's at most) — listed under it down to the floor, never under the floor —, no frame
//    holding its submit past a refresh;
//  - smooth motion: every frame steps the world by the display's time from the frame before's
//    start to its own, a whole number of refreshes (the display's grid, `frames/frameGrid.ts`), and
//    that is the time the display shows its image after the one before: the car's speed read from
//    image to image in the time the display shows them does not jump;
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

/** The share of the car's speeds that must not jump. */
const STEADY = 0.95

/** The median of the frames' `key`, ms. */
const median = (frames: readonly CadenceFrame[], key: 'gpu' | 'cpu' | 'lead' | 'answer') =>
  quantileOf(
    frames.map((frame) => frame[key]),
    0.5,
  )

/** The frames that step the world off the display's grid (`offGrid`) or by another time than the
 *  display shows their image after the one before (`strayed`), and the car's speeds from image to
 *  image that do not jump past a tenth (`even`, of `speeds`). */
function motionOf(frames: readonly CadenceFrame[]) {
  let strayed = 0,
    offGrid = 0,
    even = 0
  for (let i = 1; i < frames.length; i++) {
    const step = frames[i].delta * 1000
    if (Math.abs(step - (frames[i].drawn - frames[i - 1].drawn) * REFRESH) >= 1e-6) offGrid++
    if (Math.abs(step - (frames[i].shown - frames[i - 1].shown) * REFRESH) >= 1e-6) strayed++
  }
  const speeds = frames.slice(1).map((frame, i) => {
    const [x, y, z] = frame.at.map((v, c) => v - frames[i].at[c])
    return length3(x, y, z) / (((frame.shown - frames[i].shown) * REFRESH) / 1000)
  })
  for (let i = 1; i < speeds.length; i++) if (Math.abs(speeds[i] / speeds[i - 1] - 1) <= 0.1) even++
  return { strayed, offGrid, even, speeds: speeds.length - 1 }
}

for (const pixelRatio of [1, 2, 3])
  test(`a car driven over a terrain at a ratio of ${pixelRatio} is shown by the pace's rule, moving smoothly`, async (t) => {
    const page = (await loadPage(
      resolve(import.meta.dirname, 'vehicleCadencePage.ts'),
      'vehicleCadence',
    )) as typeof import('./vehicleCadencePage.ts')
    // What the page throws outside its run — a frame's callback, a rejected promise — is read
    // with its run, never a failure of whichever test runs when it comes.
    const pageErrors: string[] = []
    const result = (await runOnDawn(
      page.run,
      { seconds: 8, pixelRatio },
      pageErrors,
    )) as Partial<CadenceReading> & {
      error?: string
      errors?: string[]
      unavailable?: string
    }
    // A run that breaks is printed whole before it is judged: what it read up to there.
    if (result.error || result.unavailable || result.errors?.length || pageErrors.length)
      console.log(
        JSON.stringify({ pixelRatio, ...result, frames: result.frames?.length, pageErrors }),
      )
    assert.equal(result.unavailable, undefined, 'WebGPU must be available')
    assert.equal(result.error, undefined, result.error)
    assert.deepEqual(result.errors, [])
    assert.deepEqual(pageErrors, [])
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
    const rule = result.rule!,
      motion = motionOf(frames),
      dropped = result.dropped!.filter((drawn) => drawn >= UNDER_WAY).length,
      aim = maxOf(frames.map((frame) => frame.aim))
    console.log(
      JSON.stringify({
        pixelRatio,
        opening: result.opening,
        spacing: rule.spacing,
        gpuMs: rule.gpuMs,
        leadMs: rule.leadMs,
        engineCpuMs: median(frames, 'cpu'),
        answerMs: median(frames, 'answer'),
        imagesPerSecond: rule.imagesPerSecond,
        floor: rule.floor,
        delays: rule.delays,
        intervals: rule.intervals,
        listed: rule.listed,
        breaks: rule.breaks,
        shows: rule.shows,
        ...motion,
        dropped,
        aim,
      }),
    )
    assert.deepEqual(
      rule.breaks,
      [],
      `the pace's rule: ${rule.shows}; (c) ${rule.floor}/s: ${JSON.stringify(result.timer)}`,
    )
    assert.equal(
      motion.strayed,
      0,
      `the world's step is the time the display shows its image: ${motion.strayed} of ${frames.length - 1} strayed`,
    )
    assert.equal(motion.offGrid, 0, `the world's step is the display's time from frame to frame`)
    assert.equal(dropped, 0, `every image drawn under way is shown`)
    assert.ok(
      motion.even >= STEADY * motion.speeds,
      `even speed: ${motion.even} of ${motion.speeds}`,
    )
    assert.ok(aim < 1e-4, `the camera aims at the drawn car: ${aim} rad off`)
  })
