// THE GUARD ON ITS SLOWEST FRAMES (`dynamicResolutionFasterCadence`): the engine's own render scale
// (`renderScaleOption.ts` `RenderScaleBounds.guarded`) aimed at the display's fastest whole cadence
// the 95th percentile of its GPU times holds, rather than at 30 images a second on their mean
// (`scaleAim.ts` `guardAim`).
import { selectByKey } from '../../../../math/src/select.ts'
import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { leastRate, STEP_SCALE } from './scaleAim.ts'
import { scaleTop } from './dynamicResolution.ts'

/** The GPU times the tail is read over: about a second at 120 images a second, its 95th percentile
 *  then within a few hundredths of itself. An aim moves at most once per as many GPU times, and the
 *  scale rises at most once: the tail it read then gone. */
const FRAMES = 128
/** The share of the GPU times at or under the tail: the 95th percentile. */
const TAIL = 0.95
/** How far a rise of the scale goes toward the one the tail allows at once: a quarter of the way,
 *  the change threshold at least (`dynamicResolutionChangePercentThreshold`), so it ends. */
const RISE = 0.25
/** The share of a cadence's budget the tail is fitted to, as the cadence is taken and as the scale
 *  follows it: with none left free, the noise of the tail took and gave back a cadence without end. */
const FITTED = 0.95
/** The least a rise of the scale is worth, a share of it: under it, the noise of the tail. */
const SPARE = 0.04
/** How far apart, a share of the lesser, two squared scales are to tell the fixed part, and the
 *  share of it held (`learnLost`). */
const SPREAD = 0.1
const HELD = 0.99

/**
 * The guard's tail, fields stored in place: the newest `FRAMES` GPU times, ms, the scales they were
 * drawn at, a scratch of their parts per pixel; how many it holds and where the next goes; the GPU
 * times read since the aim and since the scale last moved; the scale it steers to, which the
 * controller draws at (`scaleTick.ts`); the tail and the scale the cadence was taken at, and the
 * fixed part a cadence given up told (`learnLost`), ms, 0 while unknown; whether it steers.
 */
export function createScaleTail() {
  return {
    ms: new Float64Array(FRAMES),
    scales: new Float64Array(FRAMES),
    parts: new Float64Array(FRAMES),
    count: 0,
    next: 0,
    aimed: 0,
    moved: 0,
    s: 1,
    takenMs: 0,
    takenAt: 0,
    fixedMs: 0,
    steers: false,
  }
}

type ScaleTail = ReturnType<typeof createScaleTail>

/** What the guard on its tail reads and moves of the controller (`scaleWindow.ts`): the scale and
 *  its bounds, the targets' upper bound, the settings, the cost model's fixed part, the aim. */
interface TailWindow {
  readonly s: number
  max: number
  bounds: { min: number; max: number }
  rules: {
    dynamicResolutionChangePeriod: number
    dynamicResolutionChangePercentThreshold: number
    dynamicResolutionThrottlingMaxPercent: number
  }
  dynamic: { framesSinceChange: number; cost: { fixedMs: number; targetShare: number } }
  aim: { tail: number }
  tail: ScaleTail
}

/** The tail forgotten, the aim back at the slowest cadence: another load, display or bounds, or a
 *  budget named. */
export function forgetTail(w: TailWindow) {
  w.tail.count = w.tail.next = 0
  forgetAim(w)
}

function forgetAim(w: TailWindow) {
  const t = w.tail
  t.aimed = t.moved = t.fixedMs = w.aim.tail = 0
  t.steers = false
}

const itself = (ms: number) => ms

/** The tail's part per pixel at full scale, ms: the 95th percentile of each GPU time less the
 *  fixed part, over its squared scale — one cost model for every scale the times were drawn at,
 *  so a scale just moved reads the times before it. Selected in place: a frame makes no object. */
