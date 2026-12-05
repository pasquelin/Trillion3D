// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1664): the split held and a load whose split changes —
// a fixed part that drifts, a step's split, a split changed at the same total — is followed
// (`scaleSteady.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { createFramePace } from '../framePace.ts'
import { SAMPLE_MS } from '../framePaceWindow.ts'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'
import { aimScale } from './scaleAim.ts'
import { HZ120, simulate, steadyLoad } from './scaleFit.fixture.ts'
import {
  controlOf,
  played,
  rateOf,
  rungOf,
  SEEDS,
  SETTLE_MS,
  settledScales,
} from './scaleSteady.fixture.ts'
import { createScaleWindow } from './scaleWindow.ts'

/** The 85 % load of the noise law (`scaleSteadyNoise.test.ts`), at 120 Hz. */
const FIXED = 14.88,
  PIXEL = 2.63

/** The 85 % load at 3 % noise of `seed`, settled for a minute, then `split(t)`, its fixed part and
 *  part per pixel `t` s after, for `seconds` more: the last time, s after the change, at which a
 *  frame was off the scale or the cadence a fresh start on the load it ends as settles at — more
 *  than one 2 % rung off its scale, or at another cadence —, and that load told. */
function followed(
  seed: number,
  split: (t: number, held: number) => [number, number],
  seconds: number,
) {
  const control = controlOf({ fixed: FIXED, perPixel: PIXEL, refresh: HZ120 }),
    clock = { now: 0, frame: 0 },
    random = mulberry32(seed),
    perSecond = 1000 / HZ120
  let from = Infinity,
    held = 1
  const gpu = (s: number) => {
    const [fixed, perPixel] =
      clock.now < from ? [FIXED, PIXEL] : split((clock.now - from) / 1000, held)
    return (fixed + perPixel * s * s) * (1 + 0.03 * (2 * random() - 1))
  }
  held = simulate(control, 60 * perSecond, { gpu, lag: 2 }, clock, HZ120).scales.at(-1)!
  from = clock.now
  const after = simulate(control, seconds * perSecond, { gpu, lag: 2 }, clock, HZ120),
    [fixed, perPixel] = split(Infinity, held),
    fresh = played({ fixed, perPixel, refresh: HZ120, noise: 0.03, seed }),
    scales = settledScales(fresh),
    rung = rungOf(scales.reduce((a, b) => a + b, 0) / scales.length),
    cadence = Math.round(1000 / HZ120 / rateOf(fresh, SETTLE_MS, HZ120))
  let last = 0
  for (let i = 0; i < after.scales.length; i++)
    if (Math.abs(rungOf(after.scales[i]) - rung) > 1 || after.cadences[i] !== cadence)
      last = (after.at[i] - from) / 1000
  return { last, load: `${fixed.toFixed(2)} + ${perPixel.toFixed(2)}·s², seed ${seed}` }
}

// Measured (#1664): the fixed part's drift is absorbed into the part per pixel while it lasts — the
// times at the scale held tell the two apart no better —, the scale sinking toward its least; once
// the least's frame misses the cadence, the slower one is taken and the scale filled. Followed 18 to
// 31 s after the drift began, 13 to 22 s on the code before the split was held against a vaguer
// line. Its contradiction held a while, the line then adopted, followed in 18 to 23 s but failed
// the next law on 5 seeds.
test('a fixed part that drifts 1.5 ms over 20 s, the part per pixel the same: within 15 s of the drift’s end, where a fresh start on the new load settles', () => {
  const late = SEEDS.map((seed) =>
    followed(seed, (t) => [FIXED + 1.5 * Math.min(t / 20, 1), PIXEL], 60),
  ).filter((run) => run.last > 35)
  assert.deepEqual(late, [])
})

// Before the cure (#1664): a split held with a vaguer line's contradiction replaced it (its line
// adopted) or forgot the load, the sums mixing the two: 2 rungs off a fresh start on 4 to 5 of the
// 12 seeds for good, one held at the proportional model with no move left to tell the split again.
test('a split that changes at the same total at the scale held, then a part per pixel 20 % heavier: within 10 s of that move, where a fresh start on the new load settles', () => {
  const late = SEEDS.map((seed) =>
    followed(
      seed,
      (t, held) => [12, (PIXEL + (FIXED - 12) / (held * held)) * (t >= 30 ? 1.2 : 1)],
      90,
    ),
  ).filter((run) => run.last > 40)
  assert.deepEqual(late, [])
})

/** A pace holding `spacing` refreshes, its costs read `gpu` ms of GPU time on average. */
function paceAt(spacing: number, gpu = 10) {
  const pace = createFramePace()
  pace.spacing = spacing
  Object.assign(pace.reading, { work: gpu, gpuMean: gpu, gpu, cpuMean: 2, cpu: 2 })
  pace.costs.count = 3
  return pace
}

// Before the cure (#1664): a failed step's split carried no error, 0, which no line measured as
// well or better could pass, and which the aim read as exact: the step's 6.53 ms held till the
// times under it forgot the load, its sums with it — no spread left to tell 5.5, 0 ± 0 at the end.
test('a failed step’s split, then frames at scales far apart: the line they tell replaces it', () => {
  for (const noiseMs of [0, 0.3]) {
    const auto = { auto: true, min: 0.5, max: 1 },
      f = createScaleWindow(auto),
      h = f.dynamic,
      a = f.aim
    h.cost.noiseMs = noiseMs
    // A step from two refreshes to one, judged failed (`scaleAim.test.ts`): 9 ms at full scale and
    // 8.4 at 0.87 of it, a split of 6.53 + 2.47·s² learnt from the two.
    aimScale(a, paceAt(3), auto, 0.5, 30, HZ120, 1, 0)
    aimScale(a, paceAt(2), auto, 0.8, 15, HZ120, 1, 100)
    // 9 ms at full scale kept half a window before the step, the pace just at two refreshes.
    const kept = paceAt(2, 9)
    kept.changedAt = 2000
    aimScale(a, kept, auto, 1, 9, HZ120, 1, 2000)
    aimScale(a, paceAt(2, 9), auto, 1, 9, HZ120, 1, 3000)
    for (const [at, ms] of [
      [SAMPLE_MS / 2, 9.6],
      [SAMPLE_MS - 1, 9.6],
      [SAMPLE_MS, 6],
    ])
      aimScale(a, paceAt(1), auto, 0.87, ms, HZ120, 1, 3000 + at)
    assert.ok(
      Math.abs(h.cost.fixedMs - 6.53) < 0.01,
      `${noiseMs}: the step's split, ${h.cost.fixedMs}`,
    )
    // The load, 5.5 + 3.5·s² with 3 % noise, drawn at full scale and at 0.7.
    const gpu = steadyLoad(5.5, 3.5, 0.03, 1),
      draw = (s: number, frames: number) => {
        for (let i = 0; i < frames; i++) {
          recordFrame(h, f, gpu(s), s)
          refreshFraction(h, f)
        }
      }
    Object.assign(h, { budgetMs: 2 * HZ120, ignore: 0 })
    draw(1, 256)
    draw(0.7, 256)
    assert.ok(
      Math.abs(h.cost.fixedMs - 5.5) < 4 * h.cost.fixedErrorMs && h.cost.fixedErrorMs < 0.3,
      `${noiseMs}: ${h.cost.fixedMs} ± ${h.cost.fixedErrorMs}`,
    )
  }
})
