// WHAT THE GUARD'S TAIL COSTS (`scaleTail.ts`): the 95th percentile of its GPU times as a fixed part,
// which no scale shortens, and a part per pixel. Told by the times drawn at two scales, held until the
// load costs something else.
import { selectByKey } from '../../../../math/src/select.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/** The GPU times the tail is read over: about a second at 120 images a second, its 95th percentile
 *  then within a few hundredths of itself. The cadence is judged at most once per as many GPU times,
 *  and the scale rises at most once: the tail it read then gone. */
export const FRAMES = 128
/** The share of the GPU times at or under the tail: the 95th percentile. */
const TAIL = 0.95
/** How far the tail parts from the one the cost held tells, a share of it, for the load to be
 *  another, its fixed part then unknown again; or as much of what its slowest frames took over the
 *  mean, where that noise is wider. */
const CHANGE = 0.08
const NOISE = 0.6
/** The least part per pixel divided by, ms at full scale: under any a timer reads. */
const LEAST_PART = 1e-9
/** How far apart the squared scales are to lie to tell the fixed part, their standard deviation a
 *  share of their mean; the most its standard error may be, a share of the mean GPU time; the GPU
 *  times after a move it is told at: as many of each scale. */
const SPREAD = 0.05
const SURE = 0.05
export const HALF = FRAMES / 2

/** The controller's own history of GPU times (`dynamicResolution.ts`), as the tail reads it. */
export interface TailTimes {
  capacity: number
  newest: number
  size: number
  gpuMs: Float64Array
  fractions: Float64Array
}

/**
 * The guard's tail, fields stored in place:
 * - the newest `FRAMES` GPU times, ms, the scales they were drawn at, a scratch, how many it holds
 *   and where the next goes;
 * - the GPU times read since the cadence was judged, since the scale last moved, since a rise was
 *   first asked for in a row and since the load was found another;
 * - the cadence, refreshes, 0 before the first; the scale it steers to, which the controller draws at
 *   (`scaleTick.ts`); the most it may be, where the load ends in that cadence and the budget, ms;
 * - its cost: the mean's fixed part and part per pixel at full scale, ms, the tail over that mean,
 *   and the two parts of the tail's own cost, that ratio times the mean's;
 * - whether the fixed part is known, whether the cadence was judged on it, the ratio it was learnt at
 *   and its standard error, ms;
 * - whether the scale last rose, how many times in a row it was lowered, the ratio a rise was last
 *   tried at to learn the fixed part, or a heavier load was found at, 0 for none.
 */
export function createScaleTail() {
  return {
    ms: new Float64Array(FRAMES),
    scales: new Float64Array(FRAMES),
    over: new Float64Array(FRAMES),
    count: 0,
    next: 0,
    judged: 0,
    moved: 0,
    asked: 0,
    since: 0,
    k: 0,
    s: 0.5,
    top: 0.5,
    goal: 0.5,
    budget: 0.5,
    meanFixed: 0.5,
    meanPart: 0.5,
    ratio: 0.5,
    fixed: 0.5,
    part: 0.5,
    known: false,
    firm: false,
    rose: false,
    lowered: 0,
    learntRatio: 0.5,
    error: 0.5,
    tried: 0.5,
  }
}

export type ScaleTail = ReturnType<typeof createScaleTail>

/** The fixed part held is unknown again: another load, or a faster cadence tried again
 *  (`scaleRetry.ts`), which learns it anew. */
export function forgetFixed(t: ScaleTail) {
  t.known = false
  t.meanFixed = t.tried = 0
  t.meanPart = 1
}

/** The newest `n` GPU times of the controller's own history kept, the last image's last
 *  (`recordFrame`): read there, a call passes no number boxed. */
export function keep(t: ScaleTail, h: TailTimes, n: number) {
  for (let back = Math.min(n, h.size, FRAMES) - 1; back >= 0; back--) {
    const slot = (h.newest - back + h.capacity) % h.capacity
    if (!(h.gpuMs[slot] >= 0 && h.fractions[slot] > 0)) continue
    t.ms[t.next] = h.gpuMs[slot]
    t.scales[t.next] = h.fractions[slot]
    t.next = (t.next + 1) % FRAMES
    t.count = Math.min(t.count + 1, FRAMES)
  }
}

