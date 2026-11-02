// The frame's interval explained on the display's refreshes (`frameTime.ts`): the boss's HUD read
// `45 i/s 24.56 ms · CPU 2.45 · GPU 16.93` on a 120 Hz display, and nobody could say why the CPU and
// the GPU do not add up to the frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { explainFrame, explainWindow, timeStat } from './frameTime.ts'

/** A 120 Hz display's refresh, ms. */
const REFRESH = 1000 / 120

test("the boss's image: a GPU of 16.93 ms takes 3 refreshes, and 0.26 ms less lands it in 2", () => {
  const image = explainFrame({
    intervalMs: 24.56,
    refreshMs: REFRESH,
    cpuMs: 2.45,
    gpuMs: 16.93,
    held: false,
  })
  assert.equal(image.refreshes, 3)
  assert.equal(image.bound, 'gpu')
  assert.ok(Math.abs(image.waitMs! - 7.63) < 1e-9, 'the interval less the GPU, never less both')
  assert.ok(Math.abs(image.toNextRefreshMs! - (16.93 - 2 * REFRESH)) < 1e-9)
  assert.equal(image.toNextRefreshMs!.toFixed(2), '0.26')
})

test("the boss's window: a 45 i/s mean beside a 25 ms median is a mix of 2- and 3-refresh images", () => {
  // A third of the images at 2 refreshes, two thirds at 3: the mean interval is 22.1 ms (45 i/s),
  // the median 24.56 ms (3 refreshes, 40 i/s); the GPU's mean is 16.93 ms.
  const intervals = [2 * REFRESH, 24.56, 3 * REFRESH]
  const window = explainWindow({
    images: intervals.map((ms) => ({ verdict: 'drawn', refreshes: Math.round(ms / REFRESH) })),
    intervals,
    refreshMs: REFRESH,
    cpuMs: timeStat([2.45, 2.45, 2.45], 0.1),
    gpuMs: timeStat([16.0, 17.4, 17.39], 0.1),
    intervalBoundMs: 0.1,
  })
  assert.equal(Math.round(window.rate!), 45, 'the rate is the mean interval inverted')
  assert.equal(window.intervalMs!.p50, 24.56, 'the median, said as such')
  assert.equal(window.refreshes, 3)
  assert.equal(window.bound, 'gpu')
  assert.ok(
    Math.abs(window.waitMs! - (window.intervalMs!.mean - 16.93)) < 1e-9,
    'the mean frame less the mean GPU: the summary lines add up',
  )
  assert.equal(window.toNextRefreshMs!.toFixed(2), '0.26')
  assert.equal(Math.round(window.rateAtNextRefresh!), 60, '60 i/s instead of 40')
  assert.deepEqual(
    window.shares.map(({ refreshes, share }) => [refreshes, share.toFixed(2)]),
    [
      [2, '0.33'],
      [3, '0.67'],
    ],
  )
})

test('a processor inside the refreshes before the last does not hold the frame: pacing', () => {
  // 3 refreshes for 6 ms of GPU and 3 of CPU: what held it is neither clock's work.
  const paced = explainFrame({
    intervalMs: 3 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 3,
    gpuMs: 6,
    held: false,
  })
  assert.equal(paced.bound, 'pacing')
  assert.equal(paced.toNextRefreshMs, null)
  const unknown = explainFrame({
    intervalMs: 3 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 3,
    gpuMs: null,
    held: false,
  })
  assert.equal(unknown.bound, null, 'an untimed GPU might hold it: unsaid')
})

test('the CPU holds an image it is busier than the refreshes before the last for', () => {
  const image = explainFrame({
    intervalMs: 2 * REFRESH,
    refreshMs: REFRESH,
    cpuMs: 10,
    gpuMs: 4,
    held: false,
  })
  assert.equal(image.bound, 'cpu')
  assert.ok(Math.abs(image.toNextRefreshMs! - (10 - REFRESH)) < 1e-9)
})

test('a held frame is bound by nothing, and one refresh by the display', () => {
  const held = explainFrame({
    intervalMs: REFRESH,
    refreshMs: REFRESH,
    cpuMs: 0.4,
    gpuMs: null,
    held: true,
  })
  assert.deepEqual(held, { refreshes: 1, bound: null, waitMs: null, toNextRefreshMs: null })
  const fast = explainFrame({
    intervalMs: REFRESH,
    refreshMs: REFRESH,
    cpuMs: 2,
    gpuMs: 5,
    held: false,
  })
  assert.equal(fast.bound, 'pacing')
  assert.equal(fast.toNextRefreshMs, null, 'no refresh to save under one')
})

test('a time no value measured is null, never 0', () => {
  assert.equal(timeStat([], 0.1), null)
  assert.deepEqual(timeStat([3, 1, 2], 0.1), {
    n: 3,
    mean: 2,
    p50: 2,
    p95: 3,
    max: 3,
    boundMs: 0.1,
  })
})
