// THE GUARD ON ITS SLOWEST FRAMES (`dynamicResolutionFasterCadence`): the engine's own render scale
// (`renderScaleOption.ts` `RenderScaleBounds.guarded`) aimed at the display's fastest whole cadence
// the 95th percentile of its GPU times holds, rather than at 30 images a second on their mean
// (`scaleAim.ts` `guardAim`).
//
// One rule, on the times drawn at the scale in force alone, no cost learnt. A faster cadence is
// tried by lowering the scale, by no more than a quarter of its pixels; it is kept where the tail
// holds its budget, else the scale is given back and no other try is made until the load changes or
// the retry says so (`scaleRetry.ts`). A cadence held, the scale rises by small steps, and a rise
// taken back doubles the wait before the next: a steady load changes its scale a bounded number of
// times. Where no cadence faster than the slowest is held, the scale is the setting off's own fit.
import { selectByKey } from '../../../../math/src/select.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { leastRate, STEP_SCALE } from './scaleAim.ts'
import { scaleTop, type DynamicResolution } from './dynamicResolution.ts'

/** The GPU times the tail is read over: about a second at 120 images a second, its 95th percentile
 *  then within a few hundredths of itself. */
const FRAMES = 128
/** The fewest the tail is judged on, and between two judgements: two slow images pass none. */
const SOME = 48
/** Those a scale of the setting off's own fit stands before a faster cadence is tried from it. */
const SETTLED = 2 * FRAMES
/** The share of the GPU times at or under the tail: the 95th percentile. */
const TAIL = 0.95
/** The newest GPU times a load just grown is told on, and the share of them at or under the budget it
 *  then passes: half, so never on one slow image, nor on regular ones. */
const FEW = 16
const MOST = 0.5
/** The share of a budget a faster cadence is taken with and its scale fitted to: the tail's noise. */
const FITTED = 0.95
/** The least a rise of the scale is worth, a share of it, and how far it goes toward the most. */
const SPARE = 0.04
const RISE = 0.25
/** How far the mean GPU time parts from the load's, a share of it, for the load to be another. */
const CHANGE = 0.06
/** The most whole tails waited before a rise, the wait doubled by each one taken back. */
const MOST_WAITS = 64
/** Two scales this close, a share, are one. */
const SAME = 1e-6

/** What the guard on its tail reads and moves of the controller (`scaleWindow.ts`): the scale and
 *  its bounds, the targets' upper bound, the settings, its history of GPU times
 *  (`dynamicResolution.ts`), the aim; its tail, none while the setting is off. */
export interface TailWindow {
  readonly s: number
  max: number
  bounds: { min: number; max: number }
  rules: {
    dynamicResolutionChangePercentThreshold: number
    dynamicResolutionThrottlingMaxPercent: number
  }
  dynamic: Pick<
    DynamicResolution,
    'capacity' | 'newest' | 'size' | 'gpuMs' | 'fractions' | 'refreshMs'
  >
  aim: { tail: number }
  tail: ScaleTail | undefined
}

/**
 * The guard's tail, fields stored in place:
 * - the newest `FRAMES` GPU times drawn at the scale in force, ms, a scratch, how many it holds and
 *   where the next goes, and those read since it was last judged and since the scale moved;
 * - the cadence, refreshes, and the scale it steers to, which the controller draws at
 *   (`scaleTick.ts`); the most and the least it may be;
 * - what a try gives back where it fails, the cadence and the scale it left, 0 refreshes where none
 *   is held; whether one failed on this load, its scale given back then held, and whether the last one was
 *   lowered to fit already;
 * - the least and the most the load's mean GPU time may be at this scale, ms, and whether the load
 *   last found is lighter;
 * - the whole tails waited before a rise, and the scale it last rose from, 0 where it
 *   was moved otherwise since.
 */
const createScaleTail = () => ({
  ms: new Float64Array(FRAMES),
  sorted: new Float64Array(FRAMES),
  count: 0,
  next: 0,
  judged: 0,
  moved: 0,
  k: 0,
  s: 0.5,
  top: 0.5,
  floor: 0.5,
  keptK: 0,
  keptS: 0.5,
  refused: false,
  held: false,
  lowered: false,
  low: 0,
  high: Infinity,
  lighter: false,
  waits: 1,
  from: 0,
})
export type ScaleTail = ReturnType<typeof createScaleTail>

/** The tail gone, the aim back at the slowest cadence: another display or bounds, a budget named,
 *  or the setting off, which then holds nothing. */
