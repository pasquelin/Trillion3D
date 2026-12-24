// The engine's own render scale on the bench's page-scale drawing buffer, and the seeded GPU times it
// is judged on by its slowest frames. For `scaleTail.test.ts` and `scaleTailLive.test.ts`.
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { HZ120 } from './scaleFit.fixture.ts'
import { createDynamicResolution } from './dynamicResolution.ts'
import { steerTail, type TailWindow } from './scaleTail.ts'
import { createScaleControl } from './scaleControl.ts'

/** The bench's page-scale drawing buffer: its default fraction is half the display. */
const WIDTH = 4112,
  HEIGHT = 2294
export const FRACTION = 0.5
/** The scale's floor: √½ of the engine's fraction. */
export const FLOOR = FRACTION * Math.SQRT1_2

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

/** The guard's window alone on the drawing buffer, the settings' defaults. */
export function guardWindow() {
  return {
    s: FRACTION,
    max: FRACTION,
    bounds: { min: FLOOR, max: FRACTION },
    rules: resolveSettings(DYNAMIC_RESOLUTION_RULES, {}),
    dynamic: { ...createDynamicResolution(), size: 0, cost: { budgetShare: 1 } },
    aim: { tail: 0 },
    tail: undefined as TailWindow['tail'],
  }
}

/** `frames` GPU times of `gpu` read by the guard at 120 Hz under a frame cap of `capFloor` refreshes; the times, scales and aims per frame. */
export function guardRun(
  w: ReturnType<typeof guardWindow>,
  gpu: (s: number) => number,
  frames: number,
  capFloor = 1,
) {
  const times: number[] = [],
    scales: number[] = [],
    aims: number[] = []
  for (let f = 0; f < frames; f++) {
    const s = w.s,
      ms = gpu(s)
    // As the controller's history records it (`recordFrame`).
    Object.assign(w.dynamic, { newest: 0, size: 1, refreshMs: HZ120 })
    w.dynamic.gpuMs[0] = ms
    w.dynamic.fractions[0] = s
    if (steerTail(w, capFloor)) w.s = w.tail!.s
    times.push(ms)
    scales.push(s)
    aims.push(w.aim.tail)
  }
  return { times, scales, aims }
}
