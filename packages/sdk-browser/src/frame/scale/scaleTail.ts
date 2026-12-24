// THE GUARD ON ITS SLOWEST FRAMES (`dynamicResolutionFasterCadence`): the engine's own render scale
// (`renderScaleOption.ts` `RenderScaleBounds.guarded`) aimed at the display's fastest whole cadence
// the 95th percentile of its GPU times holds, rather than at 30 images a second on their mean
// (`scaleAim.ts` `guardAim`).
import { selectByKey } from '../../../../math/src/select.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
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

/**
 * The guard's tail, fields stored in place: the newest `FRAMES` GPU times, ms, the scales they were
 * drawn at, a scratch of their parts per pixel; how many it holds and where the next goes; the GPU
 * times read since the aim and since the scale last moved; the scale it steers to, which the
 * controller draws at (`scaleTick.ts`).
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
    dynamicResolutionHeadroomPercent: number
    dynamicResolutionChangePeriod: number
    dynamicResolutionChangePercentThreshold: number
    dynamicResolutionThrottlingMaxPercent: number
  }
  dynamic: { cost: { fixedMs: number } }
  aim: { tail: number }
  tail: ScaleTail
}

/** The tail forgotten, the aim back at the slowest cadence: another load, display or bounds, or a
 *  budget named. */
export function forgetTail(w: TailWindow) {
  const t = w.tail
  t.count = t.next = t.aimed = t.moved = 0
  w.aim.tail = 0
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

/** Whether the cadence of `k` refreshes is one faster the tail takes: never under the display's
 *  frame cap (`capFloor`), and a quarter of the pixels at most (`STEP_SCALE`, as an automatic
 *  scale's step) holds the tail within its budget less the headroom. */
function faster(
  w: TailWindow,
  fixed: number,
  part: number,
  k: number,
  period: number,
  capFloor: number,
) {
  const top = scaleTop(w.rules, w.bounds),
    headed = 1 - w.rules.dynamicResolutionHeadroomPercent / 100
  return (
    k >= Math.max(1, capFloor) &&
    scaleFor(fixed, part, budgetOf(k, period) * headed) >= Math.max(w.bounds.min, top * STEP_SCALE)
  )
}

/**
 * The guard's aim. Its first, once the tail is full: the fastest cadence the tail takes, from the
 * slowest (`faster`) — at once, whatever the cadence the pace shows, as the setting is switched on
 * while the page runs as when it opens. Then one cadence at a time and a whole tail apart
 * (`FRAMES`): a cadence slower where the scale's floor no longer holds the tail within the aim's
 * budget; one faster where it takes it. The floor and the headroom between them hold the aim
 * through the noise. The slowest is the display's frame cap where that is slower still: a budget of
 * fewer refreshes would lower the image for a cadence the cap never shows; a cap that moves holds the
 * aim within the two at once.
 */
function aimTail(w: TailWindow, fixed: number, part: number, period: number, capFloor: number) {
  const t = w.tail,
    slowest = Math.max(leastRate(period), capFloor)
  if (!(w.aim.tail > 0)) {
    let k = slowest
    while (faster(w, fixed, part, k - 1, period, capFloor)) k--
    w.aim.tail = k
    t.aimed = 0
    return
  }
  const k = (w.aim.tail = clamp(w.aim.tail, Math.max(1, capFloor), slowest))
  if (++t.aimed < FRAMES) return
  if (k < slowest && scaleFor(fixed, part, budgetOf(k, period)) < w.bounds.min) w.aim.tail = k + 1
  else if (faster(w, fixed, part, k - 1, period, capFloor)) w.aim.tail = k - 1
  else return
  t.aimed = 0
}

/**
 * The scale on the tail: lowered, `dynamicResolutionChangePeriod` GPU times at least after it last
 * moved, to the scale whose tail is the aim's budget less the headroom where its tail passes the
 * budget less half of it — before it passes the budget —; raised, a whole tail after it last moved
 * (`FRAMES`), a quarter of the way to it (`RISE`) where its tail is under that lowered budget less
 * the headroom again — a share of it, so above zero whatever the headroom —; held between. The band
 * and the wait hold it through the noise; it never leaves its bounds, the throttling's most
 * (`scaleTop`) nor the targets' upper bound.
 */
function fitTail(w: TailWindow, fixed: number, part: number, period: number) {
  const t = w.tail,
    { rules } = w,
    { s } = t
  if (++t.moved < rules.dynamicResolutionChangePeriod) return
  const budget = budgetOf(w.aim.tail, period),
    headroom = rules.dynamicResolutionHeadroomPercent / 100,
    { min } = w.bounds,
    top = Math.min(scaleTop(rules, w.bounds), w.max),
    tail = fixed + part * s * s,
    fit = clamp(scaleFor(fixed, part, budget * (1 - headroom)), min, top)
  let next = s
  if (tail > budget * (1 - headroom / 2)) next = Math.min(s, fit)
  else if (t.moved >= FRAMES && tail < budget * (1 - headroom) ** 2 && fit > s) {
    const least = (s * rules.dynamicResolutionChangePercentThreshold) / 100
    next = Math.min(fit, s + Math.max((fit - s) * RISE, least))
  }
  next = clamp(next, min, top)
  if (next === s) return
  t.s = next
  t.moved = 0
}

/**
 * A GPU time of `gpuMs` drawn at `scale` read into the tail, the setting `on` or not: switched on
 * while the page runs, the tail is already full, and the guard acts at once, as one that opened
 * with it. Then, the setting on and the tail full (`FRAMES`), the guard's aim and the scale it
 * steers to (`ScaleTail.s`) judged on it (`aimTail`, `fitTail`) on a refresh of `period` ms and the
 * display's frame cap, `capFloor` refreshes. Whether the tail steers the scale: else the guard is
 * today's, its aim and waits gone.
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
  if (!on) w.aim.tail = t.aimed = t.moved = 0
  if (!on || t.count < FRAMES) return false
  t.s = w.s
  const fixed = Math.max(0, w.dynamic.cost.fixedMs),
    part = tailPart(t, fixed)
  aimTail(w, fixed, part, period, capFloor)
  fitTail(w, fixed, part, period)
  return true
}
