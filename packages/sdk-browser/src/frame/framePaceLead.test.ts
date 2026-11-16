// The frame pace's law behind a CPU lead (`framePaceLaw.ts`) on a fake display
// (`cadence.fixture.ts`): the engine's script time of a frame before its GPU work. Each load is
// shown at the least whole cadence that holds, each image at one delay, a refresh later where its
// script and work end past the refresh its slot shows it at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl } from './scale/scaleControl.ts'
import { delaysOf, imagesPerSecond, intervals, run, spread } from './cadence.fixture.ts'

type Load = { hz: number; gpu: (k: number) => number; cpu: (k: number) => number }

/** `load` played for `settle` seconds, then `seconds` more: what those show. */
function steadyOf({ hz, gpu, cpu }: Load, settle = 6, seconds = 3) {
  const control = createScaleControl(undefined),
    page = { period: 1000 / hz, cpu }
  const { at } = run(control, settle, gpu, undefined, page)
  const steady = run(control, seconds, gpu, at, page),
    shown = intervals(steady.shown, page.period).join()
  return {
    steady,
    rate: imagesPerSecond(steady.begun),
    delays: new Set(delaysOf(steady, page.period)),
    spaced: new Set(intervals(steady.begun, page.period)),
    even: shown === intervals(steady.begun, page.period).join(),
  }
}

const fixed = (ms: number) => () => ms

test('a light scene behind a CPU lead of 6 ms at 120 Hz that keeps up at every refresh is never paced: an image a refresh, each shown two on', () => {
  // 5 to 7 ms of script and 7.83 to 8.83 ms of GPU a frame: every frame begins on time.
  const cpu = (k: number) => spread(k, 5, 2),
    gpu = (k: number) => spread(k + 7, 7.83, 1)
  const { spaced, delays, even } = steadyOf({ hz: 120, cpu, gpu })
  assert.deepEqual(spaced, new Set([1]))
  assert.deepEqual(delays, new Set([2]))
  assert.ok(even, 'shown as begun')
})

/**
 * The three loads of the vehicle cadence proof on a 120 Hz display (`tests/gpu/frame`, 228df4c30a:
 * GPU 8.87, 17.99 and 32.74 ms behind 7.18, 7.41 and 6.33 ms of script), each script time swaying
 * 1.5 ms either way: the cadence, the refreshes each image is shown after, and the images a second.
 * The light and the middle loads' script and GPU times, read high, end past the slot of their
 * cadence: each image a refresh later; the heavy one's end within five refreshes, each image five
 * on.
 */
const LOADS = [
  { gpu: 8.87, cpu: 7.18, spacing: 2, delay: 3, rate: 60 },
  { gpu: 17.99, cpu: 7.41, spacing: 3, delay: 4, rate: 40 },
  { gpu: 32.74, cpu: 6.33, spacing: 5, delay: 5, rate: 24 },
] as const

test('the proof’s three loads behind a script time that sways 1.5 ms either way are each begun every fewest whole refreshes that hold them, each shown at one delay', () => {
  for (const { gpu, cpu, spacing, delay, rate } of LOADS) {
    const load = { hz: 120, gpu: fixed(gpu), cpu: (k: number) => spread(k, cpu - 1.5, 3) },
      at = `${gpu} ms of GPU behind ${cpu} ms of script`
    const shown = steadyOf(load, 7)
    assert.deepEqual(shown.delays, new Set([delay]), `${at}: each shown ${delay} on`)
    assert.deepEqual(shown.spaced, new Set([spacing]), `${at}: every ${spacing} refreshes`)
    assert.ok(shown.even, `${at}: shown as begun`)
    assert.ok(Math.abs(shown.rate - rate) < 0.5, `${at}: ${shown.rate} a second`)
  }
})

test('a script that sways past a refresh at 144 Hz is begun every second refresh, each image a refresh later: 8.9 ms of GPU behind 6 ± 0.8 ms', () => {
  const load = { hz: 144, gpu: fixed(8.9), cpu: (k: number) => spread(k, 5.2, 1.6) }
  const shown = steadyOf(load, 7)
  assert.ok(Math.abs(shown.rate - 72) < 0.5, `${shown.rate} a second`)
  assert.deepEqual(shown.spaced, new Set([2]))
  assert.deepEqual(shown.delays, new Set([3]))
  assert.ok(shown.even, 'shown as begun')
})

/**
 * Loads behind a CPU lead of 6 ms: each image a refresh later where its script and its work end
 * past the refresh its cadence's slot shows it at, at once where they end before it.
 */
