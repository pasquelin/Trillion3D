// The rise the frame pace reads of the costs its window files (`framePaceWindow.ts`), and the
// costs it carries to the frames to come (`framePace.ts` `comingOf`).
import { CAPACITY, gpuOf, SURE, timeOf, type Reading, type Ring } from './framePaceWindow.ts'

/** The rise the costs read (`trendOf`): their GPU time's slope, ms a ms, 0 for none; whether they
 *  read a fall instead; and the longest time between two costs filed, ms. */
export type Trend = { slope: number; falls: boolean; every: number }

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
 * costliest and the cheapest left out, each the oldest of equals (one spike reads no rise, nor one
 * dip the costs that follow it: 40 ms once among 43 at 60 Hz read as a line from it a rise the
 * costs to come carried past the schedule they held), read from where it began; two costs left
 * read none. Three fits are weighed: the least-squares line through them all; costs that held then
 * rose — their mean before a cost and a line from it on, the cost from the fourth oldest to the
 * fourth newest —; and costs that held then held at another level — their mean before a cost and
 * their mean from it on, to the second newest —, each split where it leaves the least residual.
 * Where the rise leaves less than both others by more than `SURE`² times its own variance, the
 * slope of its line is read, with the
 * standard error that variance gives it: a drift that begins at its steepest after costs that held
 * reads its own slope from its fourth cost, where the line through two seconds of costs, most of
 * them before it, reads it some ten times low and under its noise; a step's first costs, their
 * newest left out, never read as a line from the cost before it, which the costs to come would
 * carry on. Else the line through them all. The slope where it stands `SURE` standard errors over
 * none, else 0 — a cost that falls, sways about its mean or holds reads none —; a fall where it
 * stands as far under none, but where costs that held then held at a lower level leave less than
 * that line by `SURE`² times their variance — a cost that steps down holds at its new level, no
 * drift (`framePace.ts` `turned`) —; and the longest time between two costs filed, as long as the
 * next may take to be known. Fewer costs keep `trend`: a ring a rise has just cut reads the rise
 * before.
 */
export function trendOf(costs: Ring, trend: Trend) {
  const n = costs.count
  if (n < 4) return
  let top = 0,
    bottom = 0,
    every = 0
  for (let j = 1; j < n; j++) {
    if (gpuOf(costs, j) > gpuOf(costs, top)) top = j
    if (gpuOf(costs, j) < gpuOf(costs, bottom)) bottom = j
    every = Math.max(every, timeOf(costs, j) - timeOf(costs, j - 1))
  }
  // GPU times from the newest cost left in: costs equal but the two left out sum to none — read as
  // they are, their sums would cancel to a rounding whose residual, clamped at 0, leaves a slope of
  // that rounding with no error to pass.
  let base = n - 1
  while (base === top || base === bottom) base--
  fill(costs, top, bottom, base)
  const m = sums[COUNT],
    { slope, spread, residual } = line(0)
  let from = 0,
    least = Infinity,
    step = Infinity
  for (let k = 3; k <= n - 2; k++) {
    // What the mean of `c` GPU times leaves of their spread, `yy − y²/c` of their sum `y` and their
    // squares' `yy`: of the costs before the `k`-th oldest — the sums of them all less those from it
    // on —, and of those from it on. Worked out in place: a cost passes no number.
    const s = k * MOMENTS,
      y = sums[Y] - sums[s + Y],
      rest = sums[s + Y],
      before = Math.max(0, sums[YY] - sums[s + YY] - (y * y) / (sums[COUNT] - sums[s + COUNT]))
    step = Math.min(step, before + Math.max(0, sums[s + YY] - (rest * rest) / sums[s + COUNT]))
    const split = k <= n - 4 ? before + line(k).residual : Infinity
    if (split < least) {
      least = split
      from = k
    }
  }
  // Two costs left: no spread about their line to weigh its slope by, none read.
  let rise = slope,
    error = m > 2 ? Math.sqrt(residual / (m - 2) / spread) : Infinity,
    held = false
  if (from > 0 && Math.min(residual, step) - least > SURE * SURE * (least / (m - 4))) {
    const after = line(from)
    rise = after.slope
    error = Math.sqrt(least / (m - 4) / after.spread)
  } else held = residual - step > SURE * SURE * (step / (m - 3))
  trend.slope = rise > SURE * error ? rise : 0
  // Costs that held at one level, then at another, read no fall: they hold at the new one.
  trend.falls = rise < -SURE * error && !held
  trend.every = every
}

/** `sums` of the ring's costs, in one pass from the newest: their times from the newest, their GPU
 *  times from the `base`-th's, the `top`-th and the `bottom`-th left out. Told places, never a
 *  time: a call passes no number. */
function fill(costs: Ring, top: number, bottom: number, base: number) {
  const n = costs.count,
    newest = timeOf(costs, n - 1),
    from = gpuOf(costs, base)
  sums.fill(0, n * MOMENTS, (n + 1) * MOMENTS)
  for (let j = n - 1; j >= 0; j--) {
    const s = j * MOMENTS,
      next = s + MOMENTS
    if (j === top || j === bottom) {
      sums.copyWithin(s, next, next + MOMENTS)
      continue
    }
    const at = timeOf(costs, j) - newest,
      gpu = gpuOf(costs, j) - from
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

/**
 * `reading` carried by the rise `trend` to the last frame begun before the next cost is known —
 * the newest filed, the longest time between two and `delay` refreshes of `law.period` ms, from a
 * frame's begin to its cost filed —, into `out`: the GPU time's high raised by the slope from when
 * it was filed, its mean from when they were, as far as the high, the work that mean at least; what
 * the device runs beside the images as read (`Reading.untimed`, `Reading.between`). The costs filed
 * half a second apart while a drift adds a millisecond in that time, the schedule kept on the
 * reading as it is would show the frames begun before the next its images late. No rise reads it as
 * it is. The refresh read in place: a frame passes no fractional number.
 */
export function carry(
  costs: Ring,
  reading: Reading,
  trend: Trend,
  delay: number,
  law: { period: number },
  out: Reading,
) {
  const to = timeOf(costs, costs.count - 1) + trend.every + delay * law.period,
    { slope } = trend
  out.gpu = reading.gpu + slope * (to - reading.gpuHighAt)
  out.gpuMean = Math.min(reading.gpuMean + slope * (to - reading.gpuAt), out.gpu)
  out.work = Math.max(reading.work, out.gpuMean)
  out.cpuMean = reading.cpuMean
  out.cpu = reading.cpu
  out.gpuAt = reading.gpuAt
  out.gpuHighAt = reading.gpuHighAt
  out.untimed = reading.untimed
  out.between = reading.between
  return out
}
