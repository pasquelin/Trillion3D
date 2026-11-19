// THE AUTOMATIC SCALE'S CADENCE (`scaleControl.ts`, a scale of `'auto'`): the cadence its budget is
// for, read from the frame pace (`../framePace.ts`) — the scale and the pace decide one at a time.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { choose, FRAME_MARGIN_MS, type Schedule } from '../framePaceLaw.ts'
import { SAMPLE_MS, type Reading } from '../framePaceWindow.ts'
import { vsyncOf } from '../framePaceTurn.ts'
import { GRID_TOLERANCE } from '../refreshClock.ts'
import { SECOND_MS } from './scaleTargets.ts'
import type { FramePace } from '../framePace.ts'

/** The share of its pixels the scale gives at most for the next faster cadence (`steps`): a GPU
 *  time scales about with the pixels drawn, the model a step is sized on — the measured cost after
 *  it says whether it held (`judged`). */
const STEP = 0.25
/** The images a second the automatic scale never lets the loop fall under while it can go down. */
const LEAST_RATE = 30
/** The longest wait of a step that failed (`judged`), ms: sixteen windows, as the pace's. */
const LONGEST_WAIT = 16 * SAMPLE_MS
/** A scale this close to a bound is at it. */
const AT = 1e-9

/**
 * The automatic scale's aim, fields stored in place:
 * - `aim`: the cadence its budget is for, whole refreshes — the page cap's at first (0 reads it,
 *   `aimOf`): the scale fits the cap's interval, the pace at every refresh while it can go down,
 *   as the dynamic resolution always did (`unpaced`).
 * - Where the scale is at its least and the pace's frames still ask more refreshes, the aim is the
 *   pace's cadence (`relax`) — at most the slowest of 30 images a second (`LEAST_RATE`): the scale
 *   rises again to fill those refreshes, the spare given to the image, and the pace is held to the
 *   aim while the scale can go down (`FramePace.bound`): a frame that costs more lowers the scale
 *   first, the cadence only at its least.
 * - Where the pace held the aim a whole window, the scale at its most, and the costs it read with a
 *   quarter of the pixels less fit the next faster cadence with the law's margin (`steps`): a step,
 *   the aim that cadence, the scale no lower than the step allows (`floor`) — a cadence above is
 *   never bought with more than a small step of the image. A window on (`judged`), the cost it
 *   measures there fits the aim, the step held; else the aim back, and no step again for a window,
 *   twice the last wait while they fail.
 */
export function createScaleAim() {
  return {
    aim: 0,
    /** The aim a step left, 0 while none runs; the scale it goes no lower than; when it began. */
    before: 0,
    floor: 0,
    at: -Infinity,
    /** No step before `retryAt` ms, the wait of the last failed `wait` ms. */
    retryAt: -Infinity,
    wait: 0,
    /** The pace's reading with a step's share of the pixels less, and the schedule it holds. */
    stepped: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    fit: { spacing: 1, late: false } as Schedule,
  }
}

type ScaleAim = ReturnType<typeof createScaleAim>

/** The aim, the cap's `floor` refreshes at least. */
export const aimOf = (a: ScaleAim, floor: number) => Math.max(a.aim, floor)

/** What the aim forgets with the dynamic resolution's history: back at the cap's. */
export function forgetAim(a: ScaleAim) {
  a.aim = a.before = a.floor = a.wait = 0
  a.at = a.retryAt = -Infinity
}

/** The scale the loop draws, `s`, within `bounds`, above their least: room to go down. */
const roomBelow = (s: number, bounds: { min: number }) => s > bounds.min + AT

/** Whether the pace runs at every refresh, reset, its costs none (`scaleTick.ts` `paceDrawn`): an
 *  automatic scale `s` that can still go down, aiming at the cap's `floor` — fitted to its interval
 *  alone. */
export const unpaced = (
  a: ScaleAim,
  bounds: { auto: boolean; min: number },
  s: number,
  floor: number,
) => bounds.auto && aimOf(a, floor) <= floor && roomBelow(s, bounds)

/** The most refreshes the pace may take (`FramePace.bound`) at scale `s`: the aim — or the one a
 *  step left — while an automatic scale can still go down, none else. */
