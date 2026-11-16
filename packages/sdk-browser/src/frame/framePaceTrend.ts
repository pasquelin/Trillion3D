// The rise the frame pace reads of the costs its window files (`framePaceWindow.ts`), and the
// costs it carries to the frames to come (`framePaceJudge.ts` `comingOf`).
import {
  CAPACITY,
  errorOf,
  gpuOf,
  SURE,
  timeOf,
  type Reading,
  type Ring,
} from './framePaceWindow.ts'

/** The rise the costs read (`trendOf`): their GPU time's slope, ms a ms, 0 for none; whether they
 *  read a fall instead; and the standard error of their level about the fit the slope is read on,
 *  ms (`noiseOf`). */
export type Trend = { slope: number; falls: boolean; stepped: boolean; noise: number }

/** @internal The costs a line is read through at least, the window's or the one after a cut: a rise
 *  is read from its fourth cost on, the images begun before it shown as the costs before it read
 *  (`paceGridRule.fixture.ts` `UNREAD_RISE_IMAGES`). */
export const LINE_COSTS = 4

/** What a row of `sums` holds of the costs from one to the newest, the costliest and the cheapest
 *  left out: their count, their times and their GPU times (as `trendOf` reads them), the squares of
 *  each and their products. */
const COUNT = 0,
  T = 1,
  Y = 2,
  TT = 3,
  TY = 4,
  YY = 5,
  MOMENTS = 6
/** The rows `fill` writes, the `k`-th from the `k`-th oldest cost on, one past the newest for none:
 *  summed from the newest, the costs of a rise keep their digits, never cancelled by the sums of
 *  the costs before them. */
const sums = new Float64Array((CAPACITY + 1) * MOMENTS)
/** The least-squares line `line` fits: its slope, ms a ms, the spread of its times, and what it
 *  leaves of the GPU times' spread; filled in place. */
const fitted = { slope: 0, spread: 0, residual: 0 }

/**
 * The rise of the ring's GPU times, into `trend`, where four costs are filed at least, the
 * costliest and the cheapest left out (one spike reads no rise, nor one dip the costs that follow
 * it), read from where it began; two costs left read none. Three fits are weighed:
 * the least-squares line through them all; costs that held then rose — their mean before a cost
 * and a line from it on, the cost from the fourth oldest to the fourth newest —; and costs that
 * held then held at another level — their mean before a cost and their mean from it on, to the
 * second newest —, each split where it leaves the least residual. Where the rise leaves less than
 * both others by more than `SURE`² times its own variance, the slope of its line is read, with the
 * standard error that variance gives it: a drift that begins at its steepest after costs that held
 * reads its own slope from its fourth cost, where the line through two seconds of costs, most of
 * them before it, reads it some ten times low and under its noise; a step's first costs, their
 * newest left out, never read as a line from the cost before it, which the costs to come would
 * carry on. Else the line through them all. The slope where it stands `SURE` standard errors over
 * none, else 0 — a cost that falls, sways about its mean or holds reads none, nor one that steps up
 * (`levelDrop`), jumping to its new level and held at it (`jumps`) —; a fall where it stands as
 * far under none; a step down (`stepped`) where costs that held, then held at a lower level from
 * the step that fits them best, jumping to it there, leave less than that line by `SURE`² times
 * their variance, whether the line reads a fall or not — from the new level's first costs to the
 * last of the old leaving the window: the cost holds at its new level, no drift, but the reading
 * mixes both levels, no turn of the delay taken on it (`framePaceJudge.ts` `turned`, `upward`) —; and
 * the standard error of their level about the fit the slope is read on, its residuals over their
 * count (`noise`). Fewer costs keep `trend`: a ring a rise has just cut reads the rise before.
 */
