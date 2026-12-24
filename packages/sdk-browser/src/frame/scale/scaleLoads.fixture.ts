// A load on the engine's own render scale, played on the controller with `dynamicResolutionFasterCadence` on and off, for
// `scaleTailLoads.test.ts`, `scaleTailMargins60.test.ts` and `scaleTailMargins120.test.ts`.
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'
import { FRACTION, guardedControl } from './scaleTail.fixture.ts'

/** The share of its last cost a load begins at: as it ends, risen to it, or fallen to it. */
export const SHAPES = { steady: 1, rising: 0.7, falling: 1.4 }
type Rules = Partial<ReturnType<typeof guardedControl>['rules']>
/** The milliseconds no scale shortens, and those of the pixels at the engine's fraction. */
export type Load = readonly [number, number]

/** The load `[fixed, part]`, up to 4 % of noise, on the guard under `rules` for twice `settled` frames, from the share `begins` of
 *  its cost to the whole over a quarter of the first half: past that half, the refreshes an image is shown, its mean scale,
 *  the changes of the scale and those that lowered it. */
export function played(
  rules: Rules,
  [fixed, part]: Load,
  { settled = 1500, refresh = HZ120, begins = 1 } = {},
) {
  const control = guardedControl(),
    random = mulberry32(1663)
  Object.assign(control.rules, rules)
  const gone = (f: number) => Math.min(1, Math.max(0, (f / settled - 0.5) * 4))
  const gpu = (s: number, f: number) =>
    (begins + (1 - begins) * gone(f)) *
    (fixed + part * (s / FRACTION) ** 2) *
    (0.96 + 0.08 * random())
  // The frame's margin is time the display needs beside the GPU's: a frame over it is a frame late.
  const device = { gpu, other: () => FRAME_MARGIN_MS }
  const run = simulate(control, 2 * settled, device, undefined, refresh)
  const scales = run.scales.slice(settled),
    refreshes = run.shown.map((n, i) => Math.max(n, run.cadences[i]!)).slice(settled)
  return {
    refreshes: mean(refreshes),
    scale: mean(scales),
    changes: scales.filter((s, i) => i > 0 && s !== scales[i - 1]).length,
    falls: scales.filter((s, i) => i > 0 && s < scales[i - 1]!).length,
  }
}

/** The loads the review of the setting found slower, held at the floor or changing without end, and those at the edge of a cadence. */
const HARD: Load[] = [
  [7, 16],
  [10, 16],
  [18, 16],
  [24, 0.5],
  [24, 16],
  [28, 8],
  [31, 3],
  [32.2, 0.5],
]

/** Where the setting on falls short of the setting off at a headroom of `headroom` %, for each change threshold, shape and load of `loads`: a line a gap,
 *  the refreshes and the scale off, then on. A gap is an image 2 % slower at least; as many refreshes and a scale 5 % smaller,
 *  though the slowest frames leave an eighth of the cadence's budget free; or a scale lowered more than twice once the
 *  load is settled, and more often than off. */
export function gaps(refresh: number, headroom: number, loads = HARD) {
  const found: string[] = []
  for (const threshold of [2, 10, 20])
    for (const [shape, begins] of Object.entries(SHAPES))
      for (const load of loads) {
        const rules = {
          dynamicResolutionHeadroomPercent: headroom,
          dynamicResolutionChangePercentThreshold: threshold,
        }
        const as = { refresh, begins, settled: 2500 }
        const off = played(rules, load, as),
          on = played({ ...rules, dynamicResolutionFasterCadence: true }, load, as)
        const slowest = 1.036 * (load[0] + load[1] * (on.scale / FRACTION) ** 2)
        const free = slowest < 0.875 * (Math.round(on.refreshes) * refresh - FRAME_MARGIN_MS)
        const slower = on.refreshes > off.refreshes * 1.02,
          fewer = on.refreshes > off.refreshes - 0.02 && on.scale < off.scale * 0.95 && free,
          hunts = on.falls > Math.max(2, off.falls * 1.1)
        if (slower || fewer || hunts) {
          const of = (r: typeof on) => `${r.refreshes.toFixed(2)} at ${r.scale.toFixed(2)}`
          found.push(`${threshold} % ${shape} ${load.join('+')}: ${of(off)}, ${of(on)}`)
        }
      }
  return found
}