export function forgetTail(w: Pick<TailWindow, 'tail' | 'aim'>) {
  w.tail = undefined
  w.aim.tail = 0
}

/** The newest `n` GPU times of the controller's own history kept, those drawn at the scale in force:
 *  read there, a call passes no number boxed. */
function keep(t: ScaleTail, h: TailWindow['dynamic'], n: number) {
  for (let back = Math.min(n, h.size) - 1; back >= 0; back--) {
    const slot = (h.newest - back + h.capacity) % h.capacity
    if (!(h.gpuMs[slot] >= 0 && Math.abs(h.fractions[slot] - t.s) <= SAME * t.s)) continue
    t.ms[t.next] = h.gpuMs[slot]
    t.next = (t.next + 1) % FRAMES
    t.count = Math.min(t.count + 1, FRAMES)
    t.judged++
    t.moved++
  }
}

const itself = (ms: number) => ms

/** The GPU time the share `share` of the newest `n` are at or under, ms. */
function tailOf(t: ScaleTail, n: number, share: number) {
  for (let i = 0; i < n; i++) t.sorted[i] = t.ms[(t.next - 1 - i + FRAMES) % FRAMES]
  const at = (Math.ceil(share * n) - 1) | 0
  selectByKey(t.sorted, itself, 0, n, at)
  return t.sorted[at]
}

/** The tail's budget for a cadence of `k` refreshes of `period` ms: its interval less the margin
 *  the pace gives a frame (`../framePaceLaw.ts` `FRAME_MARGIN_MS`). */
const budgetOf = (k: number, period: number) => k * period - FRAME_MARGIN_MS

/** The fastest cadence from `k` refreshes on whose budget holds a tail of `ms`, `most` at the most. */
function cadenceOf(ms: number, k: number, most: number, period: number) {
  while (k < most && ms > budgetOf(k, period)) k++
  return k
}

/** The scale moved to `s`, the times at the last one gone; what the load may cost there, all of it
 *  pixels or none. */
function move(t: ScaleTail, s: number) {
  const pixels = (s / t.s) ** 2
  if (pixels < 1) t.low *= pixels
  else t.high *= pixels
  t.from = 0
  t.s = s
  t.count = t.judged = t.moved = 0
}

/** The load read in its mean GPU time: one that parts from it (`CHANGE`) is another, whose faster
 *  cadences and rises are tried anew, the older times gone. */
function readLoad(t: ScaleTail) {
  let mean = 0
  for (let i = 0; i < FRAMES; i++) mean += t.ms[i] / FRAMES
  const lighter = mean < t.low * (1 - CHANGE)
  if (lighter || mean > t.high * (1 + CHANGE)) {
    t.refused = t.held = false
    t.waits = 1
    t.lighter = lighter
    t.count = FEW
  } else if (t.low === t.high) return
  t.low = t.high = mean
}

/** The tail `ms` over the budget of the cadence in force: a scale lowered for it is lowered to fit
 *  it, as if every millisecond were of pixels, then to its least. There, or where even so it would
 *  not hold, the cadence is the one the tail holds, `slowest` at the most, and the scale is given back where that is no faster
 *  than before. */
function pass(t: ScaleTail, ms: number, slowest: number, period: number) {
  const { from } = t,
    fitted = fitTo(t, ms, t.k, period)
  if (from > 0) t.waits = Math.min(2 * t.waits, MOST_WAITS)
  t.from = 0
  t.held = false
  if (t.keptK > 0 && t.s > t.floor * (1 + SAME) && fitted >= t.floor) {
    move(t, from > 0 ? Math.min(from, fitted) : t.lowered ? t.floor : fitted)
    t.lowered = true
    return
  }
  t.k = cadenceOf(ms, t.k, slowest, period)
  if (!(t.keptK > 0) || t.k < t.keptK) return
  t.refused = t.held = true
  t.k = t.keptK
  t.keptK = 0
  move(t, Math.min(t.keptS, t.top))
}

/** The scale the tail `ms` fits its share of the budget of `k` refreshes at, every millisecond of
 *  pixels: the lowest where it is to go down, the highest sure to hold where it is to rise. */
const fitTo = (t: ScaleTail, ms: number, k: number, period: number) =>
  t.s * Math.sqrt((FITTED * budgetOf(k, period)) / ms)

/** The scale raised toward its most where the tail `ms` leaves room for it, a quarter of the way at
 *  once and `least` at the least; with no room left, once to its most on a load found lighter, which
 *  may be of less pixels. Whether it is to rise, the wait since it moved over or not. */