const itself = (ms: number) => ms

/** The tail's cost, `t.fixed` and `t.part`: the mean's (`meanFixed`, `meanPart`), times the 95th
 *  percentile of each GPU time over what the mean's told at its scale — one cost for every scale the
 *  times were drawn at, so a scale just moved reads the times before it. Selected in place: a frame
 *  makes no object. */
function readTail(t: ScaleTail) {
  const { ms, scales, over, count, meanFixed, meanPart } = t
  for (let i = 0; i < count; i++) over[i] = ms[i] / (meanFixed + meanPart * scales[i] * scales[i])
  const at = (Math.ceil(TAIL * count) - 1) | 0
  selectByKey(over, itself, 0, count, at)
  t.ratio = over[at]
  t.fixed = t.ratio * meanFixed
  t.part = t.ratio * meanPart
}

/** The tail at scale `s`, ms. */
export const tailAt = (t: ScaleTail, s: number) => t.fixed + t.part * s * s

/** The scale whose tail is `target` ms: 0 where the fixed part alone passes it, past any bound where
 *  no part scales. One expression, no branch: a frame boxes no number. */
export const scaleFor = (t: ScaleTail, target: number) =>
  Math.sqrt(Math.max(0, target - t.fixed) / Math.max(t.part, LEAST_PART))

/**
 * The fixed part of the tail's cost, told by the GPU times it holds: the intercept of their least
 * squares line over the squared scales, where those lie apart (`SPREAD`) and its standard error is
 * small (`SURE`), so by the images around a move of the scale (`HALF`, and as the cadence is judged).
 * Held past them — or the cadence it refused would be tried again without end — until the tail
 * parts from what that cost told (`CHANGE`): another load, whose own times alone the next line is
 * drawn through. No rise is tried to learn a heavier one's: its lowerings tell it.
 */
export function learnFixed(t: ScaleTail) {
  readTail(t)
  const { learntRatio: learnt } = t
  if (t.known && Math.abs(t.ratio - learnt) > Math.max(CHANGE * learnt, NOISE * (learnt - 1))) {
    const heavier = t.ratio > learnt
    forgetFixed(t)
    t.firm = false
    t.since = 0
    readTail(t)
    if (heavier) t.tried = t.ratio
  }
  if ((t.moved !== HALF && t.judged < FRAMES) || !fitLine(t)) return
  t.known = true
  readTail(t)
  t.learntRatio = t.ratio
}

/** The line of `learnFixed`: whether it tells the fixed part, then the mean's cost. */
function fitLine(t: ScaleTail) {
  const { ms, scales } = t,
    n = Math.min(t.count, t.since),
    from = t.next - n + FRAMES
  let meanX = 0,
    meanY = 0
  for (let i = 0; i < n; i++) {
    const at = (from + i) % FRAMES
    meanX += (scales[at] * scales[at]) / n
    meanY += ms[at] / n
  }
  let xx = 0,
    xy = 0,
    yy = 0
  for (let i = 0; i < n; i++) {
    const at = (from + i) % FRAMES,
      x = scales[at] * scales[at] - meanX,
      y = ms[at] - meanY
    xx += x * x
    xy += x * y
    yy += y * y
  }
  if (n < 3 || xx < n * (SPREAD * meanX) ** 2) return false
  const slope = xy / xx,
    fixed = meanY - slope * meanX,
    noise = Math.max(0, yy - slope * xy) / (n - 2),
    error = Math.sqrt(noise * (1 / n + (meanX * meanX) / xx))
  if (!(slope >= -error / meanX) || error > (t.known ? t.error : SURE * meanY)) return false
  t.error = error
  t.meanFixed = clamp(fixed, 0, meanY)
  t.meanPart = (meanY - t.meanFixed) / meanX
  return true
}
