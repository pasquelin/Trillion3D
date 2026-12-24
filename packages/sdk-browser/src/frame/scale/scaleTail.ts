// THE GUARD ON ITS SLOWEST FRAMES (`dynamicResolutionFasterCadence`): the engine's own render scale
// (`renderScaleOption.ts` `RenderScaleBounds.guarded`) aimed at the display's fastest whole cadence
// the 95th percentile of its GPU times holds, rather than at 30 images a second on their mean
// (`scaleAim.ts` `guardAim`).
//
// One rule: the cadence and the scale are read off what the load costs, a part no scale shortens and
// a part per pixel (`judge`, `setGoal`), never off the way the load came by — so a load that changed
// ends as one the page opened on. What a load at one scale does not show, its fixed part, is learnt
// by a move of the scale and held until the load costs something else (`scaleTailCost.ts`).
import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { leastRate, STEP_SCALE } from './scaleAim.ts'
import { headedTarget, scaleTop } from './dynamicResolution.ts'
import {
  createScaleTail,
  forgetFixed,
  FRAMES,
  HALF,
  keep,
  learnFixed,
  type ScaleTail,
  scaleFor,
  tailAt,
  type TailTimes,
} from './scaleTailCost.ts'

/** The GPU times the first cadence is judged on: those the controller's own history holds by
 *  default (`dynamicResolutionHistorySize`), so at once where the setting is switched on. */
const FIRST = 16
/** How far a rise of the scale goes toward its goal at once: a quarter of the way. */
const RISE = 0.25
/** The share of a budget a cadence faster than the slowest is taken with and its scale fitted to:
 *  with none left free, the noise of the tail took and gave back a cadence without end. */
const FITTED = 0.95
/** The share of its budget a slowest cadence is taken with and its scale fitted to, no pixel given
 *  for nothing; and the one the tail is to hold at the most for the scale to go back there: the
 *  noise of the tail. */
const HELD = 0.98
const WHOLE = 0.97
/** The least time, a share of the budget, fewer pixels are to save: under it, the load is one no
 *  scale shortens. Half of it once they are fewer (`REGAINED`): on one figure alone, the noise of the
 *  tail took and gave back the same pixels without end. */
const SAVED = 0.03
const REGAINED = SAVED / 2
/** The share of its budget a slowest cadence is kept with, taken with it whole: the noise. */
const KEPT = 1.02
/** The slowest cadence judged, refreshes: a second at 120 Hz. */
const MOST_REFRESHES = 120

/** The least a rise of the scale is worth, a share of it: under it, the noise of the tail. */
const SPARE = 0.04
/** How far apart the costs per pixel of two tails are, a share, for a rise to be tried again. */
const TRIED = 0.1
/** What the guard on its tail reads and moves of the controller (`scaleWindow.ts`): the scale and
 *  its bounds, the targets' upper bound, the settings, the cost model, the aim; its tail, none
 *  while the setting is off. */
export interface TailWindow {
  readonly s: number
  max: number
  bounds: { min: number; max: number }
  rules: {
    dynamicResolutionChangePeriod: number
    dynamicResolutionChangePercentThreshold: number
    dynamicResolutionHeadroomPercent: number
    dynamicResolutionThrottlingMaxPercent: number
  }
  dynamic: TailTimes & {
    refreshMs: number
    noise: number
    cost: { budgetShare: number }
  }
  aim: { tail: number }
  tail: ScaleTail | undefined
}

/** The tail gone, the aim back at the slowest cadence: another display or bounds, a budget named,
 *  or the setting off, which then holds nothing. */
export function forgetTail(w: Pick<TailWindow, 'tail' | 'aim'>) {
  w.tail = undefined
  w.aim.tail = 0
}

/** The tail's budget for a cadence of `k` refreshes of `period` ms: its interval less the margin
 *  the pace gives a frame (`../framePaceLaw.ts` `FRAME_MARGIN_MS`). */
const budgetOf = (k: number, period: number) => k * period - FRAME_MARGIN_MS