function rise(t: ScaleTail, ms: number, least: number, period: number) {
  const sure = Math.min(t.top, fitTo(t, ms, t.k, period)),
    goal = sure < t.top && sure - t.s < least && t.lighter ? t.top : sure,
    room = goal - t.s
  if (!(room > SAME * t.s) || (goal < t.top && room < least)) return false
  if (t.moved < FRAMES * t.waits) return true
  if (goal > sure) t.lighter = false
  const step = goal > sure ? room : Math.max((t.top - t.s) * RISE, least)
  const from = t.s
  move(t, room - step < least ? goal : from + step)
  t.from = from
  return true
}

/** A faster cadence tried, `fastest` at the most: the fastest the tail `ms` would hold, every
 *  millisecond of pixels, at the least scale, `share` of the one in force. */
function tryFaster(w: TailWindow, t: ScaleTail, ms: number, fastest: number, share: number) {
  const { refreshMs: period } = w.dynamic
  if (!(t.keptK > 0)) t.floor = clamp(t.s * share, w.bounds.min, t.s)
  const k = cadenceOf((ms * (t.floor / t.s) ** 2) / FITTED, fastest, t.k, period)
  if (k >= t.k) return
  t.keptK = t.k
  t.keptS = t.s
  t.k = k
  move(t, clamp(fitTo(t, ms, k, period), t.floor, t.s))
  t.lowered = true
  t.lighter = false
}

/** A load grown on the cadence in force, told by its newest times alone; else, once in `SOME`, the
 *  tail judged: the cadence and the scale it leaves, between `fastest` and `slowest` refreshes. */
function judge(w: TailWindow, t: ScaleTail, fastest: number, slowest: number) {
  const { refreshMs: period } = w.dynamic
  if (steers(t, slowest)) {
    const few = tailOf(t, FEW, MOST)
    if (few > budgetOf(t.k, period)) {
      t.count = t.judged = FEW
      return pass(t, few, slowest, period)
    }
  }
  if (t.judged < SOME) return
  t.judged = 0
  if (t.count === FRAMES) readLoad(t)
  if (t.count < SOME) return
  const ms = tailOf(t, t.count, TAIL),
    threshold = w.rules.dynamicResolutionChangePercentThreshold / 100
  if (steers(t, slowest) && ms > budgetOf(t.k, period)) return pass(t, ms, slowest, period)
  t.lowered = false
  if (t.s >= t.keptS) t.keptK = 0
  t.k = cadenceOf(t.keptK > 0 ? ms / FITTED : ms, fastest, t.k, period)
  if (t.k < slowest && rise(t, ms, t.s * Math.max(SPARE, threshold), period)) return
  // A scale of the setting off's fit is tried from once it stands: at its most, or settled.
  const stands = steers(t, slowest) || t.s >= t.top || t.moved >= SETTLED
  if (stands && !t.refused) tryFaster(w, t, ms, fastest, Math.min(STEP_SCALE, 1 - threshold))
}

/** Whether the tail steers the scale: a cadence faster than the slowest is held, or the scale a
 *  try gave back is. */
const steers = (t: ScaleTail, slowest: number) => t.k < slowest || t.held

/**
 * The GPU time the controller's history just recorded read into the tail — made with the first, from
 * all that history holds, so that the setting off holds and does nothing — and judged once in `FEW`
 * under the display's frame cap, `capFloor` refreshes. The guard's aim is the cadence, the slowest at
 * most. Whether the tail steers the scale (`ScaleTail.s`), which is else the setting off's.
 */
export function steerTail(w: TailWindow, capFloor: number) {
  const made = !w.tail,
    t = (w.tail ??= createScaleTail()),
    fastest = Math.max(1, capFloor),
    slowest = Math.max(leastRate(w.dynamic.refreshMs), capFloor)
  if (made) {
    t.s = w.s
    t.k = slowest
  }
  t.k = clamp(t.k, fastest, slowest)
  if (t.k >= t.keptK) t.keptK = 0
  t.top = clampLowWins(scaleTop(w.rules, w.bounds), w.bounds.min, w.max)
  const steered = steers(t, slowest)
  if (!steered && w.s !== t.s) move(t, w.s)
  if (steered && t.s > t.top) move(t, t.top)
  keep(t, w.dynamic, made ? FRAMES : 1)
  if (t.count >= FEW && t.judged % FEW === 0) judge(w, t, fastest, slowest)
  w.aim.tail = t.k
  return steered || steers(t, slowest)
}