const HELD = [
  [144, 7, 72, 3],
  [144, 10, 72, 3],
  [60, 20, 30, 2],
  [120, 9, 60, 2],
  [90, 12, 45, 2],
] as const

test('behind a CPU lead of 6 ms each image goes a refresh later where its script and work end past its slot, at one delay', () => {
  for (const [hz, gpu, rate, delay] of HELD) {
    const shown = steadyOf({ hz, gpu: fixed(gpu), cpu: fixed(6) }),
      at = `${gpu} ms at ${hz} Hz behind 6 ms: ${shown.rate} a second`
    assert.ok(Math.abs(shown.rate / rate - 1) < 0.015, `${at}, ${rate} asked`)
    assert.deepEqual(shown.delays, new Set([delay]), `${at}: each shown ${delay} on`)
    assert.ok(shown.even, `${at}: shown as begun`)
  }
})

/**
 * THE CPU LEAD'S BOUND. A frame begun on an idle device ends its script `c` and its GPU time `g`
 * on; the next, begun a short interval of `n = floor(s)` refreshes later and holding its submit,
 * waits for it and ends `c + 2g` after the first began, past its slot where `c + 2g + 1 ms >
 * 2(n + 1)` refreshes. The least spacing `s = (g + 1 ms) / period` is then shown at none of its
 * delays, and the pace takes the whole `ceil(s)` refreshes, each image a refresh later: 60 a second
 * for 14 ms at 120 Hz, where 95 % of the cost's rate is 63.3 — and 90 % of it, 60, holds. A bound
 * row falls 5 % under 90 % at most (13.5 ms at 120 Hz: 60 for 62.1, 3 % under); lower is a defect
 * of the law, not a bound.
 */
const BOUNDS = [
  [120, 13.5, 2, 3],
  [120, 14, 2, 3],
  [120, 22, 3, 4],
  [120, 30, 4, 5],
  [90, 20, 2, 3],
  [144, 12, 2, 3],
] as const

test('where the CPU lead keeps a frame held after a short interval past its slot, the whole refreshes above at one delay, 5 % under 90 % of the cost’s rate at most', () => {
  for (const [hz, gpu, whole, delay] of BOUNDS) {
    const shown = steadyOf({ hz, gpu: fixed(gpu), cpu: fixed(6) }),
      at = `${gpu} ms at ${hz} Hz behind 6 ms: ${shown.rate} a second`
    assert.deepEqual(shown.spaced, new Set([whole]), `${at}: every ${whole} refreshes`)
    assert.ok(shown.rate >= 0.95 * 0.9 * (1000 / (gpu + 1)), `${at}, the bound's floor`)
    assert.deepEqual(shown.delays, new Set([delay]), `${at}: each shown ${delay} on`)
  }
})

test('a cost of 31.8 ms that sways 5 % at 60 Hz behind 2 ms of script is shown at one delay, its images a refresh later at the whole two refreshes', () => {
  const shown = steadyOf({ hz: 60, gpu: (k) => spread(k, 30.2, 3.2), cpu: fixed(2) })
  assert.deepEqual(shown.spaced, new Set([2]))
  assert.deepEqual(shown.delays, new Set([3]), 'each shown three on')
  assert.ok(shown.even, 'shown as begun')
})

test('a cost whose high reading sways about the edge of a later delay keeps one delay: 20 ms ± 3.3 or 3.7 at 60 Hz behind 2 ms of script, in turn each second', () => {
  // The spread of the GPU time turns each second: its images still end within two refreshes.
  const period = 1000 / 60,
    gpu = (k: number) =>
      20 + (Math.floor((k * period) / 1000) % 2 ? 3.7 : 3.3) * (2 * spread(k, 0, 1) - 1)
  const shown = steadyOf({ hz: 60, gpu, cpu: fixed(2) }, 4, 12)
  assert.equal(shown.delays.size, 1, [...shown.delays].join(' '))
  assert.ok(Math.abs(shown.rate - 30) < 0.5, `${shown.rate} a second`)
  assert.deepEqual(shown.spaced, new Set([2]))
  assert.ok(shown.even, 'shown as begun')
})

test('a script past a refresh before 16 ms of GPU at 120 Hz is begun every third refresh, each image four on', () => {
  // 17 ms of work and its margin pass two refreshes; behind 8.5 ms of script it ends past three.
  const shown = steadyOf({ hz: 120, gpu: fixed(16), cpu: fixed(8.5) })
  assert.ok(Math.abs(shown.rate - 40) < 0.5, `${shown.rate} a second`)
  assert.deepEqual(shown.spaced, new Set([3]))
  assert.deepEqual(shown.delays, new Set([4]))
  assert.ok(shown.even, 'shown as begun')
})
