// THE GUARD ON ITS SLOWEST FRAMES (`dynamicResolutionFasterCadence`): the engine's own render scale
// (`renderScaleOption.ts` `RenderScaleBounds.guarded`) aimed at the display's fastest whole cadence
// the 95th percentile of its GPU times holds, rather than at 30 images a second on their mean
// (`scaleAim.ts` `guardAim`).
//
// One rule, on the times drawn at the scale in force alone, no cost learnt. A faster cadence is
// tried by lowering the scale, by no more than a quarter of its pixels; it is kept where the tail
// holds its budget, else the scale is given back. A cadence held, the scale rises by small steps.
// Whatever fails, a try, a rise or a cadence held a while, is tried again after a wait, and each
// failure doubles the wait up to a longest one: a steady load is tried seldom, and no cadence is
// given up for good. The wait is the first one again after a cadence held long, or on a load clearly
// lighter than those tried. Where no cadence faster than the slowest is held, the scale is the setting
// off's own fit, or the one a try gave back.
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
/** The images waited after a first failure, doubled by each one after it up to the longest; those a
 *  cadence, or a rise, is to be held for its loss to count as a first one. */
const FIRST = 512
const LONGEST = 16 * FIRST
const HELD = 6 * FIRST
/** How far below the load tried the median GPU time is, a share of it, for the load to be lighter;
 *  and how many times over it for the load tried to be another one. */
const LIGHTER = 0.04
const HEAVIER = 1.5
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
 *   is held; whether the scale is one given back, then held; whether the last one was lowered to
 *   fit already; the scale it last rose from, 0 where it was moved otherwise since;
 * - the wait after the last failure, 0 on a load just found lighter, and what is left of it, images;
 *   the images the cadence has been held for, and those the one a try left had been; the lightest
 *   load tried, its median GPU time, ms, and the scale it was read at.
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
  held: false,
  lowered: false,
  from: 0,
  wait: FIRST / 2,
  left: 0,
  since: 0,
  keptSince: 0,
  load: 0,
  loadS: 0.5,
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
    t.since++
    if (t.left > 0) t.left--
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

/** The scale moved to `s`, the times at the last one gone. */
function move(t: ScaleTail, s: number) {
  t.from = 0
  t.s = s
  t.count = t.judged = t.moved = 0
}

/** The least the load tried costs at the scale in force, ms: all of it pixels where lower. */
const leastLoad = (t: ScaleTail) => t.load * Math.min(1, (t.s / t.loadS) ** 2)

/** The load a try or a rise is made on, of the median `ms`: the lightest kept of those near it,
 *  unless read at a higher scale, which tells little of a lower one. */
function tried(t: ScaleTail, ms: number) {
  if (ms > leastLoad(t) && ms < leastLoad(t) * HEAVIER && t.s >= t.loadS) return
  t.load = ms
  t.loadS = t.s
}

/** A try, a rise or a cadence `lost`: the next one waits twice as long, or the first wait again after
 *  a cadence held long. */
function fail(t: ScaleTail, lost: boolean) {
  t.wait = t.left = lost && t.since >= HELD ? FIRST : clamp(2 * t.wait, FIRST, LONGEST)
}

/** A load clearly lighter than those tried, of the median `ms`: the waits forgotten. */
function readLoad(t: ScaleTail, ms: number) {
  if (ms >= leastLoad(t) * (1 - LIGHTER)) return
  t.held = false
  t.wait = t.left = t.load = t.moved = 0
  tried(t, ms)
}

/** The tail `ms` over the budget of the cadence in force: a scale lowered for it is lowered to fit
 *  it, as if every millisecond were of pixels, then to its least. There, or where even so it would
 *  not hold, the cadence is the one the tail holds, `slowest` at the most, and the scale is given
 *  back where that is no faster than before. */
function pass(t: ScaleTail, ms: number, slowest: number, period: number) {
  const from = t.moved < HELD ? t.from : 0,
    fitted = fitTo(t, ms, t.k, period)
  if (from > 0) fail(t, false)
  t.from = 0
  t.held = false
  if (t.keptK > 0 && t.s > t.floor * (1 + SAME) && fitted >= t.floor) {
    move(t, from > 0 ? Math.min(from, fitted) : t.lowered ? t.floor : fitted)
    t.lowered = true
    return
  }
  if (!(from > 0) && t.k < slowest) fail(t, true)
  t.k = cadenceOf(ms, t.k, slowest, period)
  t.since = 0
  if (!(t.keptK > 0) || t.k < t.keptK) return
  t.held = true
  t.k = t.keptK
  t.since = t.keptSince
  t.keptK = 0
  move(t, Math.min(t.keptS, t.top))
}