export const boundOf = (
  a: ScaleAim,
  bounds: { auto: boolean; min: number },
  s: number,
  floor: number,
) => (bounds.auto && roomBelow(s, bounds) ? a.before || aimOf(a, floor) : Infinity)

/** The slowest cadence of `LEAST_RATE` images a second at least on a refresh of `period` ms. */
const leastRate = (period: number) =>
  Math.max(1, Math.floor(SECOND_MS / LEAST_RATE / period + GRID_TOLERANCE))

/** The aim of a guarded scale (`RenderScaleBounds.guarded`, the engine's own fraction) on a
 *  refresh of `period` ms: the slowest cadence, 30 images a second (`LEAST_RATE`) — its budget that
 *  cadence's interval, so the fraction is held while its cost fits it, lowered only where it does
 *  not, and the pace held to that cadence while the scale can still go down (`boundOf`). Never a
 *  step toward a faster cadence: the pace itself shows the fraction as fast as its costs allow. */
export const guardAim = (a: ScaleAim, period: number) => void (a.aim = leastRate(period))

/**
 * The aim judged at `now`, an image of `gpuMs` ms drawn at scale `s` — within `bounds`, `top` the
 * most it may be under the targets' memory cap —, the pace `p`, a refresh of `period` ms, the cap's
 * `floor` refreshes (`createScaleAim`). The step's `floor` is the dynamic resolution's least
 * (`dynamicResolution.ts` `modelOf`). A guarded scale's aim is the slowest cadence alone
 * (`guardAim`).
 */
export function aimScale(
  a: ScaleAim,
  p: FramePace,
  bounds: { min: number; guarded?: true },
  top: number,
  s: number,
  gpuMs: number,
  period: number,
  floor: number,
  now: number,
) {
  if (bounds.guarded) return guardAim(a, period)
  a.aim = aimOf(a, floor)
  const held = p.spacing
  if (a.before) judged(a, gpuMs, period, now)
  // The scale at its least, the pace's frames asking more: the scale holds no faster cadence.
  else if (!roomBelow(s, bounds) && held > a.aim) a.aim = clamp(leastRate(period), floor, held)
  // The pace's own cadence faster than the aim: the scale follows it.
  else if (held < a.aim) a.aim = Math.max(held, floor)
  else if (steps(a, p, s >= top - AT, period, floor, now)) {
    a.before = a.aim--
    a.floor = s * Math.sqrt(1 - STEP)
    a.at = now
  }
}

/** Whether the pace's cadence, held at the aim a whole window by `now` with the scale at its most
 *  (`most`), comes one refresh faster for a step of `STEP` of the pixels: its costs with that share
 *  of their GPU time less fit it with the law's margin (`choose`) — never past a failed step's
 *  wait, nor under the cap's `floor`. */
function steps(
  a: ScaleAim,
  p: FramePace,
  most: boolean,
  period: number,
  floor: number,
  now: number,
) {
  const held = p.spacing
  if (!most || held !== a.aim || held <= floor || now < a.retryAt) return false
  if (now - p.changedAt < SAMPLE_MS || !p.costs.count) return false
  const r = p.reading,
    d = a.stepped,
    less = 1 - STEP
  d.gpuMean = r.gpuMean * less
  d.gpu = r.gpu * less
  d.work = Math.max(r.work - STEP * r.gpuMean, r.cpuMean)
  d.cpuMean = r.cpuMean
  d.cpu = r.cpu
  d.gpuAt = r.gpuAt
  d.gpuHighAt = r.gpuHighAt
  choose(d, period, FRAME_MARGIN_MS, p.slotted, held - 1, a.fit, vsyncOf(p, period))
  return a.fit.spacing <= held - 1
}

/** A step judged a window after it began, at `now`, on an image of `gpuMs` ms: where it fits the
 *  aim with the law's margin the step held, its floor lifted and its waits forgotten; else the aim
 *  it left back, no step again for a window, twice the last wait while they fail. */
function judged(a: ScaleAim, gpuMs: number, period: number, now: number) {
  if (now - a.at < SAMPLE_MS) return
  if (gpuMs + FRAME_MARGIN_MS <= a.aim * period) a.wait = 0
  else {
    a.aim = a.before
    a.wait = a.wait ? Math.min(2 * a.wait, LONGEST_WAIT) : SAMPLE_MS
    a.retryAt = now + a.wait
  }
  a.before = a.floor = 0
}
