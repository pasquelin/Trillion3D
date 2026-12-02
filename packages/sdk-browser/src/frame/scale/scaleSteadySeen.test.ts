// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1611): a fixed part over the budget, and the case
// seen in the web editor's view (`scaleSteady.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { HZ120, HZ60, refreshControl, simulate } from './scaleFit.fixture.ts'
import {
  breaking,
  controlOf,
  hunts,
  type Load,
  type Played,
  played,
  rateOf,
  RUNG,
  rungOf,
  seeded,
  SEEN,
  SETTLE_MS,
  settledScales,
  told,
  TOTALS,
} from './scaleSteady.fixture.ts'

/** Loads whose fixed part alone is at or above a cadence's budget less its headroom (the target
 *  the fit aims at), the next slower cadence met at full scale: at 120 Hz 9 ms over a refresh's
 *  7.5, 14 ms in all within two's 15; at 60 Hz 17 ms over 15, 27 within 30, and the grid's load
 *  between two cadences with 75 % fixed, 31.25 ms over two refreshes' 30, 41.67 within three's 45;
 *  the seen load held at 60 images a second by the page's cap, 15.5 ms over two refreshes' 15,
 *  15.98 at the view's most shown as fast. Noise-free and with 3 % noise. */
const OVER_BUDGET: Load[] = [
  { fixed: 9, perPixel: 5, refresh: HZ120 },
  { fixed: 17, perPixel: 10, refresh: HZ60 },
  { fixed: 0.75 * TOTALS.between * HZ60, perPixel: 0.25 * TOTALS.between * HZ60, refresh: HZ60 },
  { ...SEEN, noise: 0, cap: 60 },
].flatMap((load) => [load, { ...load, noise: 0.03 }])

/** The longest a learning move may take, ms — the engine holds it `HOLD_MS` at most
 *  (`dynamicResolution.ts`), and the fit's next moves end it after: two levels
 *  close to each other take that long to tell through the noise — the seen load held at 60 a second
 *  with 3 % noise, its move from 0.69 to 0.67, 6.45 s at the most over the seeds. */
const LEARNING_MS = 7_000

// Before the cure: each sinks to the bounds' least (0.50, 0.43) before the pace slows, and the seen load
// held at 60 images a second stays there, for frames that full scale shows as fast.
// The first move, sized on no fixed part, is how the fixed part is told from a part per pixel: it is
// bounded — over within `LEARNING_MS`, never under the bounds' least —, and from the moment the scale
// settled (the first minute, as the other laws read it) the scale holds its most.
test('a fixed part at or above the budget: the scale does not go lower for it', () => {
  const most = (load: Load) => (typeof load.bounds === 'object' ? (load.bounds.max ?? 1) : 1)
  assert.deepEqual(
    breaking(seeded(OVER_BUDGET), (run, load) => {
      const top = most(load) * (1 - RUNG),
        least = controlOf(load).bounds.min,
        learning = run.scales.every((s, i) => s >= top || run.at[i] - run.start < LEARNING_MS)
      return learning && minOf(run.scales) >= least && minOf(settledScales(run)) >= top
    }),
    [],
  )
})

// Before the cure: the start-up hold kept the level it moved to till the split was told or 4 s
// passed, its frames all late meanwhile: 12·s² ms, then 40·s² from the move on, held at 0.79 for
// 4 s of frames five refreshes long at 120 Hz.
test('a load that jumps during the start-up hold, its frames a refresh or more past their budget: the scale drops within a second, no wait for the hold’s end', () => {
  const control = refreshControl('auto'),
    clock = { now: 0, frame: 0 }
  let jumped = Infinity
  const gpu = (s: number) => {
    if (s < 1 && jumped === Infinity) jumped = clock.now
    return (clock.now >= jumped ? 40 : 12) * s * s
  }
  const { scales, at } = simulate(control, 5 * 120, { gpu, lag: 2 }, clock, HZ120),
    moved = scales.findIndex((s) => s < 1),
    dropped = scales.findIndex((s, i) => i > moved && s < scales[moved])
  assert.ok(moved > 0, 'the hold’s move')
  assert.ok(
    dropped > 0 && at[dropped] - at[moved] < 1000,
    `held at ${scales[moved].toFixed(3)} for ${((dropped > 0 ? at[dropped] : clock.now) - at[moved]).toFixed(0)} ms`,
  )
})

// Before the cure the three loads hunted free to step, and settled with the step held off by the
// page's frame cap at the cadence they hold: the step moved them.
test('no step toward a faster cadence, the page’s frame cap at the one the load holds: the loads that hunted end at the same scale and cadence free to step, so the step no longer moves them', () => {
  const between = TOTALS.between * HZ120,
    hunted: Load[] = [
      { fixed: 0.75 * between, perPixel: 0.25 * between, refresh: HZ120 },
      { fixed: 0.75 * between, perPixel: 0.25 * between, refresh: HZ120, noise: 0.03 },
      SEEN,
    ],
    /** A run once settled: the scale it holds, its rung, and its images a second. */
    end = (load: Load, run: Played) => {
      const settled = settledScales(run)
      return [
        hunts(run),
        Math.round(rungOf(minOf(settled))),
        Math.round(rungOf(maxOf(settled))),
        Math.round(rateOf(run, SETTLE_MS, load.refresh)),
      ]
    }
  for (const load of seeded(hunted)) {
    const held = { ...load, cap: 40 }
    assert.deepEqual(
      end(load, played(load)),
      end(held, played(held)),
      `free: ${told(load, played(load))}; held: ${told(held, played(held))}`,
    )
    assert.equal(hunts(played(load)), false, told(load, played(load)))
  }
})

test('the case seen without noise, once settled, swings no lower than a step’s floor under its most', () => {
  const still = { ...SEEN, noise: 0 },
    run = played(still),
    // A step takes a quarter of the pixels at most (`scaleAim.ts` `STEP`).
    floor = 0.69 * Math.sqrt(0.75)
  assert.ok(minOf(settledScales(run)) >= floor - 1e-9, told(still, run))
})

// Before the cure: 267 s at 0.43, then 0.69 -> 0.43 -> 0.69 every 5 to 26 s, about 46 images a second.
test('the case seen, 15.5 ms fixed and 1 ms per pixel at full scale, 0.43 to 0.69 of the view, 120 Hz, 5 % noise: once settled the drawn size holds within one 2 % rung, on every seed', () => {
  assert.deepEqual(
    breaking(seeded([SEEN]), (run) => {
      const settled = settledScales(run)
      return maxOf(settled) <= minOf(settled) * (1 + RUNG)
    }),
    [],
  )
})
