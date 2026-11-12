// The frame pace's window (`framePace.ts`): the drawn frames and their costs of the last two
// seconds, in typed arrays, and what the pace reads of them.

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of the
 *  frame pacer the reference ships for its mobile RHIs. */
const SAMPLE_MS = 2000
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
const CAPACITY = 1024
/** What each entry of a ring holds: a frame's work — the larger of its GPU and CPU times, or a
 *  frame's lateness, 1 or 0 —, its GPU time and its CPU time, ms. */
export const WORK = 0
const GPU = 1,
  CPU = 2,
  COLUMNS = 3

/** A ring of timed entries, the oldest first: `at` when each was taken, ms, `values` its numbers
 *  (`COLUMNS` an entry), `sums` theirs over the ring. */
export const createRing = () => ({
  at: new Float64Array(CAPACITY),
  values: new Float64Array(CAPACITY * COLUMNS),
  sums: new Float64Array(COLUMNS),
  first: 0,
  count: 0,
})
type Ring = ReturnType<typeof createRing>

/** An entry taken at `at`: a frame's `work` (or its lateness), its `gpu` and `cpu` times. */
export function push(ring: Ring, at: number, work: number, gpu = 0, cpu = 0) {
  if (ring.count === CAPACITY) drop(ring)
  const i = slot(ring, ring.count++)
  ring.at[i] = at
  ring.values[i * COLUMNS + WORK] = work
  ring.values[i * COLUMNS + GPU] = gpu
  ring.values[i * COLUMNS + CPU] = cpu
  add(ring, i, 1)
}

function drop(ring: Ring) {
  add(ring, ring.first, -1)
  ring.first = (ring.first + 1) % CAPACITY
  ring.count--
}

/** The numbers of entry `i` added to the ring's sums (`sign` 1) or taken from them (-1). */
function add(ring: Ring, i: number, sign: number) {
  for (let c = 0; c < COLUMNS; c++) ring.sums[c] += sign * ring.values[i * COLUMNS + c]
}

/** The entries before `now − SAMPLE_MS` go, but the newest of them: the window spans the sample
 *  time once it has lived it, as the reference's pacer's (`FrameDurations::add`). */
export function slide(ring: Ring, now: number) {
  while (ring.count >= 2 && now - ring.at[slot(ring, 1)] > SAMPLE_MS) drop(ring)
}

/** The ring's `k`-th entry from its oldest. */
const slot = (ring: Ring, k: number) => (ring.first + k) % CAPACITY

/** Whether the ring's entries span the sample time. */
export const spansSample = (ring: Ring) =>
  ring.at[slot(ring, ring.count - 1)] - ring.at[ring.first] >= SAMPLE_MS

export function clearRing(ring: Ring) {
  ring.first = ring.count = 0
  ring.sums.fill(0)
}

/** When the first late frame of `frames` was drawn, ms: read where one is. */
export function firstLate(frames: Ring) {
  let k = 0
  while (!frames.values[slot(frames, k) * COLUMNS + WORK]) k++
  return frames.at[slot(frames, k)]
}

/** The costs filed before the oldest whose GPU time is `high` or more left out, two kept at least:
 *  where the cost rose, those before the rise would read it low. Whether any went. */
export function sinceRise(costs: Ring, high: number) {
  let k = 0
  while (k < costs.count - 2 && costs.values[slot(costs, k) * COLUMNS + GPU] < high) k++
  for (let j = 0; j < k; j++) drop(costs)
  return k > 0
}

/** The first of the costs filed from `from` ms on, the newest at least. */
export function firstSince(costs: Ring, from: number) {
  let k = costs.count - 1
  while (k > 0 && costs.at[slot(costs, k - 1)] >= from) k--
  return k
}

/** What the pace reads of its costs (`measure`), ms: the mean work, the GPU and CPU times' means,
 *  and both read high; when the GPU times of the mean and of the high were filed. */
export type Reading = {
  work: number
  gpuMean: number
  gpu: number
  cpuMean: number
  cpu: number
  gpuAt: number
  gpuHighAt: number
}

/** What `robust` reads of a column: its mean and its high, and when they were filed. */
type Robust = { mean: number; high: number; at: number; highAt: number }

/** `column` of the costs from the `k`-th oldest on, as one cost cannot move it: its mean and its
 *  highest but one, the costliest left out where three or more are read — a spike, a page landing,
 *  a collection pause moves no schedule; a cost two frames show does —, and when they were filed,
 *  the mean's on average. Written into `read`. */
