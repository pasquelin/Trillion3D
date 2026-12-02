// THE AUTOMATIC SCALE'S CADENCE (`scaleControl.ts`, a scale of `'auto'`): the cadence its budget is
// for, read from the frame pace (`../framePace.ts`) — the scale and the pace decide one at a time.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { choose, FRAME_MARGIN_MS, type Schedule } from '../framePaceLaw.ts'
import { SAMPLE_MS, type Reading } from '../framePaceWindow.ts'
import { vsyncOf } from '../framePaceTurn.ts'
import { GRID_TOLERANCE } from '../refreshClock.ts'
import { SECOND_MS } from './scaleTargets.ts'
import { createCostModel, type CostModel } from './dynamicResolution.ts'
import type { FramePace } from '../framePace.ts'

/** The share of its pixels the scale gives at most for the next faster cadence (`steps`), sized on
 *  the render scale's cost model (`dynamicResolution.ts` `CostModel`): the share of a GPU time that
 *  scales with the pixels drawn — the measured cost after it says whether it held (`judged`). */
const STEP = 0.25
/** The share of the pixels a step keeps, and of the scale: a quarter less at most (`STEP`). */
const STEP_PIXELS = 1 - STEP,
  STEP_SCALE = Math.sqrt(STEP_PIXELS)
/** The images a second the automatic scale never lets the loop fall under while it can go down. */
const LEAST_RATE = 30
/** A scale this close to a bound is at it. */
const AT = 1e-9
/** What a step's judgement reads: the GPU times of the second half of its window, the scale settled
 *  at the step's floor or above it (`judged`). */
const SETTLED_MS = SAMPLE_MS / 2

/**
 * The automatic scale's aim, fields stored in place:
 * - `aim`: the cadence its budget is for, whole refreshes — the page cap's at first (0 reads it,
 *   `aimOf`): the scale fits the cap's interval, the pace at every refresh while it can go down,
 *   as the dynamic resolution always did (`unpaced`).
 * - Where the scale is at its least and the pace's frames still ask more refreshes, the aim is the
 *   pace's cadence — at most the slowest of 30 images a second (`LEAST_RATE`): the scale
 *   rises again to fill those refreshes, the spare given to the image, and the pace is held to the
 *   aim while the scale can go down (`FramePace.bound`): a frame that costs more lowers the scale
 *   first, the cadence only at its least.
 * - Where the render scale's cost model (`dynamicResolution.ts` `CostModel`) has a fixed part and
 *   says its least's cost is over the aim's target (the share of its interval the fit aims at), the
 *   least's frame shown slower, the aim is the cadence it is shown at, with the law's margin
 *   (`slower`), before the scale goes down: fewer pixels buy no cadence there, and the scale fills
 *   the slower cadence rather than sinking to its least for nothing.
 * - The pace's own faster cadence is followed where the model says the scale a step under its most
 *   (`STEP`) meets that cadence's target — a faster cadence the scale cannot meet, as a step judged
 *   failed leaves the pace, is not.
 * - Where the pace held the aim a whole window, the scale at its most, the model says the cost a
 *   step's share of the pixels less fits the next faster cadence's target, and the costs the pace
 *   read with that share of their GPU time less fit it with the law's margin (`steps`): a step, the
 *   aim that cadence, the scale no lower than the step allows (`floor`) — a cadence above is never
 *   bought with more than a small step of the image. A window on (`judged`), the mean GPU time of
 *   its second half fits the aim's budget, the step held; else the aim back. A step that failed is
 *   not tried again on a steady load: the model learnt its cost from it and refuses it — a change
 *   of the cost, which moves the model, opens it again; no timer does.
 */