export function trendOf(costs: Ring, trend: Trend) {
  const n = costs.count
  if (n < LINE_COSTS) return
  let top = 0,
    bottom = 0,
    high = gpuOf(costs, 0),
    low = high
  for (let j = 1; j < n; j++) {
    const gpu = gpuOf(costs, j)
    if (gpu > high) {
      top = j
      high = gpu
    }
    if (gpu < low) {
      bottom = j
      low = gpu
    }
  }
  // GPU times from the newest cost left in: costs equal but the two left out sum to none — read as
  // they are, their sums would cancel to a rounding whose residual, clamped at 0, leaves a slope of
  // that rounding with no error to pass.
  let base = n - 1
  while (base === top || base === bottom) base--
  fill(costs, top, bottom, gpuOf(costs, base))
  const m = sums[COUNT],
    { slope, spread, residual } = line(0)
  const { from, least, step, stepAt } = cutsOf(n)
  // Two costs left: no spread about their line to weigh its slope by, none read.
  let rise = slope,
    variance = m > 2 ? residual / (m - 2) : Infinity,
    error = Math.sqrt(variance / spread),
    held = false
  if (from > 0 && Math.min(residual, step) - least > SURE * SURE * (least / (m - 4))) {
    const after = line(from)
    rise = after.slope
    variance = least / (m - 4)
    error = Math.sqrt(variance / after.spread)
  } else held = residual - step > SURE * SURE * (step / (m - 3))
  // Costs that held at one level, then at another: a step, no drift — they hold at the new level,
  // the reading taken from the rise on (`framePaceWindow.ts` `sinceRise`), never carried past it. Only
  // where they jump from one to the other: a sway's halves stand apart as two levels would.
  const drop = held ? dropAt(stepAt) : 0
  const apart =
    held && jumps(costs, stepAt, top, bottom, drop) ? levelDrop(stepAt, step, m, drop) : 0
  trend.slope = rise > SURE * error && !(apart < -SURE) ? rise : 0
  trend.falls = rise < -SURE * error
  trend.stepped = apart > SURE
  trend.noise = Math.sqrt(variance / m)
}

/** Whether the costs drift: their trend reads a rise, or a fall that is no step to a level they
 *  hold at (`stepped`). */
export const drifts = (trend: Trend) => trend.slope > 0 || (trend.falls && !trend.stepped)

/** The noise of the pace's reading, ms (`framePaceJudge.ts` `repace`): the standard error of the costs'
 *  level — about the line their trend reads where they drift (`Trend.noise`), about their mean
 *  else (`errorOf`). The spread of a drift about its mean is the drift itself, which the noise
 *  would raise the reading by: 20 ms drifting ±20 % at 60 Hz read 0.38 ms about its mean, 0.02
 *  about its line; 60 ms, 3 ms about its mean, 0.14 about its line. */
export const noiseOf = (costs: Ring, trend: Trend) => (drifts(trend) ? trend.noise : errorOf(costs))

/** The best cuts of the `n` costs `sums` holds, filled in place: where costs that held, then held at
 *  another level, fit best (`stepAt`, `step` their spread about the two levels), and where costs
 *  that held, then a line, fit best (`from`, `least`). */
const cuts = { from: 0, least: Infinity, step: Infinity, stepAt: 0 }
function cutsOf(n: number) {
  cuts.from = cuts.stepAt = 0
  cuts.least = cuts.step = Infinity
  for (let k = 3; k <= n - 2; k++) {
    const before = flat(k),
      levels = before + level(k)
    // As `Math.min` takes it: a level of no cost (both left out) reads no step from then on.
    if (Number.isNaN(levels) || levels < cuts.step) {
      cuts.step = levels
      cuts.stepAt = k
    }
    const split = k <= n - LINE_COSTS ? before + line(k).residual : Infinity
    if (split < cuts.least) {
      cuts.least = split
      cuts.from = k
    }
  }
  return cuts
}

/** `sums` of the ring's costs, in one pass from the newest: their times from the newest, their GPU
 *  times from `base`, the `top`-th and the `bottom`-th left out. */
function fill(costs: Ring, top: number, bottom: number, base: number) {
  const n = costs.count,
    newest = timeOf(costs, n - 1)
  sums.fill(0, n * MOMENTS, (n + 1) * MOMENTS)
  for (let j = n - 1; j >= 0; j--) {
    const s = j * MOMENTS,
      next = s + MOMENTS
    if (j === top || j === bottom) {
      sums.copyWithin(s, next, next + MOMENTS)
      continue
    }
    const at = timeOf(costs, j) - newest,
      gpu = gpuOf(costs, j) - base
    sums[s + COUNT] = sums[next + COUNT] + 1
    sums[s + T] = sums[next + T] + at
    sums[s + Y] = sums[next + Y] + gpu
    sums[s + TT] = sums[next + TT] + at * at
    sums[s + TY] = sums[next + TY] + at * gpu
    sums[s + YY] = sums[next + YY] + gpu * gpu
  }
}

