// The guard on its slowest frames switched on while the page runs (`dynamicResolutionFasterCadence`,
// `scaleTail.ts`): a page shown at 40 images a second by its slowest frames reaches 60 within a few
// seconds of the switch, as one that opened with it. Set from a page's panel after the world opened,
// it stayed at 40 for ten seconds: the tail began to read the GPU times only once switched on, aimed
// at 30 first and waited a whole tail before each cadence.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagesPerSecond, run } from '../cadence.fixture.ts'
import { guardedControl, series } from './scaleTail.fixture.ts'

/** The page as the browser runs it: 7 ms of script a frame, a present of 0.3 ms. */
const PAGE = { steer: true, cpu: () => 7, present: 0.3 }

/** `seconds` of the page, one second a run, the setting written to `on` before each second from
 *  `from` on (a panel rewriting it); the images a second shown in each. */
function play(seconds: number, from: number, rewrite: boolean, seed = 1663) {
  const control = guardedControl(),
    // 14 ms at the median, 17.5 at the 95th percentile.
    cost = series(14, 17.5, seed),
    gpu = (_k: number, s: number) => cost(s),
    at = { refresh: 0, free: 0 },
    rates: number[] = [],
    scales: number[] = []
  for (let second = 0; second < seconds; second++) {
    if (second === from || (rewrite && second > from))
      control.rules.dynamicResolutionFasterCadence = true
    rates.push(Math.round(imagesPerSecond(run(control, 1, gpu, at, PAGE).shown)))
    scales.push(control.wanted())
  }
  return { rates, scales }
}

test('switched on after ten seconds at 40 images a second, the guard shows 60 within three seconds, on every seed', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { rates } = play(20, 10, false, seed)
    assert.ok(
      rates.slice(4, 10).every((n) => n <= 41),
      `seed ${seed}: at 40 before the switch, ${rates}`,
    )
    assert.ok(
      rates.slice(13).every((n) => n >= 58),
      `seed ${seed}: at 60 from three seconds after it, ${rates}`,
    )
  }
})

test('the setting written again every second changes nothing: the tail is not forgotten', () => {
  const once = play(20, 10, false),
    rewritten = play(20, 10, true)
  assert.deepEqual(rewritten, once)
})
