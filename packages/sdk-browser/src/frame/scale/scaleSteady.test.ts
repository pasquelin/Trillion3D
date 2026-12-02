// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1611): a fixed scene and a still camera ask no change
// of the drawn size, so once it settled it holds. A law on generated loads — a part of each frame
// that no scale shortens, `fixed`, and a part that scales with the pixels drawn, `perPixel · s²` —
// played on the fixture's device (`scaleFit.fixture.ts`) for five minutes of display each, long
// enough for the old code's failed-step waits, 2 s doubling to 32 s, to play out.
//
// What the code did before the cure (one line above each law says what it showed):
//
//   load: GPU time at full    fixed   120 Hz                           60 Hz
//   scale, R a refresh
//   light, 1 R                0-50 %  settles, 1-2 changes             settles, 1-2 changes
//                             75 %    settles, 5 changes               settles, 5 changes
//   between, 2.5 R            0 %     settles, 1 change (0.60)         settles, 1 change (0.60)
//                             25 %    settles, 7 changes (0.78)        settles, 7 changes (0.78)
//                             50 %    settles, 9 changes (0.63)        settles, 9 changes (0.63)
//                             75 %    HUNTS 1.00 -> 0.87 -> 1.00 at    settles at the least, 0.50, at
//                                     40/s, waits 2, 4 ... 32 s, then  20/s, which full scale shows
//                                     every 34 s; noise or none        as fast: lower for nothing
//   heavy, 6 R                all     settles, 1-2 changes             settles, 1-2 changes
//   the case seen (its test)          5 % noise: 267 s at 0.43 (60/s), then 0.69 -> 0.43 -> 0.69
//                                     every 5 to 26 s, 0.6 s at 0.43 each time, 46/s over the
//                                     last four minutes; 3 % noise: the same from 108 s on, every
//                                     5 to 210 s; no noise: 0.69 <-> 0.67 every 34 s
//
// Every load whose fixed part alone is over a cadence's target first sinks to the bounds' least,
// then climbs back once the pace slows (`a fixed part at or above the budget`). The read-back
// lag (GPU times two images late, the real path's) changes none of it.
//
// Which cause moves the scale, by the law:
// - The step and its judgement (`scaleAim.ts` `steps`, `judged`) make the hunt. `steps` takes a
//   quarter fewer pixels for a quarter less GPU time; with a fixed part the frame at the step's
//   floor (√¾ of the scale) is slower than counted, `judged` finds it over, puts the aim back,
//   waits, and tries the same step again — forever, the wait capped at 32 s. The same totals with
//   no fixed part never hunt; the same loads with no step to try (the page's frame cap at the
//   cadence they hold) settle at once.
// - `judged` reads one image's GPU time: with noise, a frame light enough passes a step that does
//   not hold, its waits forgotten, and the aim stays at the faster cadence. There the per-frame
//   fit (`dynamicResolution.ts` `weigh`) sinks to the bounds' least, since a fixed part at or above
//   the target leaves no scale that meets it (the same load held at that cadence by the frame cap
//   settles at the least, for a frame that full scale shows as fast); at its least the pace asks a
//   slower cadence, the aim follows it (`aimScale`, the scale at its least), the scale climbs back
//   to its most, and the step is tried again. That is the case seen: noise-free, the same load
//   only swings within the step's floor.
// - The per-frame fit alone does not hunt: with a fixed part it falls short at each change and
//   needs more of them (7 and 9 above, where 6 is the target), but it settles.
// - The read-back lag is not a cause: the GPU time is paired with the scale its image was drawn
//   at (`observe`), and every verdict is the same read two images late or at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'
import { HZ120, HZ60, refreshControl, simulate, steadyLoad } from './scaleFit.fixture.ts'
import { createScaleWindow } from './scaleWindow.ts'
import type { RenderScale } from './renderScaleOption.ts'
import type { ScaleControl } from './scaleControl.ts'

/** A run: five minutes of display at least. */
const RUN_MS = 300_000
/** The first minute is the settling's: a change of the scale after it on a steady load is one the
 *  load did not call for. */
const SETTLE_MS = 60_000
/** The most changes a steady load may take to settle, and the share of the scale under which a
 *  change on a noisy one is the noise's: one rung of the dynamic resolution's threshold and more. */
