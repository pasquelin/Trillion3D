// THE DYNAMIC RESOLUTION ON A STEADY LOAD (#1611), the laws' fixture: their loads, runs and verdicts,
// the laws in `scaleSteadyNoise.test.ts`, `scaleSteadySeen.test.ts` and `scaleSteadyChange.test.ts`.
//
// A fixed scene and a still camera ask no change of the drawn size, so once it settled it holds.
// Laws on generated loads — a part of each frame that no scale shortens, `fixed`, and a part that
// scales with the pixels drawn, `perPixel · s²` —, played on the fixture's device
// (`scaleFit.fixture.ts`) for five minutes of display each, long enough for the old code's
// failed-step waits, 2 s doubling to 32 s, to play out.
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
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { HZ120, refreshControl, simulate, steadyLoad } from './scaleFit.fixture.ts'
import type { RenderScale } from './renderScaleOption.ts'
import type { ScaleControl } from './scaleControl.ts'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'
import type { ScaleWindow } from './scaleWindow.ts'

/** A run: five minutes of display at least. */
export const RUN_MS = 300_000
/** The first minute is the settling's: a change of the scale after it on a steady load is one the
 *  load did not call for. */
export const SETTLE_MS = 60_000
/** The most changes a steady load may take to settle, and the share of the scale under which a
 *  change on a noisy one is the noise's: one rung of the dynamic resolution's threshold and more. */
export const SETTLE_CHANGES = 6
const NOISE_CHANGE = 0.03
/** The share of the scale one rung of the dynamic resolution spans
 *  (`dynamicResolutionChangePercentThreshold`, 2 %). */
export const RUNG = 0.02
/** The rung scale `s` sits on, a fraction of one between two. */
export const rungOf = (s: number) => Math.log(s) / Math.log(1 + RUNG)
/** A noisy load's generator seed by default, and the seeds every law with noise plays it over:
 *  one seed proves nothing of a noise. */
const SEED = 1611
export const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1)

/** A steady load: `fixed + perPixel · s²` ms on the GPU at scale `s`, on a display refreshing every
 *  `refresh` ms, each time off by up to `noise` of itself, read back `lag` images late (2, the real
 *  path's, by default); the controller's `bounds` and the page's frame cap `cap`, images a second. */
export interface Load {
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
export const seeded = (loads: Load[]) =>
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
export function controlOf(load: Load) {
  const control = refreshControl(load.bounds ?? 'auto')
  if (load.cap) control.maxFrameRate = load.cap
  return control
}

/** `load` played on `control` for `RUN_MS` from `clock`: per image its scale, when it began, ms,
 *  and the refreshes it took — those its GPU time spans, those the pace holds the frames apart at
 *  least, as the engine's loop waits for them —, and each change of the scale. */
export function play(
  load: Load,
  control: ScaleControl = controlOf(load),
  clock = { now: 0, frame: 0 },
) {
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

export type Played = ReturnType<typeof play>

/** Runs played once, by load: the laws share them. */
const plays = new Map<string, Played>()
export const played = (load: Load) => {
  // The defaults written out, so a load spelt with or without them is played once.
  const key = JSON.stringify({ noise: 0, lag: 2, cap: 0, seed: SEED, ...load })
  let run = plays.get(key)
  if (!run) plays.set(key, (run = play(load)))
  return run
}

/** The changes of `run` after `from` ms into it larger than `share` of the scale. */
export const changesPast = (run: Played, from: number, share = 0) =>
  run.changes.filter((c) => c.at - run.start >= from && Math.abs(c.to / c.from - 1) > share)

/** The scales of `run` once settled: after its first minute. */
export const settledScales = (run: Played) =>
  run.scales.filter((_, i) => run.at[i] - run.start >= SETTLE_MS)

/** Whether `run` hunts: once settled, a change larger than the noise's. */
export const hunts = (run: Played) => changesPast(run, SETTLE_MS, NOISE_CHANGE).length > 0

/** The images a second of `run` from `from` ms into it. */
export function rateOf(run: Played, from: number, refresh: number) {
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
export function told(load: Load, run: Played) {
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
export const TOTALS = { light: 1, between: 2.5, heavy: 6 }

/** Every steady load of the grid on a display of `refresh` ms, with `noise`, read `lag` images
 *  late; `shares` the fixed parts. */
export const grid = (refresh: number, noise: number, lag: number, shares = SHARES): Load[] =>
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
export const breaking = (loads: Load[], holds: (run: Played, load: Load) => boolean) =>
  loads.filter((load) => !holds(played(load), load)).map((load) => told(load, played(load)))

/** Settled within `SETTLE_CHANGES` changes, then none for the last minute. */
export const settles = (run: Played) =>
  run.changes.length <= SETTLE_CHANGES &&
  (run.changes.length === 0 || run.end - run.changes.at(-1)!.at >= SETTLE_MS)

/** The case seen in the web editor's view (#1611): 43 % to 69 % of the view, a frame of about 16 ms
 *  whose fixed part is over the 60 images a second's target (15 ms, the budget less its headroom),
 *  a small part per pixel, 5 % noise, on a 120 Hz display. */
export const SEEN: Load = {
  fixed: 15.5,
  perPixel: 1,
  refresh: HZ120,
  noise: 0.05,
  bounds: { min: 0.43, max: 0.69 },
}

/** Draws `frames` images of `gpu` at the scale `s` into the window `f`, the dynamic resolution
 *  recording each and refreshing its fraction: a law's direct feed, the controller left out. */
export const drawInto =
  (f: ScaleWindow, gpu: (s: number) => number) => (s: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      recordFrame(f.dynamic, f, gpu(s), s)
      refreshFraction(f.dynamic, f)
    }
  }
