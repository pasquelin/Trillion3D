// A deterministic play's frame is one image of the scenario's (#1598): a display frame the engine's
// loop leaves out — its pace spacing its images on their cost, at its slowest a pause apart — draws
// nothing and lives no step of the world, so the bench gives the next until the image is drawn: a
// segment of 3 display frames at 25 ms is one image, fifty such segments fifty images. A timed play
// keeps what its loop leaves out; a standing clock gives no frame more; no image is asked past a
// pause of display frames.
// Mutants, each red here: `drawFrame` giving one display frame alone (its `tickClock` loop taken
// out: fifty segments draw 13 images); giving more at a standing clock (`clock.frozen` unread).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import {
  LEFT_OUT_MOST,
  REFRESH_MS,
  createClock,
  runFrames,
  type FrameRecord,
  type FrameRig,
} from './frames.ts'
import { imagesPlayed } from '../runs/shots.ts'

/** The pace at its slowest on a 120 Hz display: 11 refreshes, a frame begun half a refresh
 *  sooner left out (`framePace.ts` `slowest`, `cadence.ts` `tooSoon`). */
const PACE_MS = (11 - 0.5) * REFRESH_MS

/** A world whose loop draws a display frame only `spacing` ms or more after the last it drew, the
 *  others left out; the timestamps it drew at, and the display frames it was given. */
function pacedRig(spacing: number) {
  const drawn: number[] = []
  const given = { frames: 0 }
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const reader = { read: () => null, flush: async () => {}, close: () => {} }
  const world = {
    clock: { paused: false },
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => reader } },
  }
  const gpu = {
    held: { device: { queue: { onSubmittedWorkDone: async () => {} } } },
    counts: {},
    take: () => ({}),
    takeAsked: () => [],
    answers: { owed: () => 0 },
    timer: { open() {}, close: async () => null },
  }
  const browser = {
    frame(time: number) {
      given.frames++
      if (drawn.length && time - drawn.at(-1)! < spacing) return
      drawn.push(time)
      const metrics = { frame: drawn.length, heldOn: null }
      listeners.forEach((listener) => listener({ metrics }))
    },
  }
  return { rig: { browser, gpu, world } as unknown as FrameRig, drawn, given }
}

/** The run's step for the test (`BENCH_FIXED_STEP_MS`, a deterministic play; none a timed one),
 *  given back after it. */
function onStep(t: TestContext, ms: number | null) {
  const kept = process.env.BENCH_FIXED_STEP_MS
  if (ms === null) delete process.env.BENCH_FIXED_STEP_MS
  else process.env.BENCH_FIXED_STEP_MS = String(ms)
  t.after(() => {
    if (kept === undefined) delete process.env.BENCH_FIXED_STEP_MS
    else process.env.BENCH_FIXED_STEP_MS = kept
  })
}

/** Fifty capture segments of 3 display frames at 25 ms, each played as `play.ts` plays it: their
 *  frames' records, and the rig. */
async function fiftySegments() {
  const paced = pacedRig(PACE_MS)
  const clock = createClock()
  clock.step = REFRESH_MS * 3
  const records: FrameRecord[] = []
  for (let s = 0; s < 50; s++)
    appendAll(records, await runFrames(paced.rig, clock, imagesPlayed(3, 3)))
  return { ...paced, records }
}

test('a deterministic segment of 3 display frames at 25 ms is one image, whatever its loop leaves out', async (t) => {
  onStep(t, REFRESH_MS * 3)
  const { records, drawn, given } = await fiftySegments()
  assert.equal(records.length, 50, 'one frame a segment')
  assert.equal(records.filter((record) => record.drawn).length, 50, 'each drew its image')
  assert.equal(drawn.length, 50)
  // Each image drawn at the first display frame a pause past the one before: four of 25 ms.
  for (let k = 1; k < drawn.length; k++) assert.ok(Math.abs(drawn[k] - drawn[k - 1] - 100) < 1e-6)
  assert.equal(given.frames, 1 + 49 * 4)
})

test('a timed play keeps the display frames its loop leaves out: they are what it measures', async (t) => {
  onStep(t, null)
  const { records, drawn, given } = await fiftySegments()
  assert.equal(given.frames, 50)
  assert.equal(drawn.length, 13, 'every fourth frame drawn')
  assert.equal(records.filter((record) => record.drawn).length, 13)
})

test('a standing clock gives no frame more; a loop that never draws is given a pause of them', async (t) => {
  onStep(t, REFRESH_MS)
  const standing = pacedRig(PACE_MS)
  const clock = createClock()
  clock.frozen = true
  const [first, second] = await runFrames(standing.rig, clock, 2)
  assert.deepEqual([first.drawn, second.drawn, standing.given.frames], [true, false, 2])
  const never = pacedRig(Infinity)
  const [drew, none] = await runFrames(never.rig, createClock(), 2)
  assert.deepEqual([drew.drawn, none.drawn], [true, false])
  assert.equal(never.given.frames, 1 + LEFT_OUT_MOST)
})