const SETTLE_CHANGES = 6
const NOISE_CHANGE = 0.03
/** The share of the scale one rung of the dynamic resolution spans
 *  (`dynamicResolutionChangePercentThreshold`, 2 %). */
const RUNG = 0.02
/** The rung scale `s` sits on, a fraction of one between two. */
const rungOf = (s: number) => Math.log(s) / Math.log(1 + RUNG)
/** A noisy load's generator seed by default, and the seeds every law with noise plays it over:
 *  one seed proves nothing of a noise. */
const SEED = 1611
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1)

/** A steady load: `fixed + perPixel · s²` ms on the GPU at scale `s`, on a display refreshing every
 *  `refresh` ms, each time off by up to `noise` of itself, read back `lag` images late (2, the real
 *  path's, by default); the controller's `bounds` and the page's frame cap `cap`, images a second. */
interface Load {
  fixed: number
  perPixel: number
  refresh: number
  noise?: number
  lag?: number
  bounds?: RenderScale
  cap?: number
  seed?: number
}

/** Whether a noisy load's verdict hangs on its seed: the seen case's view, and a fixed part of half
 *  its time or more read at the real path's lag — where the noise of a few frames hides a small part
 *  per pixel. The others — a part per pixel of half or more, or the times read at once — were played
 *  on every seed of `SEEDS` and gave each the same verdict (#1611, 12 seeds, both lags), so one is
 *  played: the file runs in its bounded time. */
const seedBound = (load: Load) =>
  typeof load.bounds === 'object' || (load.fixed >= load.perPixel && (load.lag ?? 2) === 2)

/** Each noisy load of `loads` once a seed of `SEEDS` where its verdict hangs on it (`seedBound`),
 *  once else, at the first seed, a noise-free one once. */
const seeded = (loads: Load[]) =>
  loads.flatMap((load) =>
    !load.noise
      ? [load]
      : seedBound(load)
        ? SEEDS.map((seed) => ({ ...load, seed }))
        : [{ ...load, seed: SEEDS[0] }],
  )

/** A change of the scale: `at` ms into the run, `from` one scale `to` another. */
type Change = { at: number; from: number; to: number }

/** The controller a load is played on. */
function controlOf(load: Load) {
  const control = refreshControl(load.bounds ?? 'auto')
  if (load.cap) control.maxFrameRate = load.cap
  return control
}

/** `load` played on `control` for `RUN_MS` from `clock`: per image its scale, when it began, ms,
 *  and the refreshes it took — those its GPU time spans, those the pace holds the frames apart at
 *  least, as the engine's loop waits for them —, and each change of the scale. */
function play(load: Load, control: ScaleControl = controlOf(load), clock = { now: 0, frame: 0 }) {
  const { scales, at, shown, cadences } = simulate(
    control,
    Math.ceil(RUN_MS / load.refresh),
    {
      gpu: steadyLoad(load.fixed, load.perPixel, load.noise, load.seed ?? SEED),
      lag: load.lag ?? 2,
    },
    clock,
    load.refresh,
  )
  const changes: Change[] = []
  for (let i = 1; i < scales.length; i++)
    if (scales[i] !== scales[i - 1]) changes.push({ at: at[i], from: scales[i - 1], to: scales[i] })
  const refreshes = shown.map((n, i) => Math.max(n, cadences[i]))
  return { scales, at, refreshes, cadences, changes, start: at[0], end: at.at(-1)! }
}

type Played = ReturnType<typeof play>

/** Runs played once, by load: the laws share them. */
const plays = new Map<string, Played>()
const played = (load: Load) => {
  // The defaults written out, so a load spelt with or without them is played once.
  const key = JSON.stringify({ noise: 0, lag: 2, cap: 0, seed: SEED, ...load })
  let run = plays.get(key)
  if (!run) plays.set(key, (run = play(load)))
  return run
}

/** The changes of `run` after `from` ms into it larger than `share` of the scale. */
const changesPast = (run: Played, from: number, share = 0) =>
  run.changes.filter((c) => c.at - run.start >= from && Math.abs(c.to / c.from - 1) > share)

/** The scales of `run` once settled: after its first minute. */
const settledScales = (run: Played) =>
  run.scales.filter((_, i) => run.at[i] - run.start >= SETTLE_MS)

