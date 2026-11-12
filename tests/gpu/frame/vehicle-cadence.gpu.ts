// A generated car driven over a generated terrain, its chase camera written ahead of each frame
// (`vehicleCadencePage.ts`), on a 120 Hz display the page plays, at a light GPU load and at a heavy
// one. Once the car is under way and the frame pace has had its windows (`UNDER_WAY`), on `JUDGED`
// frames at least whatever the load:
//
//  - steady intervals: the images are shown at one interval, the display's refresh or a steady
//    divisor of it (`frame/cadence.ts`), never one refresh and two in turn;
//  - smooth motion: the world's time is the display's — every frame steps the world by the
//    refreshes from the frame before's start to its own, a whole number of them (the display's
//    grid, `frames/frameGrid.ts`) —, so an image steps the world by the very time it is shown for
//    wherever the display shows the images at one delay after their start. An image the GPU makes
//    late is shown a refresh late with its frame's time, as is the next, and the frame after the
//    refresh the display then leaves out steps two: one refresh of motion held, then caught up —
//    no engine knows ahead that an image will miss its refresh (its GPU time is read once it is
//    drawn; a page is never told when an image is presented), and the pace makes it rare
//    (`frame/framePace.ts`). The car's speed read from frame to frame does not jump;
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
import type { CadenceReading } from './vehicleCadencePage.ts'
import { JUDGED, REFRESH, UNDER_WAY } from './playedDisplay.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** The share of the intervals that must be the one, and of the car's speeds that must not jump. */
const STEADY = 0.95

/** How many times each value of `values` comes. */
function tally(values: readonly number[]) {
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return counts
}

for (const pixelRatio of [1, 3])
  test(`a car driven over a terrain at a ratio of ${pixelRatio} is shown at a steady interval, moving smoothly`, async (t) => {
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
      `'timestamp-query' granted: ${JUDGED} frames under way are judged, each placed by the engine's GPU timer, yet the world drew ${under.length} in ${result.refreshes} refreshes past its first frame (after an opening of ${result.opening}), the timer read ${frames.length}: ${JSON.stringify(result.timer)}`,
    )
    assert.ok(result.speed! > 5, `driven: ${result.speed} m/s`)
    // Every reading first, printed whole, then judged: a check that fails hides none after it.
    // Steady: one interval between the images shown.
    const intervals = frames.slice(1).map((frame, i) => Math.round(frame.shown - frames[i].shown))
    const counts = tally(intervals)
    const [mode, kept] = [...counts].sort((a, b) => b[1] - a[1])[0]
    // The refreshes from each frame's start to its image shown: one more for an image made late.
    const delays = tally(frames.map((frame) => Math.round(frame.shown - frame.drawn)))
    // Smooth: every frame steps the world by the display's time from the frame before's start to
    // its own; how late the display shows each image is the display's (`delays`).
    let strayed = 0
    for (let i = 1; i < frames.length; i++) {
      const lived = (frames[i].drawn - frames[i - 1].drawn) * REFRESH
      if (Math.abs(frames[i].delta * 1000 - lived) >= 1e-6) strayed++
    }
    // The car's speed from frame to frame does not jump: a tenth at most from one image to the next.
    const speeds = frames.slice(1).map((frame, i) => {
      const [x, y, z] = frame.at.map((v, c) => v - frames[i].at[c])
      return length3(x, y, z) / frame.delta
    })
    let even = 0
    for (let i = 1; i < speeds.length; i++)
      if (Math.abs(speeds[i] / speeds[i - 1] - 1) <= 0.1) even++
    // The chase camera aims at the car as drawn.
    const aim = maxOf(frames.map((frame) => frame.aim))
    console.log(
      JSON.stringify({
        pixelRatio,
        opening: result.opening,
        intervals: Object.fromEntries(counts),
        delays: Object.fromEntries(delays),
        answerMs: quantileOf(
          frames.map((frame) => frame.answer),
          0.5,
        ),
        gpuMs: quantileOf(
          frames.map((frame) => frame.gpu),
          0.5,
        ),
        strayed,
        even: `${even} of ${speeds.length - 1}`,
        aim,
      }),
    )
    assert.ok(
      kept >= STEADY * intervals.length,
      `steady at ${mode}: ${kept} of ${intervals.length}: ${JSON.stringify(result.timer)}`,
    )
    assert.equal(
      strayed,
      0,
      `the world's step is the display's time from frame to frame: ${strayed} of ${frames.length - 1} strayed`,
    )
    assert.ok(even >= STEADY * (speeds.length - 1), `even speed: ${even} of ${speeds.length - 1}`)
    assert.ok(aim < 1e-4, `the camera aims at the drawn car: ${aim} rad off`)
  })
