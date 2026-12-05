// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1611): the settling and the noise — the grid's loads
// settle and hold through their noise, at any read-back lag (`scaleSteady.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'
import { HZ120, HZ60, steadyLoad } from './scaleFit.fixture.ts'
import { createScaleWindow } from './scaleWindow.ts'
import {
  breaking,
  grid,
  hunts,
  played,
  seeded,
  settles,
  SETTLE_CHANGES,
  SETTLE_MS,
  SEEDS,
  SEEN,
  told,
} from './scaleSteady.fixture.ts'

for (const [hz, refresh] of [
  [120, HZ120],
  [60, HZ60],
] as const) {
  // Before the cure: at both refreshes the loads between two cadences with a fixed part take 7 and 9
  // changes (each fit falls short); at 120 Hz the one with 75 % hunts 1.00 <-> 0.87 for good.
  test(`a fixed part of 0, 25, 50 and 75 % of the budget at ${hz} Hz: the scale settles within 6 changes, then no change in 60 s`, () => {
    const loads = [...grid(refresh, 0, 2), ...grid(refresh, 0, 0)]
    assert.deepEqual(breaking(loads, settles), [])
  })
}

// Before the cure: at 120 Hz the load between two cadences with 75 % fixed hunts 1.00 <-> 0.87, the step
// tried and undone every 34 s once its waits reach 32 s.
test('a steady load with 3 % noise on the GPU time: no change larger than 3 % once settled', () => {
  const loads = seeded(
    [HZ120, HZ60].flatMap((refresh) => [...grid(refresh, 0.03, 2), ...grid(refresh, 0.03, 0)]),
  )
  assert.deepEqual(
    breaking(loads, (run) => !hunts(run)),
    [],
  )
})

// Before the cure (#1664): a fixed part of 85 % held at 60 a second leaves about 1.2 ms to the
// pixels; the part per pixel read off the line at the browse's scales swung 8 % with the few frames
// drawn since a move, the scale 4 %, every few seconds — and a line from that small move, 20 times
// vaguer than the split held, passed for its contradiction at last (seed 1, at 66 s: 14.90 ± 0.04
// replaced by 12.04 ± 0.70, the cadence eaten, the scale lifted to its most): 11 of the 12 seeds
// dropped more than 3 % once settled, up to 7 times.
test('a fixed part of 85 % of the budget with 3 % noise on the GPU time: no change larger than 3 % once settled', () => {
  assert.deepEqual(
    breaking(
      seeded([{ fixed: 14.88, perPixel: 2.63, refresh: HZ120, noise: 0.03 }]),
      (run) => !hunts(run),
    ),
    [],
  )
})

// Before the cure: the fixed part's error read every frame as weighing alike, while a move's frames,
// the newest, weigh the most — about √2 too small just after it. A split told from a handful of
// them, vaguer than the one held, passed for its contradiction in 1.2 % of the moves (2 of these
// 240; seed 3 of the 85 % load's law above, at 167 s: 14.95 ± 0.06 replaced by 14.09 ± 0.50, the cadence
// eaten, the scale lifted to its most, then a panic down to 0.61).
test('a settled split, on a move of the scale: no vaguer split replaces it', () => {
  // The 85 % load above, its model's own steps: the split learnt from full scale and
  // 0.70, settled 3000 frames at 0.70, then the scale moved between 0.70 and 0.648 — the move seed 3
  // made —, each move followed by 3000 frames.
  const replaced: string[] = []
  for (const seed of SEEDS) {
    const f = createScaleWindow({ auto: true, min: 0.5, max: 1 }),
      h = f.dynamic,
      gpu = steadyLoad(14.88, 2.63, 0.03, seed),
      draw = (s: number, frames: number) => {
        for (let i = 0; i < frames; i++) {
          recordFrame(h, f, gpu(s), s)
          refreshFraction(h, f)
        }
      }
    Object.assign(h, { budgetMs: 2 * HZ120, ignore: 0 })
    draw(1, 256)
    draw(0.7, 3000)
    for (let move = 0; move < 20; move++) {
      const { fixedMs, fixedErrorMs } = h.cost
      for (let i = 0; i < 3000; i++) {
        draw(move % 2 ? 0.7 : 0.648, 1)
        if (h.cost.fixedErrorMs > fixedErrorMs) {
          const { fixedMs: to, fixedErrorMs: error } = h.cost
          replaced.push(
            `seed ${seed}, move ${move}: ${fixedMs.toFixed(3)} ± ${fixedErrorMs.toFixed(3)} replaced by ${to.toFixed(3)} ± ${error.toFixed(3)}, ${i + 1} frames in`,
          )
          break
        }
      }
    }
  }
  assert.deepEqual(replaced, [])
})

// Before the cure: the at-the-floor branch held the aim at 30 a second, the pace's own 20 and 15
// in turn, 71 flips over 341 s at the floor (#1611, the second review).
test('a least frame past the slowest cadence’s interval: the cadence the pace holds there, no flip once settled', () => {
  // 60 Hz, 46.75 + 8.25·s²: 48.8 ms at the floor, past the 33.3 ms of 30 a second.
  const loads = seeded([{ fixed: 46.75, perPixel: 8.25, refresh: HZ60, noise: 0.03 }])
  assert.deepEqual(
    breaking(loads, (run) =>
      run.cadences.every(
        (k, i) => i === 0 || run.at[i] - run.start < SETTLE_MS || k === run.cadences[i - 1],
      ),
    ),
    [],
  )
})

test('the same totals with no fixed part settle, noise or none, lag or none: the hunt is the fixed part’s', () => {
  const loads = seeded(
    [HZ120, HZ60].flatMap((refresh) =>
      [0, 0.03].flatMap((noise) => [0, 2].flatMap((lag) => grid(refresh, noise, lag, [0]))),
    ),
  )
  assert.deepEqual(
    breaking(loads, (run) => !hunts(run) && run.changes.length <= SETTLE_CHANGES),
    [],
  )
})

test('the read-back lag changes no verdict: each load hunts or settles alike with its GPU times read two images late or at once', () => {
  // The grid's at the first seed — the lag, not the noise, is what varies here, and the 3 % noise
  // law plays it on every seed it hangs on: its runs are shared —, the seen case on every seed.
  const loads = [
    ...[HZ120, HZ60].flatMap((refresh) => [
      ...grid(refresh, 0, 2),
      ...grid(refresh, 0.03, 2).map((load) => ({ ...load, seed: SEEDS[0] })),
    ]),
    ...seeded([SEEN]),
  ]
  assert.deepEqual(
    loads
      .filter((load) => hunts(played(load)) !== hunts(played({ ...load, lag: 0 })))
      .map((load) => told(load, played(load))),
    [],
  )
})