function tailPart(t: ScaleTail, fixed: number) {
  for (let i = 0; i < t.count; i++)
    t.parts[i] = Math.max(0, t.ms[i] - fixed) / (t.scales[i] * t.scales[i])
  const at = Math.ceil(TAIL * t.count) - 1
  selectByKey(t.parts, itself, 0, t.count, at)
  return t.parts[at]
}

/** The scale whose tail is `target` ms on a fixed part of `fixed` and a part per pixel `part`: 0
 *  where the fixed part alone passes it, the most there is where no part scales. */
const scaleFor = (fixed: number, part: number, target: number) =>
  target <= fixed ? 0 : part > 0 ? Math.sqrt((target - fixed) / part) : Infinity

/** The tail's budget for a cadence of `k` refreshes of `period` ms: its interval less the margin
 *  the pace gives a frame (`../framePaceLaw.ts` `FRAME_MARGIN_MS`). */
const budgetOf = (k: number, period: number) => k * period - FRAME_MARGIN_MS

/** The most the scale is drawn at: the throttling's (`scaleTop`) and the targets' upper bound, which a
 *  memory cap lowers, never under the bounds' least. */
const topOf = (w: TailWindow) => clampLowWins(scaleTop(w.rules, w.bounds), w.bounds.min, w.max)

/** The least scale a faster cadence is taken at: a quarter of the pixels fewer (`STEP_SCALE`, as an
 *  automatic scale's step) than the guard's own fit draws at the slowest cadence for its headroom
 *  (`CostModel.targetShare`), the most where no scale holds that; or lower by the change threshold,
 *  as that fit may stay (`dynamicResolutionChangePercentThreshold`). */
function leastTaken(w: TailWindow, fixed: number, part: number, slowestMs: number) {
  const top = topOf(w),
    own = scaleFor(fixed, part, slowestMs * w.dynamic.cost.targetShare),
    share = Math.min(STEP_SCALE, 1 - w.rules.dynamicResolutionChangePercentThreshold / 100)
  return Math.max(w.bounds.min, (own > 0 ? Math.min(own, top) : top) * share)
}

/** The fixed part a cadence given up tells: the tail at the scale it was taken at and at the one it
 *  fell to are two points of the cost model, where the model itself, its frames all at one scale,
 *  forgot its split — or the same cadence would be tried again without end. Held a little under, so
 *  a load that no scale shortens reads as no lighter by its noise. */
function learnLost(t: ScaleTail, ms: number) {
  const at = t.s * t.s,
    apart = t.takenAt * t.takenAt - at
  if (apart < SPREAD * at) return
  t.fixedMs = Math.max(0, ms - (Math.max(0, t.takenMs - ms) / apart) * at) * HELD
}

/**
 * The guard's aim: the fastest cadence, from the display's frame cap (`capFloor`), whose budget the
 * tail fits (`FITTED`) at a scale it is taken at (`leastTaken`) — its first, once the tail is full, at
 * once, as the setting is switched on while the page runs as when it opens; then one cadence at a
 * time and a whole tail apart (`FRAMES`), a slower one where the scale's floor no longer holds the
 * budget whole, down to the slowest (`slowest`): 30 images a second, or the frame cap's.
 */
function aimTail(
  w: TailWindow,
  fixed: number,
  part: number,
  period: number,
  capFloor: number,
  slowest: number,
) {
  const t = w.tail,
    fastest = Math.max(1, capFloor),
    first = !(w.aim.tail > 0)
  let k = first ? slowest : clamp(w.aim.tail, fastest, slowest)
  if (first || ++t.aimed >= FRAMES) {
    const last = k
    if (k < slowest && scaleFor(fixed, part, budgetOf(k, period)) < w.bounds.min) k++
    else {
      const least = leastTaken(w, fixed, part, slowest * period)
      while (k > fastest && scaleFor(fixed, part, budgetOf(k - 1, period) * FITTED) >= least) {
        k--
        if (!first) break
      }
    }
    if (first || k !== last) t.aimed = 0
  }
  w.aim.tail = k
}