function robust(costs: Ring, k: number, column: number, read: Robust) {
  let sum = 0,
    at = 0,
    first = -Infinity,
    second = -Infinity,
    firstAt = 0,
    secondAt = 0
  for (let j = k; j < costs.count; j++) {
    const i = slot(costs, j),
      value = costs.values[i * COLUMNS + column]
    sum += value
    at += costs.at[i]
    if (value > first) {
      second = first
      secondAt = firstAt
      first = value
      firstAt = costs.at[i]
    } else if (value > second) {
      second = value
      secondAt = costs.at[i]
    }
  }
  const n = costs.count - k,
    trim = n >= 3
  read.mean = trim ? (sum - first) / (n - 1) : sum / n
  read.high = trim ? second : first
  read.at = trim ? (at - firstAt) / (n - 1) : at / n
  read.highAt = trim ? secondAt : firstAt
}

/** What `robust` read last, filled in place. */
const robustRead: Robust = { mean: 0, high: 0, at: 0, highAt: 0 }

/** The costs from the `k`-th oldest on, read into `reading`: the mean of their work — the rate the
 *  device and the main thread hold —, the GPU time's mean, and the GPU and CPU times read high,
 *  where a frame's work overruns its slot (`robust`). */
export function measure(costs: Ring, k: number, reading: Reading) {
  robust(costs, k, WORK, robustRead)
  reading.work = robustRead.mean
  robust(costs, k, GPU, robustRead)
  reading.gpuMean = robustRead.mean
  reading.gpu = robustRead.high
  reading.gpuAt = robustRead.at
  reading.gpuHighAt = robustRead.highAt
  robust(costs, k, CPU, robustRead)
  reading.cpuMean = robustRead.mean
  reading.cpu = robustRead.high
}

/** How sure a rise must be to be read: its slope this many standard errors over none; and how far
 *  the costs' reading must pass a delay's bound to turn it (`errorOf`). */
export const SURE = 3

/** The standard error of the GPU times' mean the pace reads (`measure`), ms: their spread over the
 *  root of their count, the costliest left out as `robust` leaves it; 0 under four costs. The noise
 *  of the reading: two readings this far apart may be the same cost. */
export function errorOf(costs: Ring) {
  const n = costs.count
  if (n < 4) return 0
  let sum = 0,
    squares = 0,
    top = 0
  for (let j = 0; j < n; j++) {
    const gpu = costs.values[slot(costs, j) * COLUMNS + GPU]
    sum += gpu
    squares += gpu * gpu
    top = Math.max(top, gpu)
  }
  const m = n - 1
  sum -= top
  squares -= top * top
  return Math.sqrt(Math.max(0, squares - (sum * sum) / m) / (m - 1) / m)
}

/** `reading` with its GPU time and its work moved `by` ms, into `out`: the same costs read `by`
 *  costlier, or cheaper where `by` is negative, none under 0. */
export function shift(reading: Reading, by: number, out: Reading) {
  out.gpuMean = Math.max(0, reading.gpuMean + by)
  out.gpu = Math.max(out.gpuMean, reading.gpu + by)
  out.work = Math.max(0, reading.work + by)
  out.cpuMean = reading.cpuMean
  out.cpu = reading.cpu
  out.gpuAt = reading.gpuAt
  out.gpuHighAt = reading.gpuHighAt
  return out
}

/** The costs to come, `reading` raised by its noise, `by` ms, into `out` (`shift`): the mean and the
 *  work a run of frames sums, always; the high a single frame reaches, only where the costs rise
 *  (`rises`), carried by a slope known to that noise. Read with no rise, the high is the spread of
 *  the costs as filed, which bounds the next of them: the noise of their mean — that spread over the
 *  root of their count — would count it twice, a cost swaying from frame to frame spaced past its
 *  spread. */
export function raise(reading: Reading, by: number, rises: boolean, out: Reading) {
  const high = reading.gpu
  shift(reading, by, out)
  if (!rises) out.gpu = Math.max(out.gpuMean, high)
  return out
}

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
  const last = slot(costs, n - 1),
    newest = costs.at[last],
    base = Math.min(
      costs.values[last * COLUMNS + GPU],
      costs.values[slot(costs, n - 2) * COLUMNS + GPU],
    )
  let top = 0,
    every = 0,
    t = 0,
    y = 0,
    tt = 0,
    ty = 0,
    yy = 0
  for (let j = 0; j < n; j++) {
    const i = slot(costs, j),
      at = costs.at[i] - newest,
      value = costs.values[i * COLUMNS + GPU],
      gpu = value - base
    if (value > costs.values[slot(costs, top) * COLUMNS + GPU]) top = j
    if (j > 0) every = Math.max(every, costs.at[i] - costs.at[slot(costs, j - 1)])
    t += at
    y += gpu
    tt += at * at
    ty += at * gpu
    yy += gpu * gpu
  }
  const costliest = slot(costs, top),
    topAt = costs.at[costliest] - newest,
    topGpu = costs.values[costliest * COLUMNS + GPU] - base,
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
  const to = costs.at[slot(costs, costs.count - 1)] + trend.every + lag,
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