/** Whether `run` hunts: once settled, a change larger than the noise's. */
const hunts = (run: Played) => changesPast(run, SETTLE_MS, NOISE_CHANGE).length > 0

/** The images a second of `run` from `from` ms into it. */
function rateOf(run: Played, from: number, refresh: number) {
  let images = 0,
    refreshes = 0
  for (let i = 0; i < run.at.length; i++)
    if (run.at[i] - run.start >= from) {
      images++
      refreshes += run.refreshes[i]
    }
  return images / ((refreshes * refresh) / 1000)
}

/** `load` and how `run` went, in one line: its changes, the scales it swung between once settled
 *  and how far apart its drops larger than the noise's came, its images a second then. */
function told(load: Load, run: Played) {
  const late = changesPast(run, SETTLE_MS),
    drops = changesPast(run, SETTLE_MS, NOISE_CHANGE).filter((c) => c.to < c.from),
    settled = settledScales(run),
    apart = drops.length > 1 ? (drops.at(-1)!.at - drops[0].at) / (drops.length - 1) / 1000 : 0
  return (
    `${load.fixed.toFixed(2)} + ${load.perPixel.toFixed(2)}·s² ms at ${Math.round(1000 / load.refresh)} Hz` +
    `${load.noise ? `, ${load.noise * 100} % noise (seed ${load.seed ?? SEED})` : ''}, lag ${load.lag ?? 2}` +
    `${load.cap ? `, cap ${load.cap}/s` : ''}: ${run.changes.length} changes, ${late.length} after the first minute` +
    `${drops.length ? ` (${drops.length} drops over 3 %, ${apart.toFixed(0)} s apart)` : ''}, between ` +
    `${minOf(settled).toFixed(3)} and ${maxOf(settled).toFixed(3)}, ` +
    `${rateOf(run, SETTLE_MS, load.refresh).toFixed(0)} images/s`
  )
}

/** The fixed part's shares of a load's GPU time at full scale. */
const SHARES = [0, 0.25, 0.5, 0.75]
/** The loads' GPU times at full scale, in refreshes: `light`, the display's cadence for a small
 *  lowering; `between`, full scale between two cadences (two and three refreshes); `heavy`, no
 *  scale that fits the display's own cadence. */
const TOTALS = { light: 1, between: 2.5, heavy: 6 }

/** Every steady load of the grid on a display of `refresh` ms, with `noise`, read `lag` images
 *  late; `shares` the fixed parts. */
const grid = (refresh: number, noise: number, lag: number, shares = SHARES): Load[] =>
  Object.values(TOTALS).flatMap((total) =>
    shares.map((share) => ({
      fixed: share * total * refresh,
      perPixel: (1 - share) * total * refresh,
      refresh,
      noise,
      lag,
    })),
  )

/** The loads of `loads` whose run breaks `holds`, told: none where the law holds. */
const breaking = (loads: Load[], holds: (run: Played, load: Load) => boolean) =>
  loads.filter((load) => !holds(played(load), load)).map((load) => told(load, played(load)))

/** Settled within `SETTLE_CHANGES` changes, then none for the last minute. */
const settles = (run: Played) =>
  run.changes.length <= SETTLE_CHANGES &&
  (run.changes.length === 0 || run.end - run.changes.at(-1)!.at >= SETTLE_MS)

/** The case seen in the web editor's view (#1611): 43 % to 69 % of the view, a frame of about 16 ms
 *  whose fixed part is over the 60 images a second's target (15 ms, the budget less its headroom),
 *  a small part per pixel, 5 % noise, on a 120 Hz display. */
const SEEN: Load = {
  fixed: 15.5,
  perPixel: 1,
  refresh: HZ120,
  noise: 0.05,
  bounds: { min: 0.43, max: 0.69 },
}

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

// Unfinished (`scripts/check/unfinished-tests.ts`): a fixed part of 85 % held at 60 a second
// leaves about 1.2 ms to the pixels, which the noise of the model's own estimates swings by 3 to 5 %
// of the scale — a few moves a minute, up to 13 drops over 3 % in five minutes, where develop makes up
// to 50. Its cure is an issue of its own.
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
