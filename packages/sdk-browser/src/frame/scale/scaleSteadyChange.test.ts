// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1611): a load that changes once settled, drifts, or
// steps — the scale follows it (`scaleSteady.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'
import {
  changesPast,
  controlOf,
  type Load,
  type Played,
  play,
  played,
  rateOf,
  RUN_MS,
  RUNG,
  rungOf,
  SEEDS,
  SETTLE_MS,
  settledScales,
  told,
} from './scaleSteady.fixture.ts'

test('a load that gets heavier or lighter after it settled: the scale follows within the change period, then holds', () => {
  for (const share of [0.25, 0.5]) {
    // 10 ms at full scale on a 120 Hz display, then 30 % more per pixel, then 30 % less.
    const load = (perPixel: number): Load => ({ fixed: share * 10, perPixel, refresh: HZ120 }),
      first = load((1 - share) * 10),
      control = controlOf(first),
      clock = { now: 0, frame: 0 }
    assert.deepEqual(
      changesPast(play(first, control, clock), RUN_MS - SETTLE_MS),
      [],
      `${share}: settled first`,
    )
    for (const [perPixel, way] of [
      [(1 - share) * 13, -1],
      [(1 - share) * 7, 1],
    ] as const) {
      const from = control.wanted(),
        run = play(load(perPixel), control, clock),
        // The change period's GPU times, the two read late, and the image drawn after the change.
        within = control.rules.dynamicResolutionChangePeriod + 2 + 1
      assert.equal(
        Math.sign(run.scales[within] - from),
        way,
        `${share}: ${from} to ${run.scales[within]} by its ${within}th image`,
      )
      assert.deepEqual(changesPast(run, RUN_MS - SETTLE_MS), [], `${share}: then held`)
    }
  }
})

/** Where `load` ends once settled: the 2 % rung of its scale and the refreshes an image takes. */
function endOf(load: Load, run: Played) {
  const settled = settledScales(run)
  return {
    rung: rungOf((minOf(settled) + maxOf(settled)) / 2),
    refreshes: 1000 / load.refresh / rateOf(run, SETTLE_MS, load.refresh),
  }
}

/** Loads at 120 Hz that change after the first settled: lighter per pixel; a fixed part the next
 *  load has none of, heavier or lighter in all. Not all fixed then all per pixel at the same time:
 *  a load that costs the same at the scale held is told from the one before only by a move, and the
 *  engine does not move a steady scale to find out. */
const CHANGED: [Load, Load][] = [
  [
    { fixed: 0, perPixel: 80, refresh: HZ120 },
    { fixed: 0, perPixel: 20, refresh: HZ120 },
  ],
  [
    { fixed: 16, perPixel: 4, refresh: HZ120 },
    { fixed: 1, perPixel: 25, refresh: HZ120 },
  ],
  [
    { fixed: 16, perPixel: 4, refresh: HZ120 },
    { fixed: 1, perPixel: 7, refresh: HZ120 },
  ],
]

// Before the cure: 0 + 80·s² then 0 + 20·s² ends at full scale at 40 images a
// second where a fresh start shows 120 at 0.61; 16 + 4·s² then 1 + 25·s² ends at 0.935 and 40 a
// second against 120 at 0.51, then 1 + 7·s² at 60 against 120: the learnt fixed part stayed.
// A lighter scene does not trade more than a quarter of its pixels for a faster cadence: where the
// fresh start's cadence lies beyond one step of the one held, the changed run keeps it and fills it.
test('a load that changes after it settled ends where a fresh start on the new load ends, or, where that cadence lies beyond a step of a quarter of the pixels, keeps its cadence and fills it: within one rung of its scale and one refresh of its cadence', () => {
  const wrong = CHANGED.flatMap(([first, next]) => {
    const control = controlOf(first),
      clock = { now: 0, frame: 0 }
    play(first, control, clock)
    const after = endOf(next, play(next, control, clock)),
      fresh = endOf(next, played(next)),
      { min, max } = control.bounds,
      // The scale the fit gives a cadence of `k` refreshes on the new load: its interval less the
      // headroom, the fixed part off, over the part per pixel, within the bounds.
      fitted = (k: number) =>
        Math.min(
          max,
          Math.max(
            min,
            Math.sqrt(
              Math.max(
                0,
                k * next.refresh * (1 - control.rules.dynamicResolutionHeadroomPercent / 100) -
                  next.fixed,
              ) / next.perPixel,
            ),
          ),
        ),
      held = Math.round(after.refreshes),
      scale = (1 + RUNG) ** after.rung,
      asFresh =
        Math.abs(after.rung - fresh.rung) <= 1 && Math.abs(after.refreshes - fresh.refreshes) <= 1,
      // Kept and filled: its scale the fit's for its cadence, the next faster one beyond a step.
      kept =
        Math.abs(after.rung - rungOf(fitted(held))) <= 1 &&
        held > 1 &&
        fitted(held - 1) < scale * Math.sqrt(0.75)
    return asFresh || kept
      ? []
      : [
          `${told(first, played(first))} then ${next.fixed} + ${next.perPixel}·s²: rung ` +
            `${after.rung.toFixed(1)}, ${after.refreshes.toFixed(2)} refreshes an image; fresh ` +
            `${fresh.rung.toFixed(1)}, ${fresh.refreshes.toFixed(2)}; the fit's at ${held}: rung ` +
            `${rungOf(fitted(held)).toFixed(1)}, at ${held - 1}: ${fitted(held - 1).toFixed(3)}`,
        ]
  })
  assert.deepEqual(wrong, [])
})

