// The rise the frame pace reads of the costs its window files (`framePaceWindow.ts`), and the
// costs it carries to the frames to come (`framePace.ts` `comingOf`).
import { gpuOf, SURE, timeOf, type Reading, type Ring } from './framePaceWindow.ts'

/** The rise the costs read (`trendOf`): their GPU time's slope, ms a ms, 0 for none, and the longest
 *  time between two costs filed, ms. */
export type Trend = { slope: number; every: number }

/**
 * The rise of the ring's GPU times, into `trend`, where four costs are filed at least: their
 * least-squares slope over the times they were filed, the costliest left out (one spike reads no
 * rise), where it stands `SURE` standard errors over none, else 0 — a cost that falls, sways
 * about its mean or holds reads none —, and the longest time between two costs filed, as long as
 * the next may take to be known. Fewer costs keep `trend`: a ring a rise has just cut reads the
 * rise before.
 */
export function trendOf(costs: Ring, trend: Trend) {
  const n = costs.count
  if (n < 4) return
  // Times from the newest, GPU times from the lower of the newest two (one of them is no spike):
  // the sums keep their digits, and costs equal but the costliest, left out, sum to none — read as
  // they are, their sums would cancel to a rounding whose residual, clamped at 0, leaves a slope of
  // that rounding with no error to pass.
  const newest = timeOf(costs, n - 1),
    base = Math.min(gpuOf(costs, n - 1), gpuOf(costs, n - 2))
  let top = 0,
    every = 0,
    t = 0,
    y = 0,
    tt = 0,
    ty = 0,
    yy = 0
  for (let j = 0; j < n; j++) {
    const at = timeOf(costs, j) - newest,
      value = gpuOf(costs, j),
      gpu = value - base
    if (value > gpuOf(costs, top)) top = j
    if (j > 0) every = Math.max(every, timeOf(costs, j) - timeOf(costs, j - 1))
    t += at
    y += gpu
    tt += at * at
    ty += at * gpu
    yy += gpu * gpu
  }
  const topAt = timeOf(costs, top) - newest,
    topGpu = gpuOf(costs, top) - base,
    m = n - 1
  t -= topAt
  y -= topGpu
  tt -= topAt * topAt
  ty -= topAt * topGpu
  yy -= topGpu * topGpu
  const sxx = tt - (t * t) / m,
    sxy = ty - (t * y) / m,
    slope = sxx > 0 ? sxy / sxx : 0,
    error = Math.sqrt(Math.max(0, yy - (y * y) / m - slope * sxy) / (m - 2) / sxx)
  trend.slope = slope > SURE * error ? slope : 0
  trend.every = every
}

/**
 * `reading` carried by the rise `trend` to the last frame begun before the next cost is known —
 * the newest filed, the longest time between two and `lag` ms, from a frame's begin to its cost
 * filed —, into `out`: the GPU time's high raised by the slope from when it was filed, its mean from
 * when they were, as far as the high, the work that mean at least. The costs filed half a second
 * apart while a drift adds a millisecond in that time, the schedule kept on the reading as it is
 * would show the frames begun before the next its images late. No rise reads it as it is.
 */
export function carry(costs: Ring, reading: Reading, trend: Trend, lag: number, out: Reading) {
  const to = timeOf(costs, costs.count - 1) + trend.every + lag,
    { slope } = trend
  out.gpu = reading.gpu + slope * (to - reading.gpuHighAt)
  out.gpuMean = Math.min(reading.gpuMean + slope * (to - reading.gpuAt), out.gpu)
  out.work = Math.max(reading.work, out.gpuMean)
  out.cpuMean = reading.cpuMean
  out.cpu = reading.cpu
  out.gpuAt = reading.gpuAt
  out.gpuHighAt = reading.gpuHighAt
  return out
}