export function createScaleAim(cost: CostModel = createCostModel()) {
  return {
    aim: 0,
    /** The aim a step left, 0 while none runs; the scale it goes no lower than; when it began. */
    before: 0,
    floor: 0,
    at: -Infinity,
    /** The GPU times read in the second half of a step's window, ms, and their count (`judged`). */
    sum: 0,
    count: 0,
    /** The render scale's cost model, read in place (`dynamicResolution.ts` `CostModel`); the
     *  refresh, ms, and the most the scale may be, as the last GPU time read them. */
    cost,
    period: 0,
    top: 0,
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
  a.aim = a.before = a.floor = a.sum = a.count = 0
  a.at = -Infinity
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
  a.period = period
  a.top = top
  const held = p.spacing
  if (a.before) judged(a, gpuMs, period, now)
  else if (slower(a, bounds)) return
  // The scale at its least, the pace's frames asking more: the scale holds no faster cadence.
  else if (!roomBelow(s, bounds) && held > a.aim) a.aim = clamp(leastRate(period), floor, held)
  // The pace's own cadence faster than the aim, where the scale a step under its most meets it: the
  // scale follows it.
  else if (held < a.aim) {
    const faster = Math.max(held, floor)
    if (meets(a, faster)) a.aim = faster
  }
  // Held at the aim a whole window, the scale at its most: a step, where it fits (`steps`).
  else if (
    s >= top - AT &&
    held === a.aim &&
    held > floor &&
    now - p.changedAt >= SAMPLE_MS &&
    p.costs.count > 0 &&
    steps(a, p)
  ) {
    a.before = a.aim--
    a.floor = s * STEP_SCALE
    a.at = now
    a.sum = a.count = 0
  }
}

/** Whether the aim slows for the model `a.cost`, the scale within `bounds`: a fixed part leaves no
 *  scale that meets the aim's target and the least's frame is shown slower, with the law's margin —
 *  the aim is then the cadence it is shown at, which the scale fills rather than sinking to its
 *  least for nothing. With no fixed part, fewer pixels always buy time: the scale goes to its least
 *  first (`aimScale`). Numbers read of fields: a call passes none boxed. */
function slower(a: ScaleAim, bounds: { min: number }) {
  const { fixedMs, pixelMs, targetShare } = a.cost
  if (!(fixedMs > 0)) return false
  const least = fixedMs + pixelMs * bounds.min * bounds.min
  if (!(least > a.aim * a.period * targetShare)) return false
  const shown = Math.ceil((least + FRAME_MARGIN_MS) / a.period - AT)
  if (!(shown > a.aim)) return false
  a.aim = shown
  return true
}

/** Whether the model `a.cost` says the scale a step under its most (`STEP`) meets the target of a
 *  cadence of `k` refreshes — yes before it knows any cost. */
function meets(a: ScaleAim, k: number) {
  const { fixedMs, pixelMs, targetShare } = a.cost
  return (
    !(pixelMs >= 0) || fixedMs + pixelMs * a.top * a.top * STEP_PIXELS <= k * a.period * targetShare
  )
}

/** Whether the pace's cadence, held at the aim a whole window with the scale at its most
 *  (`a.top`), comes one refresh faster for a step of `STEP` of the pixels: the model `a.cost` says
 *  the frame a step under it meets that cadence's target (`meets`), and the costs the pace read,
 *  their part per pixel that share less (the whole GPU time before the model knows one), fit it
 *  with the law's margin (`choose`). */
function steps(a: ScaleAim, p: FramePace) {
  const held = p.spacing,
    { period, top } = a,
    { fixedMs, pixelMs } = a.cost,
    whole = fixedMs + pixelMs * top * top,
    // The part of the frame's GPU time at its most that scales with its pixels: all of it unknown.
    perPixel = pixelMs >= 0 && whole > 0 ? (pixelMs * top * top) / whole : 1
  if (!meets(a, held - 1)) return false
  const r = p.reading,
    d = a.stepped,
    less = 1 - STEP * perPixel
  d.gpuMean = r.gpuMean * less
  d.gpu = r.gpu * less
  d.work = Math.max(r.work - STEP * perPixel * r.gpuMean, r.cpuMean)
  d.cpuMean = r.cpuMean
  d.cpu = r.cpu
  d.gpuAt = r.gpuAt
  d.gpuHighAt = r.gpuHighAt
  choose(d, period, FRAME_MARGIN_MS, p.slotted, held - 1, a.fit, vsyncOf(p, period))
  return a.fit.spacing <= held - 1
}

/** A step judged a window after it began, at `now`, an image of `gpuMs` ms read: the GPU times of
 *  the window's second half (`SETTLED_MS`), the scale settled, are summed; at its end, where their
 *  mean fits the aim's budget (its interval less the over-budget headroom, `CostModel.budgetShare`)
 *  the step held, its floor lifted; else the aim it left back. No wait: the model, which learnt the
 *  step's cost, keeps a failed one from being tried again while the cost holds (`steps`). */
function judged(a: ScaleAim, gpuMs: number, period: number, now: number) {
  if (now - a.at >= SETTLED_MS) {
    a.sum += gpuMs
    a.count++
  }
  if (now - a.at < SAMPLE_MS) return
  if (a.sum > a.count * a.aim * period * a.cost.budgetShare) a.aim = a.before
  a.before = a.floor = a.sum = a.count = 0
}
