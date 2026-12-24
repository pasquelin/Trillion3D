// THE AUTOMATIC SCALE'S CADENCE (`scaleControl.ts`, a scale of `'auto'`): the cadence its budget is
// for, read from the frame pace (`../framePace.ts`) — the scale and the pace decide one at a time.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { choose, FRAME_MARGIN_MS, type Schedule } from '../framePaceLaw.ts'
import { SAMPLE_MS, type Reading } from '../framePaceWindow.ts'
import { vsyncOf } from '../framePaceTurn.ts'
import { GRID_TOLERANCE } from '../refreshClock.ts'
import { SECOND_MS } from './scaleTargets.ts'
import {
  createCostModel,
  NOISE_MARGIN,
  SURE_SLOPE as SURE_SPLIT,
  type CostModel,
} from './dynamicResolution.ts'
import type { FramePace } from '../framePace.ts'

/** The share of its pixels the scale gives at most for the next faster cadence (`steps`), sized on
 *  the render scale's cost model (`dynamicResolution.ts` `CostModel`): the share of a GPU time that
 *  scales with the pixels drawn — the measured cost after it says whether it held (`judged`). */
const STEP = 0.25
/** The share of the scale a step keeps before the model knows any cost: a quarter of the pixels
 *  less (`STEP`). */
export const STEP_SCALE = Math.sqrt(1 - STEP)
/** The images a second the automatic scale never lets the loop fall under while it can go down. */
const LEAST_RATE = 30
/** A scale this close to a bound is at it. */
const AT = 1e-9
/** What a step's judgement reads: the GPU times of the second half of its window, the scale settled
 *  at the step's floor or above it (`judged`). */
const SETTLED_MS = SAMPLE_MS / 2
/** The least share of its squared scale a failed step must have moved the scale by for the two
 *  times it read to tell the costs apart (`learnStep`). */
const STEP_SPREAD = 0.02
/** How many standard errors of a window's mean GPU time over its target a step's judgement takes
 *  for the fit falling short (`judged`), not the noise. */
const SURE = 3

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
 * - The pace's own faster cadence is followed where the model with a fixed part says the scale meets
 *   that cadence's target at its least at the lowest — a faster cadence the scale cannot meet, as a
 *   step judged failed leaves the pace, is not.
 * - Where the pace held the aim a whole window, from the scale it holds, the model's fit for the
 *   next faster cadence within a quarter of the pixels (`STEP`) and the costs the pace read brought
 *   to it fitting that cadence with the law's margin (`steps`): a step, the aim that cadence, the
 *   scale no lower than the step allows (`floor`) — a cadence above is never bought with more than a
 *   small step of the image. A window on (`judged`), the mean GPU time of
 *   its second half fits the aim's budget, the step held; else the aim back. A step that failed is
 *   not tried again on a steady load: the model learnt its cost from it and refuses it — a change
 *   of the cost, which moves the model, opens it again; no timer does.
 */
