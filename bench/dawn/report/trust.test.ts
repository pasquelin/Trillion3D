import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BenchPass, TimerCounts } from '../passes/benchPasses.ts'
import { readPasses } from '../passes/passSpans.ts'
import { emptyWork } from '../passes/passWorkHooks.ts'
import { spread, type NotWholeFrames, type Spread } from './summary.ts'
import { timerDoubts } from './trust.ts'

const pass = (name: string, median: number, extra: Partial<BenchPass> = {}) =>
  ({
    name,
    median,
    mean: median,
    max: median,
    lost: 0,
    empty: 0,
    unknown: 0,
    ...extra,
  }) as BenchPass
const frame = (...values: number[]) => spread(values)
/** A segment's numbers: its GPU time on the bench's timer and on the engine's, its `drawn` frames,
 *  none left out unless `notWhole` says. */
const numbers = (
  gpuMs: Spread | null,
  engineFrameGpuMs: Spread | null = null,
  notWhole: NotWholeFrames = { capacity: 0, engine: 0, half: {} },
  drawn = 3,
) => ({ gpuMs, engineFrameGpuMs, drawn, notWhole })
/** How a pass's timer read: `some` counts, the others none. */
const counts = (some: Partial<TimerCounts>) => ({ lost: 0, empty: 0, unknown: 0, ...some })
const NO_TIMERS = new Map<string, TimerCounts>()

test('a coherent segment raises no doubt', () => {
  const doubts = timerDoubts({
    passes: [pass('a', 3), pass('b', 2)],
    timers: NO_TIMERS,
    numbers: numbers(frame(5, 5.1, 4.9), frame(5.05)),
  })
  assert.deepEqual(doubts, [])
})

test('a lost timer and an indirect pass are doubted; a pass that ran in no time is not', () => {
  const doubts = timerDoubts({
    passes: [pass('lost', 0), pass('empty', 0), pass('indirect', 0), pass('work', 5)],
    timers: new Map([
      ['lost', counts({ lost: 4 })],
      ['empty', counts({ empty: 9 })],
      ['indirect', counts({ unknown: 2 })],
    ]),
    numbers: numbers(frame(5, 5, 5)),
  })
  assert.match(doubts[0], /timer lost: "lost"/)
  assert.match(doubts[1], /unknown: "indirect"/)
  assert.equal(doubts.length, 2, 'a pass that encoded nothing is a true zero, never a doubt')
})

test('frames left out of the GPU time are doubted: by the pass that wrote half its pair, and when none was read whole', () => {
  const doubts = timerDoubts({
    passes: [],
    timers: NO_TIMERS,
    numbers: numbers(null, null, { capacity: 0, engine: 1, half: { 'pagedShadow.raster *': 2 } }),
  })
  assert.deepEqual(doubts, [
    'not whole: "pagedShadow.raster *" encoded work and wrote one timestamp of its two in 2 of 3 drawn frames: their GPU time left out',
    'no GPU time: none of the 3 drawn frames was read whole (1 held a pass the engine timed whose timestamps the bench could not read)',
  ])
  const still = numbers(null, null, undefined, 0)
  assert.deepEqual(timerDoubts({ passes: [], timers: NO_TIMERS, numbers: still }), [], 'none drawn')
})

test('frames of more passes than the timer has room for are doubted by their count', () => {
  const doubts = timerDoubts({
    passes: [],
    timers: NO_TIMERS,
    numbers: numbers(null, null, { capacity: 3, engine: 0, half: {} }),
  })
  assert.deepEqual(doubts, [
    "not whole: 3 of 3 drawn frames held more passes than the bench's timer has timestamps for, those past it untimed: their GPU time left out",
    "no GPU time: none of the 3 drawn frames was read whole (0 held a pass the engine timed whose timestamps the bench could not read, 3 more passes than the timer's room)",
  ])
})

test('passes whose sum is not the frame, or an engine timer that disagrees, are doubted', () => {
  const doubts = timerDoubts({
    passes: [pass('a', 3), pass('b', 1)],
    timers: NO_TIMERS,
    numbers: numbers(frame(6, 6, 6), frame(10)),
  })
  assert.ok(doubts.some((d) => /passes sum 4\.00 ms on average/.test(d)))
  assert.ok(doubts.some((d) => /engine's 10\.00/.test(d)))
})

test('a frame time half a ms away from the passes’ sum or from the engine’s timer is doubted, less is not', () => {
  const apart = (frameMs: number, engineMs: number) =>
    timerDoubts({
      passes: [pass('a', 10), pass('b', 5)],
      timers: NO_TIMERS,
      numbers: numbers(frame(frameMs, frameMs, frameMs), frame(engineMs)),
    })
  assert.deepEqual(apart(15.4, 15.2), [])
  assert.match(apart(21.2, 15.6).join('\n'), /passes sum 15\.00 ms on average, the frame 21\.20 ms/)
  assert.match(apart(15.2, 15.8).join('\n'), /engine's 15\.80/)
})

test('stamps with a pass the driver skipped read as lost, one of no length as empty', () => {
  const ns = (ms: number) => BigInt(Math.round(ms * 1e6))
  const stamps = [ns(10), ns(12), 0n, 0n, ns(13), ns(13), ns(15), ns(18)]
  const frameGpu = readPasses(
    stamps,
    ['a', 'skipped', 'empty', 'late'].map((label, k) => ({
      label,
      kind: 'compute' as const,
      at: 2 * k,
      ...emptyWork(),
      calls: label === 'empty' ? 0 : 1,
    })),
    null,
  )
  assert.deepEqual(
    frameGpu.passes.map((p) => p.state),
    ['ok', 'lost', 'empty', 'ok'],
  )
})

test("an injected wait is the pass-after-it's gap, not its work", () => {
  const ns = (ms: number) => BigInt(Math.round(ms * 1e6))
  // b begins 0.8 ms after a ended: the GPU idled; b's own work is its 1 ms span.
  const stamps = [ns(10), ns(12), ns(12.8), ns(13.8)]
  const { passes, gapMs, unionMs } = readPasses(
    stamps,
    ['a', 'b'].map((label, k) => ({
      label,
      kind: 'compute' as const,
      at: 2 * k,
      ...emptyWork(),
      calls: 1,
    })),
    null,
  )
  assert.ok(Math.abs(passes[1].gapMs - 0.8) < 1e-9)
  assert.ok(Math.abs(passes[1].ms - 1) < 1e-9)
  assert.ok(Math.abs(gapMs - 0.8) < 1e-9)
  assert.ok(Math.abs(unionMs - 3) < 1e-9)
})

test('a spread names the dispersion of frames, a slow outlier included', () => {
  const slow = spread([1, 1, 1, 9, 1, 1, 9, 1])!
  assert.ok(slow.iqr >= 0 && slow.std > 3 && slow.p95 === 9)
})