/** The most the scale is drawn at, into `t.top`: the throttling's (`scaleTop`) and the targets' upper
 *  bound, which a memory cap lowers, never under the bounds' least. */
function setTop(w: TailWindow, t: ScaleTail) {
  t.top = clampLowWins(scaleTop(w.rules, w.bounds), w.bounds.min, w.max)
}

/** The scale a load ends at in a cadence of `k` refreshes, `slowest` the slowest aimed at, into
 *  `t.goal`, the cadence's budget into `t.budget`: the most where the tail holds it there, or where
 *  fewer pixels would save next to no time (`SAVED`); else the one the tail fits its share of the
 *  budget at (`FITTED`, `HELD`), within the bounds. */
function setGoal(w: TailWindow, t: ScaleTail, k: number, slowest: number) {
  const top = t.top,
    budget = budgetOf(k, w.dynamic.refreshMs),
    share = k < slowest ? FITTED : HELD,
    fitted = clamp(scaleFor(t, budget * share), w.bounds.min, top),
    highest = tailAt(t, top)
  t.budget = budget
  const saved = (t.s < top ? REGAINED : SAVED) * budget
  t.goal = highest <= budget * WHOLE || highest - tailAt(t, fitted) < saved ? top : fitted
}

/** The least scale a cadence faster than the slowest is taken at, `slowest` refreshes that one: a
 *  quarter of the pixels fewer (`STEP_SCALE`, as an automatic scale's step) than the guard draws
 *  with the setting off (`headedTarget`), or lower by the change threshold where that is wider. */
function leastTaken(w: TailWindow, t: ScaleTail, slowest: number) {
  const { rules, dynamic } = w,
    top = t.top,
    target = headedTarget(
      t.fixed,
      slowest * dynamic.refreshMs * dynamic.cost.budgetShare,
      rules.dynamicResolutionHeadroomPercent / 100,
      dynamic.noise,
    ),
    own = target > t.fixed ? Math.min(top, scaleFor(t, target)) : top,
    share = Math.min(STEP_SCALE, 1 - rules.dynamicResolutionChangePercentThreshold / 100)
  return Math.max(w.bounds.min, own * share)
}

/**
 * The cadence judged on the tail's cost: the fastest whose budget it fits (`FITTED`) at the least
 * scale it is taken at (`leastTaken`); from the slowest, `slowest` refreshes — 30 images a second,
 * or the frame cap's —, the fastest its floor holds (`HELD`), so that a load too heavy for 30 images
 * a second is fitted to the cadence it is shown at. The one in force is kept while it holds its
 * budget whole.
 */
function judge(w: TailWindow, t: ScaleTail, fastest: number, slowest: number) {
  const least = leastTaken(w, t, slowest),
    { min } = w.bounds
  let k = fastest
  for (; k < MOST_REFRESHES; k++) {
    const share = k === t.k && t.firm ? (k < slowest ? 1 : KEPT) : k < slowest ? FITTED : 1
    if (scaleFor(t, budgetOf(k, w.dynamic.refreshMs) * share) >= (k < slowest ? least : min)) break
  }
  t.judged = 0
  t.firm = t.known || (t.firm && k === t.k)
  if (k === t.k) return
  // A slower cadence gives its pixels back at once, and leaves room to try a rise again.
  if (k > t.k) t.tried = 0
  setGoal(w, t, k, slowest)
  if (t.k > 0 && k > t.k && t.goal - t.s >= leastRise(w, t.s)) move(t, t.goal)
  t.k = k
}
/** The least the settings let scale `s` rise by. */
const leastRise = (w: TailWindow, s: number) =>
  (s * w.rules.dynamicResolutionChangePercentThreshold) / 100

/** A step under scale `s` (`STEP_SCALE`), the bounds' least at least. */
const floored = (w: TailWindow, s: number) => Math.max(w.bounds.min, s * STEP_SCALE)

