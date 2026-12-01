// The frame's interval over a window (`frameWindow.ts`): one statistic of every reader of the
// frame's time, and the window explained on the display's refreshes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HELD_FRAME_VERDICTS, type FrameVerdict } from '../contracts/metrics.ts'
import { explainWindow, timeStat } from './frameWindow.ts'

/** A 120 Hz display's refresh, ms. */
const REFRESH = 1000 / 120

test("the boss's window: a 45 i/s mean beside a 25 ms median is a mix of 2- and 3-refresh images", () => {
  // A third of the images at 2 refreshes, two thirds at 3: the mean interval is 22.1 ms (45 i/s),
  // the median 24.56 ms (3 refreshes, 40 i/s); the GPU's mean is 16.93 ms.
  const intervals = [2 * REFRESH, 24.56, 3 * REFRESH]
  const window = explainWindow({
    images: intervals.map((ms) => ({
      verdict: 'drawn',
      intervalMs: ms,
      refreshes: Math.round(ms / REFRESH),
    })),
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

/** A window of 60 Hz images one a refresh, by their verdicts: a held one's interval left out, as
 *  the time instrument leaves it. */
const verdictWindow = (verdicts: readonly FrameVerdict[]) => {
  const intervalMs = 1000 / 60
  return explainWindow({
    images: verdicts.map((verdict) => ({ verdict, intervalMs, refreshes: 1 })),
    intervals: verdicts
      .filter((verdict) => !HELD_FRAME_VERDICTS.has(verdict))
      .map(() => intervalMs),
    refreshMs: 1000 / 60,
    cpuMs: timeStat([2, 2], 0.1),
    gpuMs: timeStat([30, 30], 0.1),
    intervalBoundMs: 0.1,
  })
}

test('images drawn and all withheld cost their rate, and none is shown: no shown rate', () => {
  const window = verdictWindow(['withheld', 'withheld', 'withheld'])
  assert.equal(Math.round(window.rate!), 60, 'computing an image, its rate stays')
  assert.deepEqual([window.shown, window.shownRate], [0, null])
})

test('images all shown: the shown rate is the rate', () => {
  const window = verdictWindow(['drawn', 'swapped', 'noiseFinal'])
  assert.deepEqual([window.shown, Math.round(window.shownRate!)], [3, 60])
})

test('a mixed window counts the shown images alone, over the time every drawn one took', () => {
  const window = verdictWindow(['withheld', 'drawn', 'still', 'withheld', 'drawn', 'withheld'])
  assert.equal(window.held, 1)
  assert.deepEqual([window.shown, Math.round(window.shownRate!)], [2, 24], '2 shown in 5 drawn')
})
