// The bound windows: each reads, ranks and forgets the images filed since it opened or was reset.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { file, profilerOf } from './profiler.fixture.ts'
import { createStepWindows } from './stepWindows.ts'
import { createRowRing, float64Rows } from '../../rowRing.ts'
import type { TimeStat } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'

test('a window dropped unclosed is closed once collected: its slowest images are ranked no more', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  // The row the windows rank, each of its numbers read counted: a table of slowest images ranks
  // an image by copying it.
  let reads = 0
  const row = new Proxy(new Float64Array(2), {
    get: (target, key) => (
      typeof key === 'string' && /^\d+$/.test(key) && reads++,
      target[key as never]
    ),
  })
  const windows = createStepWindows(row, { names: ['aMs', 'bMs'], worstCount: 1 })
  // A reader's window, over rows as a world's record of the frame's time holds them.
  const rows = { ring: createRowRing(float64Rows, 2, 4), at: 0 }
  ;(() => void windows.openWindow(rows))()
  for (let turn = 0; turn < 20 && rows.ring.starts.length; turn++) {
    gc()
    await new Promise(setImmediate)
  }
  assert.equal(rows.ring.starts.length, 0, 'its rows read no more')
  windows.record(1, 5, true)
  assert.equal(reads, 0, 'no table ranks the image')
})

test('a passive window holds the rows open for no one, and reads what is filed meanwhile', () => {
  const profiler = profilerOf(),
    { ring } = profiler.rows
  const windows = createStepWindows(profiler.row, { names: ['aMs', 'bMs'], worstCount: 1 })
  const window = windows.openWindow(profiler.rows, true)
  assert.deepEqual([ring.starts.length, ring.rows], [0, null], 'nothing held, nothing made')
  file(profiler, 1, 5, 1)
  assert.equal(window.read()?.frames, 1)
})

/** A bound's count and quantiles, its statistic's (`timeStat`). */
const pick = (stat: TimeStat | null) =>
  stat && { n: stat.n, p50: stat.p50, p95: stat.p95, max: stat.max }

test("a window's reset opens it again unread, and leaves every other window as it was", () => {
  const profiler = profilerOf()
  const host = profiler.openWindow(),
    published = profiler.openWindow()
  file(profiler, 1, 5, 1)
  host.reset()
  assert.equal(host.read(), null)
  assert.equal(published.read()?.frames, 1)
})

test('a window opened late reads only the images filed after it opened', () => {
  const profiler = profilerOf()
  file(profiler, 1, 5, 1)
  const late = profiler.openWindow()
  assert.equal(late.read(), null)
  file(profiler, 2, 6, 1)
  assert.deepEqual(
    late.read()?.worst.map((entry) => entry.frame),
    [2],
  )
})

test('a window ranks the worst images by total, reports a percentile per bound, and forgets both', () => {
  const profiler = profilerOf({ worst: 2 })
  const published = profiler.openWindow(),
    host = profiler.openWindow()
  for (let frame = 1; frame <= 5; frame++) file(profiler, frame, frame, 10 - frame)
  const summary = published.read()!
  assert.equal(summary.frames, 5)
  assert.deepEqual(pick(summary.steps.aMs), { n: 5, p50: 3, p95: 5, max: 5 })
  assert.deepEqual(pick(summary.steps.bMs), { n: 5, p50: 7, p95: 9, max: 9 })
  assert.deepEqual(
    summary.worst.map((entry) => entry.frame),
    [5, 4],
  )
  assert.equal(summary.worst[0].aMs, 5)
  assert.equal(published.read(), null)
  assert.equal(host.read()?.frames, 5, 'the other window still holds every image')
})

test('a bound an image did not file stays out of its statistic; one no image filed reads null', () => {
  const profiler = profilerOf()
  const window = profiler.openWindow()
  for (const ms of [0.3, NaN, NaN, 0.1]) file(profiler, 1, ms, NaN)
  const summary = window.read()!
  assert.equal(summary.frames, 2, 'a row with no bound at all is a frame that filed none')
  assert.deepEqual(pick(summary.steps.aMs), { n: 2, p50: 0.1, p95: 0.3, max: 0.3 })
  assert.equal(summary.steps.bMs, null, 'unmeasured, never zero')
})

test('the bound ring keeps the most recent images once capacity is reached', () => {
  const profiler = profilerOf({ stepCapacity: 2, worst: 1 })
  const window = profiler.openWindow()
  for (const value of [1, 2, 3]) file(profiler, value, value, NaN)
  const summary = window.read()!
  assert.equal(summary.frames, 2)
  assert.deepEqual(pick(summary.steps.aMs), { n: 2, p50: 2, p95: 3, max: 3 })
  assert.equal(summary.worst[0].frame, 3)
})

test('a window reset after the ring wrapped reads only its own images', () => {
  const profiler = profilerOf({ stepCapacity: 4 })
  const window = profiler.openWindow()
  for (const value of [1, 2, 3, 4, 5]) file(profiler, value, value, NaN)
  window.reset()
  for (const value of [6, 7]) file(profiler, value, value, NaN)
  const summary = window.read()!
  assert.equal(summary.frames, 2)
  assert.deepEqual(pick(summary.steps.aMs), { n: 2, p50: 6, p95: 7, max: 7 })
})