export function createScaleAim(cost: CostModel = createCostModel()) {
  return {
    aim: 0,
    /** The cadence a guarded scale aims at on its slowest frames, whole refreshes, 0 for none: the
     *  slowest cadence then (`guardAim`, `scaleTail.ts`). */
    tail: 0,
    /** The aim a step left, 0 while none runs; the scale it goes no lower than; when it began. */
    before: 0,
    floor: 0,
    at: -Infinity,
    /** The GPU times read in the second half of a step's window, ms, their count, and how many of
     *  them were drawn at the step's floor (`judged`). */
    sum: 0,
    count: 0,
    atFloor: 0,
    /** The squared scales of those times, summed; the mean GPU time read before the step began,
     *  the mean squared scale its images were drawn at and how many they were (`stepFrom`): the step
     *  measures the cost at two scales. */
    sumX: 0,
    fromMs: 0,
    fromX: 0,
    fromN: 0,
    /** The GPU times read while no step runs, by halves of the pace's window (`SETTLED_MS`): the
     *  half in hand from `nowAt`, the one before it from `pastAt` — each its times, their squared
     *  scales, summed, and their count (`keepTime`). */
    nowAt: -Infinity,
    nowMs: 0,
    nowX: 0,
    nowN: 0,
    pastAt: -Infinity,
    pastMs: 0,
    pastX: 0,
    pastN: 0,
    /** The cost model's changes the kept times are of (`CostModel.changes`): a load that changed
     *  forgets them (`keepTime`). */
    keptChanges: 0,
    /** GPU times still kept for no step after the history was forgotten (`forgetAim`): the next one
     *  may describe an image of before it, as the dynamic resolution's `ignore`. */
    ignore: 0,
    /** The cost model's changes the step was sized on (`CostModel.changes`). */
    sized: 0,
    /** The cost model's changes (`CostModel.changes`) when a step last failed, −1 for none: no step
     *  is tried again before the cost changes (`steps`). */
    failed: -1,
    /** The render scale's cost model, read in place (`dynamicResolution.ts` `CostModel`); the
     *  refresh, ms, as the last GPU time read it. */
    cost,
    period: 0,
    least: 0,
    s: 0,
    /** The pace's reading with a step's share of the pixels less, and the schedule it holds. */
    stepped: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    fit: { spacing: 1, late: false } as Schedule,
  }
}

export type ScaleAim = ReturnType<typeof createScaleAim>

/** The aim, the cap's `floor` refreshes at least. */
export const aimOf = (a: ScaleAim, floor: number) => Math.max(a.aim, floor)

/** What the aim forgets with the dynamic resolution's history: back at the cap's. */
export function forgetAim(a: ScaleAim) {
  a.aim = a.tail = a.before = a.floor = a.sum = a.count = a.atFloor = 0
  a.nowN = a.pastN = 0
  a.ignore = 1
  a.failed = -1
  a.at = a.nowAt = a.pastAt = -Infinity
}

/** An image of `gpuMs` ms drawn at scale `s`, read at `now` while no step runs, into the halves of
 *  the window before a step (`createScaleAim`): a half `SETTLED_MS` old begins another; a load that
 *  changed (`CostModel.changes`) forgets both — their times are of another load —, and the first
 *  time after the history was forgotten is kept by none (`ignore`). */
function keepTime(a: ScaleAim, gpuMs: number, s: number, now: number) {
  if (a.ignore > 0) {
    a.ignore--
    return
  }
  if (a.cost.changes !== a.keptChanges) {
    a.keptChanges = a.cost.changes
    a.nowN = a.pastN = 0
    a.nowAt = a.pastAt = -Infinity
  }
  if (now - a.nowAt >= SETTLED_MS) {
    a.pastAt = a.nowAt
    a.pastMs = a.nowMs
    a.pastX = a.nowX
    a.pastN = a.nowN
    a.nowAt = now
    a.nowMs = a.nowX = a.nowN = 0
  }
  a.nowMs += gpuMs
  a.nowX += s * s
  a.nowN++
}

/** Whether the times kept before a step at `now` (`keepTime`) span half the pace's window at least:
 *  a whole half kept, begun within the window. Fewer — the frames unsteered a while, the times of a
 *  load that changed forgotten — are no measure for the step to start from (`learnStep`). */
const kept = (a: ScaleAim, now: number) => a.pastN > 0 && now - a.pastAt <= SAMPLE_MS

/** The step that begins at `now` measures from the GPU times of the pace's window before it
 *  (`keepTime`, `kept`): their mean, the mean squared scale they were drawn at, their count. */
