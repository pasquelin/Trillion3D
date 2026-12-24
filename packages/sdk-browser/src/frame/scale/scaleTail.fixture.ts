// The engine's own render scale on the bench's page-scale drawing buffer, and the seeded GPU times it
// is judged on by its slowest frames. For `scaleTail.test.ts` and `scaleTailLive.test.ts`.
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { createScaleControl } from './scaleControl.ts'

/** The bench's page-scale drawing buffer: its default fraction is half the display. */
const WIDTH = 4112,
  HEIGHT = 2294
export const FRACTION = 0.5

/** GPU times at the fraction of median `p50` and 95th percentile `p95`, ms, log-normal, from the
 *  seeded generator of `seed`, going as the area drawn: the same series on every run. */
export function series(p50: number, p95: number, seed = 1663) {
  const random = mulberry32(seed),
    sigma = Math.log(p95 / p50) / 1.645
  return (s: number) => {
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
    return p50 * Math.exp(sigma * z) * (s / FRACTION) ** 2
  }
}

/** A controller of the engine's own fraction on the drawing buffer, no budget named. */
export function guardedControl() {
  const control = createScaleControl(undefined)
  control.fit(WIDTH, HEIGHT)
  control.rules.dynamicResolutionFrameTimeBudgetMs = 0
  return control
}