/** The least-squares line through the costs from the `k`-th oldest on (`sums`), into `fitted`: no
 *  slope where their times do not spread. */
function line(k: number) {
  const s = k * MOMENTS,
    n = sums[s + COUNT],
    t = sums[s + T],
    y = sums[s + Y],
    spread = sums[s + TT] - (t * t) / n,
    sxy = sums[s + TY] - (t * y) / n,
    slope = spread > 0 ? sxy / spread : 0
  fitted.slope = slope
  fitted.spread = spread
  fitted.residual = Math.max(0, sums[s + YY] - (y * y) / n - slope * sxy)
  return fitted
}

/** What the mean of the costs before the `k`-th oldest leaves of their GPU times' spread: the sums
 *  of them all less those from the `k`-th on. */
function flat(k: number) {
  const s = k * MOMENTS
  return about(sums[COUNT] - sums[s + COUNT], sums[Y] - sums[s + Y], sums[YY] - sums[s + YY])
}

/** What the mean of the costs from the `k`-th oldest on leaves of their GPU times' spread. */
function level(k: number) {
  const s = k * MOMENTS
  return about(sums[s + COUNT], sums[s + Y], sums[s + YY])
}

/** The drop from the mean of the costs before the `k`-th oldest to the mean of those from it on
 *  (`drop`, `dropAt`), in standard errors of it — their spread about the two levels `step` over `m`
 *  costs —: past `SURE` a step down, under `−SURE` a step up; the best of the steps a sway could be
 *  cut at reads neither. */
function levelDrop(k: number, step: number, m: number, drop: number) {
  const after = sums[k * MOMENTS + COUNT],
    before = sums[COUNT] - after
  return drop / Math.sqrt((step / (m - 2)) * (1 / before + 1 / after))
}

/** The drop from the mean of the costs before the `k`-th oldest to the mean of those from it on. */
function dropAt(k: number) {
  const s = k * MOMENTS,
    after = sums[s + COUNT]
  return (sums[Y] - sums[s + Y]) / (sums[COUNT] - after) - sums[s + Y] / after
}

/** Whether the ring's costs jump at its `k`-th oldest from the level before to the level after: the
 *  last cost before it and the first from it on — the `top`-th and the `bottom`-th left out — apart
 *  by half the `drop` between the levels at least (`dropAt`), the way it goes. A step jumps so; a
 *  sway whose halves stand apart, two levels to their means, moves a hair from cost to cost. */
function jumps(costs: Ring, k: number, top: number, bottom: number, drop: number) {
  let last = k - 1,
    next = k
  while (last === top || last === bottom) last--
  while (next === top || next === bottom) next++
  return (gpuOf(costs, last) - gpuOf(costs, next)) * drop >= (drop * drop) / 2
}

/** What the mean of `n` GPU times leaves of their spread, their sum `y` and their squares' `yy`. */
const about = (n: number, y: number, yy: number) => Math.max(0, yy - (y * y) / n)

/**
 * `reading` carried by the rise `trend` to `to` ms (`framePaceJudge.ts` `comingOf`), into `out`: the GPU
 * time's high raised by the slope from when it was filed, its mean from when they were, as far as
 * the high, the work that mean at least. A cost filed after its frame began, the schedule kept on
 * the reading as it is would show the frames begun since its images late. No rise reads it as it
 * is.
 */
export function carry(reading: Reading, trend: Trend, to: number, out: Reading) {
  const { slope } = trend
  out.gpu = reading.gpu + slope * (to - reading.gpuHighAt)
  out.gpuMean = Math.min(reading.gpuMean + slope * (to - reading.gpuAt), out.gpu)
  out.work = Math.max(reading.work, out.gpuMean)
  out.cpuMean = reading.cpuMean
  out.cpu = reading.cpu
  out.gpuAt = reading.gpuAt
  out.gpuHighAt = reading.gpuHighAt
  return out
}
