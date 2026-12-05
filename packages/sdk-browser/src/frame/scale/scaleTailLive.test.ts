// The guard on its slowest frames switched on while the page runs (`dynamicResolutionFasterCadence`,
// `scaleTail.ts`): a page shown at 40 images a second by its slowest frames reaches 60 within a few
// seconds of the switch, as one that opened with it. Set from a page's panel after the world opened,
// it stayed at 40 for ten seconds: the tail began to read the GPU times only once switched on, aimed
// at 30 first and waited a whole tail before each cadence.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { imagesPerSecond, run } from '../cadence.fixture.ts'
import { createScaleControl } from './scaleControl.ts'

/** The bench's page-scale drawing buffer: its default fraction is half the display. */
const WIDTH = 4112,
  HEIGHT = 2294,
  FRACTION = 0.5
/** The page as the browser runs it: 7 ms of script a frame, a present of 0.3 ms. */
const PAGE = { steer: true, cpu: () => 7, present: 0.3 }

/** GPU times at the fraction of median 14 ms and 95th percentile 17.5 ms, log-normal, seeded,
 *  going as the area drawn. */
function series(seed = 1663) {
  const random = mulberry32(seed),
    sigma = Math.log(17.5 / 14) / 1.645
  return (_k: number, s: number) => {
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
    return 14 * Math.exp(sigma * z) * (s / FRACTION) ** 2
  }
}

/** The engine's own fraction on the drawing buffer, no budget named. */
function guarded() {
  const control = createScaleControl(undefined)
  control.fit(WIDTH, HEIGHT)
  control.rules.dynamicResolutionFrameTimeBudgetMs = 0
  return control
}

/** `seconds` of the page, one second a run, the setting written to `on` before each second from
 *  `from` on (a panel rewriting it); the images a second shown in each. */
function play(seconds: number, from: number, rewrite: boolean, seed = 1663) {
  const control = guarded(),
    gpu = series(seed),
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
