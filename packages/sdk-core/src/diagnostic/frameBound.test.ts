// What limits the frame, told true (`frameWindow.ts` `explainWindow`, `countedCause`): the
// processor whose time alone passes the refreshes before the last; the display at one refresh; else
// what the loop counted leaving the most refreshes out — never the screen's cadence as what is left.
// The boss's panel on `ragdoll-wall-slide` at 120 Hz read GPU 14.9 ms, CPU 2.4 ms, an image of
// 22.5–24.8 ms, one image in three refreshes, and "limited by the display's pacing": neither
// processor alone passes two refreshes (16.67 ms), and that was all the rule asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { explainWindow, timeStat } from './frameWindow.ts'

/** A 120 Hz display's refresh, ms. */
const REFRESH = 1000 / 120

/** What the loop counted over a window: the ticks left out by cause, the refreshes given no tick. */
const counted = (
  leftOut: Partial<Record<'drain' | 'saturated' | 'pace' | 'cap', number>>,
  missed = 0,
) => ({ leftOut: { drain: 0, saturated: 0, pace: 0, cap: 0, measuring: 0, ...leftOut }, missed })

/** The window of images at `intervals` on a 120 Hz display, the CPU's and the GPU's times, and the
 *  loop's counts. */
const windowOf = (
  intervals: number[],
  cpu: number[],
  gpu: number[],
  cadence: ReturnType<typeof counted> | null,
) =>
  explainWindow({
    images: intervals.map((ms) => ({ verdict: 'drawn', refreshes: Math.round(ms / REFRESH) })),
    intervals,
    refreshMs: REFRESH,
    cpuMs: timeStat(cpu, 0.1),
    gpuMs: timeStat(gpu, 0.1),
    intervalBoundMs: 0.1,
    cadence,
  })

/** The boss's window: seven images at 3 refreshes and three at 2, a mean of 22.5 ms, a median of
 *  25 ms; GPU 14.9 ms, CPU 2.4 ms. */
const RAGDOLL = [...Array<number>(7).fill(3 * REFRESH), ...Array<number>(3).fill(2 * REFRESH)]

test("the boss's ragdoll window: what the loop counted, never the display's pacing", () => {
  // The pace left two ticks out after each image of three refreshes and one after each of two.
  const paced = windowOf(RAGDOLL, [2.4], [14.9], counted({ pace: 7 * 2 + 3 }))
  assert.equal(paced.intervalMs!.mean.toFixed(1), '22.5')
  assert.equal(paced.refreshes, 3, 'one image in three refreshes')
  assert.equal(paced.bound, 'pace', 'the frame pace left the refreshes out')
  assert.equal(paced.toNextRefreshMs, null, 'no processor to give time up')
  // The same times, the ticks left out waiting for the device to run out after late images.
  const drained = windowOf(RAGDOLL, [2.4], [14.9], counted({ pace: 3, drain: 14 }))
  assert.equal(drained.bound, 'drain')
  const full = windowOf(RAGDOLL, [2.4], [14.9], counted({ saturated: 17 }))
  assert.equal(full.bound, 'saturated')
  const capped = windowOf(RAGDOLL, [2.4], [14.9], counted({ cap: 17 }))
  assert.equal(capped.bound, 'cap')
  const unticked = windowOf(RAGDOLL, [2.4], [14.9], counted({}, 17))
  assert.equal(unticked.bound, 'browser', 'refreshes the browser gave no tick for')
  // A tie goes to the loop's own order: the pace asks before the drain.
  assert.equal(windowOf(RAGDOLL, [2.4], [14.9], counted({ pace: 8, drain: 8 })).bound, 'pace')
})

test('nothing counted names nothing: neither processor holds the frame, and no count says what did', () => {
  assert.equal(windowOf(RAGDOLL, [2.4], [14.9], null).bound, null)
  assert.equal(windowOf(RAGDOLL, [2.4], [14.9], counted({})).bound, null, 'counted, none left out')
})

test("long-district's window: the GPU alone passes two refreshes, whatever the pace left out", () => {
  // Eight images at 3 refreshes and two at 4: a mean of 26.7 ms, a median of 25 ms; GPU 19.5–20 ms,
  // CPU 3.2–3.7 ms. The pace left the ticks out, as the GPU's time asked it to.
  const intervals = [...Array<number>(8).fill(3 * REFRESH), ...Array<number>(2).fill(4 * REFRESH)]
  const window = windowOf(intervals, [3.2, 3.7], [19.5, 20], counted({ pace: 8 * 2 + 2 * 3 }))
  assert.equal(window.refreshes, 3)
  assert.equal(window.bound, 'gpu')
  assert.equal(window.toNextRefreshMs!.toFixed(2), (19.75 - 2 * REFRESH).toFixed(2))
  assert.equal(Math.round(window.rateAtNextRefresh!), 60, '3.08 ms less for 60 i/s')
})

test('an image every refresh is the display’s, whatever the loop counted', () => {
  const window = windowOf([REFRESH, REFRESH, REFRESH], [2], [5], counted({ pace: 1 }))
  assert.equal(window.bound, 'display')
})