/** The late frames of the drift and the step laws before the band (7ba9d7c1d5), by load of `NEAR`
 *  over its 12 seeds; the laws allow one more a seed, the margin of a frame the noise makes late. */
const DRIFT_LATE = [77, 42],
  STEP_LATE = [0, 4]

/** Loads at 120 Hz whose fixed part nears the budget of 60 images a second, where the band holds
 *  the most: the 85 % load of the noise law, and 15 + 2·s². */
const NEAR: Load[] = [
  { fixed: 14.88, perPixel: 2.63, refresh: HZ120 },
  { fixed: 15, perPixel: 2, refresh: HZ120 },
]

/** `load` settled for a minute of its frames at 3 % noise, read two images late, then its part per
 *  pixel `grown(t)` times what it was `t` s after: per frame after, whether it was shown late (past
 *  the cadence the pace held), the cadence held then, and its scale; the scale before and its
 *  cadence. */
function grows(load: Load, seed: number, grown: (t: number) => number, seconds: number) {
  const control = controlOf(load),
    clock = { now: 0, frame: 0 },
    random = mulberry32(seed),
    perSecond = 1000 / load.refresh
  let from = Infinity
  const gpu = (s: number) =>
    (load.fixed + load.perPixel * grown(Math.max(0, clock.now - from) / 1000) * s * s) *
    (1 + 0.03 * (2 * random() - 1))
  const before = simulate(control, 60 * perSecond, { gpu, lag: 2 }, clock, load.refresh)
  from = clock.now
  const after = simulate(control, seconds * perSecond, { gpu, lag: 2 }, clock, load.refresh),
    tail = before.scales.slice(-5 * perSecond)
  return {
    late: after.shown.filter((n, i) => n > after.cadences[i]).length,
    cadences: after.cadences,
    scales: after.scales,
    settled: tail.reduce((a, b) => a + b, 0) / tail.length,
    cadence: before.cadences.at(-1)!,
  }
}

// With the band (#1611, withdrawn): a move was refused inside the uncertainty of the model's
// suggestion, 11 to 16 % of the scale on these loads; on a slow drift the scale stood still till its
// frames were late, 530 and 1004 late frames on these runs against 77 and 42 before it.
test('a slow drift of the part per pixel, 1 % more each second for a minute: followed, no more late frames than before the band', () => {
  const over = NEAR.flatMap((load, i) => {
    const late = SEEDS.map((seed) => grows(load, seed, (t) => 1 + 0.01 * Math.min(t, 60), 75).late)
    return late.reduce((a, b) => a + b, 0) <= DRIFT_LATE[i] + SEEDS.length
      ? []
      : [`${load.fixed} + ${load.perPixel}·s²: ${late.join(', ')} late frames, seeds 1 to 12`]
  })
  assert.deepEqual(over, [])
})

// With the band (#1611, withdrawn): a 5 % heavier part per pixel moved no 85 % load, and 15 + 2·s²
// on some seeds only, after up to 22 s: 33 late frames on these runs against 4 before it, and on
// other noise's draws a seed at full scale and 40 images a second.
test('a part per pixel 5 % heavier at once: no cadence lost, no more late frames than before the band', () => {
  const wrong = NEAR.flatMap((load, i) => {
    const runs = SEEDS.map((seed) => grows(load, seed, () => 1.05, 20)),
      late = runs.map((run) => run.late),
      lost = runs.map((run) => run.cadences.filter((k) => k !== run.cadence).length)
    return late.reduce((a, b) => a + b, 0) <= STEP_LATE[i] + SEEDS.length &&
      lost.every((n) => n === 0)
      ? []
      : [
          `${load.fixed} + ${load.perPixel}·s²: ${late.join(', ')} late frames, ` +
            `${lost.join(', ')} off the cadence, seeds 1 to 12`,
        ]
  })
  assert.deepEqual(wrong, [])
})