/**
 * The scale on the tail, moved toward the one whose tail fits the aim's budget (`FITTED`): lowered to
 * it where the tail passes the budget whole, `dynamicResolutionChangePeriod` GPU times at least after
 * it last moved; raised a quarter of the way (`RISE`), a whole tail after it last moved (`FRAMES`),
 * by `dynamicResolutionChangePercentThreshold` at least, where the rise is worth it (`SPARE`) or
 * reaches the most. The threshold holds no lowering back: a budget passed is a cadence lost. It
 * never leaves its bounds nor the most it is drawn at (`topOf`).
 */
function fitTail(w: TailWindow, fixed: number, part: number, budget: number) {
  const t = w.tail,
    { rules } = w,
    { s } = t,
    top = topOf(w)
  if (++t.moved < rules.dynamicResolutionChangePeriod) return
  const goal = clamp(scaleFor(fixed, part, budget * FITTED), w.bounds.min, top),
    least = (s * rules.dynamicResolutionChangePercentThreshold) / 100
  let next = Math.min(s, top)
  if (fixed + part * s * s > budget) next = Math.min(next, goal)
  else if (goal > s && t.moved >= FRAMES && (goal >= top || goal - s >= SPARE * s))
    next = Math.min(goal, s + Math.max((goal - s) * RISE, least))
  if (next === s) return
  t.s = next
  t.moved = 0
}

/**
 * A GPU time of `gpuMs` drawn at `scale` read into the tail, the setting `on` or not: switched on
 * while the page runs, the tail is already full, and the guard acts at once, as one that opened
 * with it: two numbers stored a GPU time, in arrays made once, is all the setting costs off, and
 * is kept for that. Then, the setting on and the tail full (`FRAMES`), the guard's aim and the scale it
 * steers to (`ScaleTail.s`) judged on it (`aimTail`, `fitTail`) on a refresh of `period` ms and the
 * display's frame cap, `capFloor` refreshes. Whether the tail steers the scale: off, or at the
 * slowest cadence where the scale's floor is not known to hold it (`ScaleTail.steers`), the guard
 * is its own, so the setting is no slower there and shows no fewer pixels for nothing.
 */
export function steerTail(
  w: TailWindow,
  gpuMs: number,
  scale: number,
  period: number,
  capFloor: number,
  on: boolean,
) {
  const t = w.tail
  t.ms[t.next] = gpuMs
  t.scales[t.next] = scale
  t.next = (t.next + 1) % FRAMES
  t.count = Math.min(t.count + 1, FRAMES)
  if (!on) forgetAim(w)
  if (!on || t.count < FRAMES) return false
  t.s = w.s
  // The model's own fixed part where it knows it: the one held, older, is dropped.
  const { fixedMs } = w.dynamic.cost
  if (fixedMs > 0) t.fixedMs = 0
  const fixed = Math.max(fixedMs, t.fixedMs),
    part = tailPart(t, fixed),
    slowest = Math.max(leastRate(period), capFloor)
  // A tail under the fixed part held is a lighter load: it is learnt again.
  if (part <= 0) t.fixedMs = 0
  const before = w.aim.tail
  aimTail(w, fixed, part, period, capFloor, slowest)
  const aim = w.aim.tail,
    budget = budgetOf(aim, period),
    holds = scaleFor(fixed, part, t.steers ? budget : budget * FITTED) >= w.bounds.min,
    steers = aim < slowest || (fixed > 0 && holds),
    ms = fixed + part * t.s * t.s
  // A cadence given up gives its pixels back at once: the fit begins again from the most.
  const lost = (before > 0 && aim > before) || (t.steers && !steers)
  if (lost) {
    learnLost(t, ms)
    t.s = topOf(w)
    t.moved = w.rules.dynamicResolutionChangePeriod
    w.dynamic.framesSinceChange = 0
  }
  if (aim !== before || steers !== t.steers) {
    t.takenMs = ms
    t.takenAt = w.s
  }
  t.steers = steers
  if (!steers) return lost
  fitTail(w, fixed, part, budget)
  return true
}