function stepFrom(a: ScaleAim) {
  const n = a.nowN + a.pastN
  a.fromMs = (a.nowMs + a.pastMs) / n
  a.fromX = (a.nowX + a.pastX) / n
  a.fromN = n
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
export const leastRate = (period: number) =>
  Math.max(1, Math.floor(SECOND_MS / LEAST_RATE / period + GRID_TOLERANCE))

/** The aim of a guarded scale (`RenderScaleBounds.guarded`, the engine's own fraction) on a
 *  refresh of `period` ms: the slowest cadence, 30 images a second (`LEAST_RATE`) — its budget that
 *  cadence's interval, so the fraction is held while its cost fits it, lowered only where it does
 *  not, and the pace held to that cadence while the scale can still go down (`boundOf`). Never a
 *  step toward a faster cadence: the pace itself shows the fraction as fast as its costs allow —
 *  but where the guard aims on its slowest frames (`tail`, `scaleTail.ts`), its cadence. */
export const guardAim = (a: ScaleAim, period: number) =>
  void (a.aim = a.tail > 0 ? a.tail : leastRate(period))

/**
 * The aim judged at `now`, an image of `gpuMs` ms drawn at scale `s` within `bounds`, the pace
 * `p`, a refresh of `period` ms, the cap's `floor` refreshes (`createScaleAim`). The step's `floor`
 * is the dynamic resolution's least (`dynamicResolution.ts` `modelOf`). A guarded scale's aim is
 * the slowest cadence alone (`guardAim`).
 */
export function aimScale(
  a: ScaleAim,
  p: FramePace,
  bounds: { min: number; guarded?: true },
  s: number,
  gpuMs: number,
  period: number,
  floor: number,
  now: number,
) {
  if (bounds.guarded) return guardAim(a, period)
  a.aim = aimOf(a, floor)
  a.period = period
  a.least = bounds.min
  a.s = s
  const held = p.spacing
  if (!a.before) keepTime(a, gpuMs, s, now)
  if (a.before) judged(a, gpuMs, s, period, now)
  else if (slower(a, bounds)) return
  // The scale at its least, the pace's frames asking more: the scale holds no faster cadence — the
  // pace's own where the model's cheapest frame is past the slowest cadence's interval.
  else if (!roomBelow(s, bounds) && held > a.aim)
    a.aim = Math.max(a.aim, pastSlowest(a) ? held : clamp(leastRate(period), floor, held))
  // The pace's own cadence faster than the aim, where the model with a fixed part says the scale
  // meets it at its least at the lowest: the scale follows it.
  else if (held < a.aim) {
    const faster = Math.max(held, floor)
    if (!(a.cost.fixedMs > 0) || meets(a, faster)) a.aim = faster
  }
  // Held at the aim a whole window: a step, where it fits (`steps`).
  else if (
    held === a.aim &&
    held > floor &&
    now - p.changedAt >= SAMPLE_MS &&
    p.costs.count > 0 &&
    kept(a, now) &&
    steps(a, p, held - 1 > floor)
  ) {
    a.before = a.aim--
    a.at = now
    a.sum = a.count = a.atFloor = a.sumX = 0
    stepFrom(a)
    a.sized = a.cost.changes
  }
}

/** Whether the model `a.cost` says the scale's least frame (`a.least`) is past the interval of the
 *  slowest cadence, 30 images a second (`LEAST_RATE`): no scale holds it, the pace shows the frames
 *  slower whatever. Numbers read of fields: a call passes none boxed. */
function pastSlowest(a: ScaleAim) {
  const { fixedMs, pixelMs, budgetShare } = a.cost
  return (
    fixedMs > 0 &&
    fixedMs + pixelMs * a.least * a.least > leastRate(a.period) * a.period * budgetShare
  )
}

/** Whether the aim slows for the model `a.cost`, the scale within `bounds`: a fixed part leaves no
 *  scale that meets the aim's target and the least's frame is shown slower, with the law's margin —
 *  the aim is then the cadence it is shown at, which the scale fills rather than sinking to its
 *  least for nothing. With no fixed part, fewer pixels always buy time: the scale goes to its least
 *  first (`aimScale`). Numbers read of fields: a call passes none boxed. */
function slower(a: ScaleAim, bounds: { min: number }) {
  const { fixedMs, fixedErrorMs, fixedMostMs, pixelMs, targetShare, budgetShare, noiseMs } = a.cost
  if (!(fixedMs > 0)) return false
  const least = fixedMs + pixelMs * bounds.min * bounds.min,
    slowest = leastRate(a.period),
    // Past the aim's interval by more than a frame's noise: a least's frame at its edge, shown at one
    // cadence or the next as its noise falls, moves no aim.
    shown = Math.ceil((least + FRAME_MARGIN_MS - noiseMs) / a.period - AT),
    // The fixed part within its own error — no more than it may be (`CostModel.fixedMostMs`) — of
    // what the aim's interval keeps free of the noise: no scale the measure can tell is left for
    // it — the cadence is eaten, the next one taken.
    eaten =
      Math.min(fixedMs + SURE_SPLIT * fixedErrorMs, fixedMostMs) >=
      a.aim * a.period * budgetShare - NOISE_MARGIN * noiseMs,
    over = least > a.aim * a.period * targetShare,
    wanted = Math.max(over ? shown : 0, eaten ? a.aim + 1 : 0),
    // Never slower than 30 images a second where the model says the least holds that cadence: a
    // fixed part learnt too high holds the pace no lower; past it, the least is shown slower
    // whatever.
    held = pastSlowest(a) ? wanted : Math.min(wanted, slowest)
  if (!(held > a.aim)) return false
  a.aim = held
  return true
}

/** Whether the model `a.cost` says the scale meets the target of a cadence of `k` refreshes at its
 *  least at the lowest (`a.least`) — yes before it knows any cost. */
function meets(a: ScaleAim, k: number) {
  const { fixedMs, pixelMs, targetShare } = a.cost
  return !(pixelMs >= 0) || fixedMs + pixelMs * a.least * a.least <= k * a.period * targetShare
}

/** Whether the pace's cadence, held at the aim a whole window, comes one refresh faster from the
 *  scale held (`a.s`): no step failed on the cost model as it stands (`CostModel.changes`); with a
 *  fixed part learnt, the scale the model's fit would choose for that cadence is within a quarter of
 *  the pixels of the scale held (`STEP`) and within the bounds, and the costs the pace read, brought
 *  to it by the model, fit that cadence with the law's margin (`choose`) — at the cap's own
 *  cadence, which runs unpaced (`paced` false), the fit alone —; with none, a quarter of the pixels
 *  less, the GPU time taken as theirs, as before any model. The step's floor is that scale
 *  (`floor`): the fit goes no lower while it is judged. */
function steps(a: ScaleAim, p: FramePace, paced: boolean) {
  const held = p.spacing,
    { period, least, s } = a,
    { fixedMs, pixelMs, targetShare, changes } = a.cost,
    // A fixed part learnt: the step read through the model; else a quarter of the pixels, the GPU
    // time taken as theirs, as before any model.
    model = fixedMs > 0 && pixelMs >= 0
  if (a.failed === changes) return false
  let to = s * STEP_SCALE,
    // The share of the frame's GPU time the step takes off.
    off = STEP
  if (model) {
    // The scale the fit would choose for the faster cadence; within one step of the scale, and the
    // bounds, or no step: a cadence above is never bought with more than a quarter of the pixels.
    // A fixed part at or over the faster cadence's target leaves no scale for it: no useless step.
    const target = (held - 1) * period * targetShare,
      fitted = target > fixedMs ? (pixelMs > 0 ? Math.sqrt((target - fixedMs) / pixelMs) : s) : 0
    if (!(fitted >= Math.max(least, to))) return false
    to = Math.min(fitted, s)
    off = (pixelMs * (s * s - to * to)) / (fixedMs + pixelMs * s * s)
  }
  const r = p.reading,
    d = a.stepped,
    less = 1 - off
  d.gpuMean = r.gpuMean * less
  d.gpu = r.gpu * less
  d.work = Math.max(r.work - off * r.gpuMean, r.cpuMean)
  d.cpuMean = r.cpuMean
  d.cpu = r.cpu
  d.gpuAt = r.gpuAt
  d.gpuHighAt = r.gpuHighAt
  // At the cap's own cadence the loop runs at every interval the cap gives, its pace reset
  // (`unpaced`): the model's fit alone holds it, as from the first frame.
  if (paced || !model) {
    choose(d, period, FRAME_MARGIN_MS, p.slotted, held - 1, a.fit, vsyncOf(p, period))
    if (a.fit.spacing > held - 1) return false
  }
  a.floor = to
  return true
}

/** A step judged a window after it began, at `now`, an image of `gpuMs` ms drawn at scale `s`
 *  read: the GPU times of the window's second half (`SETTLED_MS`), the scale settled, are summed with
 *  those drawn at the step's floor; at its end the step held where their mean fits the aim's budget
 *  (its interval less the over-budget headroom, `CostModel.budgetShare`) and the fit found its scale
 *  above the floor or met the faster cadence's target there, within the noise of the mean
 *  (`CostModel.noiseMs`); else the aim it left back, and no step tried again before the cost model
 *  changes (`failed`): no timer opens it. Its floor is lifted either way. */
function judged(a: ScaleAim, gpuMs: number, s: number, period: number, now: number) {
  if (now - a.at >= SETTLED_MS) {
    a.sum += gpuMs
    a.sumX += s * s
    a.count++
    if (s <= a.floor + AT) a.atFloor++
  }
  if (now - a.at < SAMPLE_MS) return
  const { budgetShare, targetShare, noiseMs } = a.cost,
    over = a.sum > a.count * a.aim * period * budgetShare,
    // At its floor most of the window, over the target by more than the mean's noise: the fit
    // could not meet the faster cadence within the step.
    short =
      2 * a.atFloor > a.count &&
      a.sum > a.count * a.aim * period * targetShare + SURE * noiseMs * Math.sqrt(a.count)
  if (over || short) {
    a.aim = a.before
    // Not tried again on the model that sized it; one the window taught, or the step itself
    // (`learnStep`), judges it anew.
    a.failed = a.sized
    learnStep(a)
  }
  a.before = a.floor = a.sum = a.count = a.atFloor = a.sumX = 0
}

/** The split of the cost a failed step measured, into the model `a.cost` where it holds none: the
 *  mean GPU time the pace read before it and the window's after it, at their two scales, a line —
 *  its intercept the fixed part, its slope the part per pixel. A step moves the scale by a wide share
 *  and reads two seconds of frames, a measure a small part per pixel lost in the noise of a few
 *  frames needs; the model takes it, and the step is not tried again while it holds
 *  (`CostModel.changes`). The fixed part's standard error is the two means' noise
 *  (`CostModel.noiseMs`, a time's, over the times each is of) through the line,
 *  `σ √(x₁² / n₂ + x₂² / n₁) / (x₁ − x₂)`: a split the dynamic resolution's line measures better
 *  replaces it (`dynamicResolution.ts` `tellSplit`), and the aim reads it as no surer than it is
 *  (`slower`). */
function learnStep(a: ScaleAim) {
  const c = a.cost,
    x = a.sumX / a.count,
    ms = a.sum / a.count,
    spread = a.fromX - x,
    pixel = (a.fromMs - ms) / spread
  if (c.split || !(spread > STEP_SPREAD * a.fromX) || !(pixel > 0)) return
  c.fixedMs = Math.max(0, a.fromMs - pixel * a.fromX)
  // No more than the lower mean time measured: a frame's time holds its fixed part.
  c.fixedMostMs = Math.min(a.fromMs, ms)
  c.fixedErrorMs =
    (c.noiseMs * Math.sqrt((a.fromX * a.fromX) / a.count + (x * x) / Math.max(1, a.fromN))) / spread
  c.pixelMs = pixel
  c.split = true
  c.changes++
}