/** The scale the tail `ms` fits its share of the budget of `k` refreshes at, every millisecond of
 *  pixels: the lowest where it is to go down, the highest sure to hold where it is to rise. */
const fitTo = (t: ScaleTail, ms: number, k: number, period: number) =>
  t.s * Math.sqrt((FITTED * budgetOf(k, period)) / ms)

/** The scale raised toward its most where the tail `ms` leaves room for it, a quarter of the way at
 *  once and `least` at the least; with no such room, at once to its most, which a load of few pixels
 *  holds, once on a load found lighter. Whether it is to rise, the tail it is read on whole or not. */
function rise(t: ScaleTail, ms: number, load: number, least: number, period: number) {
  const { s: from, top } = t,
    sure = Math.min(top, fitTo(t, ms, t.k, period)),
    goal = sure < top && sure - from < least && t.wait === 0 ? top : sure,
    room = goal - from
  if (!(room > SAME * from) || (goal < top && room < least)) return false
  if (t.moved < FRAMES) return true
  const step = goal > sure ? room : Math.max((top - from) * RISE, least)
  tried(t, load)
  move(t, room - step < least ? goal : from + step)
  t.from = from
  return true
}

/** A faster cadence tried, `fastest` at the most: the fastest the tail `ms` would hold, every
 *  millisecond of pixels, at the least scale, a step or the change threshold under the one in force. */
function tryFaster(w: TailWindow, t: ScaleTail, ms: number, load: number, fastest: number) {
  const { refreshMs: period } = w.dynamic,
    share = Math.min(STEP_SCALE, 1 - w.rules.dynamicResolutionChangePercentThreshold / 100)
  if (!(t.keptK > 0)) t.floor = clamp(t.s * share, w.bounds.min, t.s)
  const k = cadenceOf((ms * (t.floor / t.s) ** 2) / FITTED, fastest, t.k, period)
  if (k >= t.k) return
  tried(t, load)
  t.keptK = t.k
  t.keptS = t.s
  t.keptSince = t.since
  t.since = 0
  t.k = k
  move(t, clamp(fitTo(t, ms, k, period), t.floor, t.s))
  t.lowered = true
}

/** A load grown on the cadence in force, told by its newest times alone; else, once in `SOME`, the
 *  tail judged: the cadence and the scale it leaves, between `fastest` and `slowest` refreshes. */
function judge(w: TailWindow, t: ScaleTail, fastest: number, slowest: number) {
  const { refreshMs: period } = w.dynamic
  const few = tailOf(t, FEW, MOST)
  if (steers(t, slowest) && few > budgetOf(t.k, period)) {
    t.count = t.judged = FEW
    return pass(t, few, slowest, period)
  }
  if (t.judged < SOME) return
  t.judged = 0
  const load = tailOf(t, t.count, MOST),
    ms = tailOf(t, t.count, TAIL),
    least = t.s * Math.max(SPARE, w.rules.dynamicResolutionChangePercentThreshold / 100)
  if (steers(t, slowest) && ms > budgetOf(t.k, period)) return pass(t, ms, slowest, period)
  readLoad(t, load)
  t.lowered = false
  if (t.s >= t.keptS) t.keptK = 0
  const k = cadenceOf(t.keptK > 0 ? ms / FITTED : ms, fastest, t.k, period)
  if (k < t.k) t.since = 0
  t.k = k
  if (t.left > 0 || (t.k < slowest && rise(t, ms, load, least, period))) return
  // A scale of the setting off's fit is tried from once it stands: at its most, or two tails long.
  const stands = steers(t, slowest) || t.s >= t.top || t.moved >= 2 * FRAMES
  // Nothing is tried where the newest times hold a faster one as it is: the older ones are a load gone.
  const holds = cadenceOf(tailOf(t, SOME, TAIL), fastest, t.k, period) < t.k
  if (stands && !holds) tryFaster(w, t, ms, load, fastest)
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
  t.k = clamp(made ? slowest : t.k, fastest, slowest)
  if (t.k >= t.keptK) t.keptK = 0
  t.top = clampLowWins(scaleTop(w.rules, w.bounds), w.bounds.min, w.max)
  const steered = steers(t, slowest)
  // Compared at what the targets hold: the scale drawn, on a card that refused larger ones.
  const s = Math.min(steered ? t.s : w.s, t.top)
  if (s !== t.s) move(t, s)
  keep(t, w.dynamic, made ? FRAMES : 1)
  if (t.count >= FEW && t.judged % FEW === 0) judge(w, t, fastest, slowest)
  w.aim.tail = t.k
  return steered || steers(t, slowest)
}