/** The scale moved to `s`, whether it rose kept. */
function move(t: ScaleTail, s: number) {
  if (s === t.s) return
  t.rose = s > t.s
  t.lowered = s < t.s ? (t.moved < FRAMES ? t.lowered : 0) + 1 : 0
  t.s = s
  t.moved = t.asked = 0
}

/** The scale lowered to `goal`. On an unknown fixed part, a rise reads its own images first — told
 *  from the others, as pixels alone, the tail costs it too much —, and two lowerings that were not
 *  enough are followed by a whole step, which tells that part, rather than by as small ones without
 *  end. */
function lower(w: TailWindow, t: ScaleTail, goal: number) {
  if (!t.known && t.rose && t.moved < HALF) return
  const again = !t.known && t.lowered > 1 && t.moved < FRAMES
  move(t, again ? Math.min(goal, floored(w, t.s)) : goal)
}

/**
 * The scale moved toward its goal (`setGoal`): lowered to it where the tail passes the budget,
 * `dynamicResolutionChangePeriod` GPU times at least after it last moved, whatever the change
 * threshold — a budget passed is a cadence lost; raised a quarter of the way (`RISE`), a whole tail
 * after it last moved, by the change threshold at least (`dynamicResolutionChangePercentThreshold`)
 * and what a rise is worth (`SPARE`), asked for by as many images in a row, to its goal where less
 * would be left. Where the fixed part is unknown and the goal asks for no rise, one is tried by a
 * step (`STEP_SCALE`), once a load (`TRIED`): the tail read as pixels alone, a scale a heavier load
 * left low would never rise again.
 */
function fit(w: TailWindow, t: ScaleTail, slowest: number) {
  const { rules } = w,
    { s } = t,
    top = t.top,
    ms = tailAt(t, s)
  if (s > top) return move(t, top)
  if (t.moved < rules.dynamicResolutionChangePeriod) return
  setGoal(w, t, t.k, slowest)
  const { goal } = t
  if (ms > t.budget && goal < s) {
    lower(w, t, goal)
    return
  }
  const least = leastRise(w, s),
    worth = goal < top ? Math.max(SPARE * s, least) : least,
    asked = goal > s && goal - s >= worth
  t.asked = asked ? t.asked + 1 : 0
  if (t.moved < FRAMES) return
  if (asked) {
    if (t.asked < FRAMES) return
    const rise = Math.max((goal - s) * RISE, worth)
    move(t, goal - s - rise < worth ? goal : s + rise)
  } else if (
    !t.known &&
    top - s >= least &&
    s < top &&
    Math.abs(t.ratio - t.tried) > TRIED * t.ratio
  ) {
    t.tried = t.ratio
    move(t, clampLowWins(s / STEP_SCALE, s + least, top))
  }
}

/**
 * The GPU time the controller's history just recorded read into the tail — made with the first, from
 * all that history holds, so that the setting off holds and does nothing —, then, enough of them
 * read (`FIRST`), its cost, the cadence and the scale judged on it (`learnFixed`, `judge`, `fit`)
 * under the display's frame cap, `capFloor` refreshes. The guard's aim is the cadence, the slowest at
 * most: the pace shows a heavier load as fast as its costs allow. Whether the tail steers the scale
 * (`ScaleTail.s`).
 */
export function steerTail(w: TailWindow, capFloor: number) {
  const made = !w.tail,
    t = (w.tail ??= createScaleTail())
  keep(t, w.dynamic, made ? FRAMES : 1)
  t.judged++
  t.moved++
  t.since++
  if (t.count < FIRST) return false
  if (!(t.k > 0)) {
    t.s = w.s
    forgetFixed(t)
    t.since = FRAMES
  }
  learnFixed(t)
  setTop(w, t)
  const fastest = Math.max(1, capFloor),
    slowest = Math.max(leastRate(w.dynamic.refreshMs), capFloor)
  if (t.k < fastest || t.judged >= FRAMES) judge(w, t, fastest, slowest)
  w.aim.tail = Math.min(t.k, slowest)
  fit(w, t, slowest)
  return true
}
