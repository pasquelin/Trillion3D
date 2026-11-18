// The frame pace's window (`framePace.ts`): the drawn frames and their costs of the last two
// seconds, in typed arrays, and what the pace reads of them.

/** The span of drawn frames the pace is judged over, ms. */
export const SAMPLE_MS = 2000
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
export const CAPACITY = 1024
/** What each entry of a ring holds: a cost's work — the larger of its GPU and CPU times —, its GPU
 *  time and its CPU time, ms; or a frame's lateness, 1 or 0, and the refreshes it began after the
 *  frame before it (`GAP`). */
export const WORK = 0
const GPU = 1,
  CPU = 2,
  COLUMNS = 3,
  GAP = GPU

/** A ring of timed entries, the oldest first: `at` when each was taken, ms, `values` its numbers
 *  (`COLUMNS` an entry), `sums` theirs over the ring. */
export const createRing = () => ({
  at: new Float64Array(CAPACITY),
  values: new Float64Array(CAPACITY * COLUMNS),
  sums: new Float64Array(COLUMNS),
  first: 0,
  count: 0,
})
export type Ring = ReturnType<typeof createRing>

/** An entry taken at `at`: a cost's `work`, `gpu` and `cpu` times, or a frame's lateness and the
 *  refreshes it began after the last (`GAP`). One taken
 *  the sample time or more after the newest starts the window again: the entries before, older than
 *  any it spans, would judge the first ones back alone — a hidden page's last frame before it, its
 *  pace slowed at its return and turned back once its window filled; the costs of an opening read
 *  with the first of a pace begun seconds on. */
export function push(ring: Ring, at: number, work: number, gpu = 0, cpu = 0) {
  if (ring.count && at - ring.at[slot(ring, ring.count - 1)] >= SAMPLE_MS) clearRing(ring)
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
 *  time once it has lived it. */
export function slide(ring: Ring, now: number) {
  while (ring.count >= 2 && now - ring.at[slot(ring, 1)] > SAMPLE_MS) drop(ring)
}

/** The ring's `k`-th entry from its oldest. */
const slot = (ring: Ring, k: number) => (ring.first + k) % CAPACITY

/** When the ring's `k`-th entry from its oldest was taken, ms, and its GPU time. */
export const timeOf = (ring: Ring, k: number) => ring.at[slot(ring, k)]
export const gpuOf = (ring: Ring, k: number) => ring.values[slot(ring, k) * COLUMNS + GPU]

/** Whether the ring's entries span the sample time. */
export const spansSample = (ring: Ring) =>
  ring.at[slot(ring, ring.count - 1)] - ring.at[ring.first] >= SAMPLE_MS

export function clearRing(ring: Ring) {
  ring.first = ring.count = 0
  ring.sums.fill(0)
}

/** The late frames of `frames` drawn after `since` ms: the window's sum where it holds none
 *  older. */
export function lateSince(frames: Ring, since: number) {
  if (!frames.count || since < frames.at[frames.first]) return frames.sums[WORK]
  let late = 0
  for (let k = frames.count - 1; k >= 0 && frames.at[slot(frames, k)] > since; k--)
    late += frames.values[slot(frames, k) * COLUMNS + WORK]
  return late
}

/** When the first late frame of `frames` drawn after `since` ms was drawn, ms: read where one is
 *  (`lateSince`). */
export function firstLate(frames: Ring, since: number) {
  let k = 0
  while (frames.at[slot(frames, k)] <= since || !frames.values[slot(frames, k) * COLUMNS + WORK])
    k++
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

/** How many frames in a row, up to the newest, came late: a run of them is a level the schedule no
 *  longer holds, each frame's work ended past its refresh; a late frame now and then is one
 *  costlier image, which shows what that image took, not what each does. */
export function lateRun(frames: Ring) {
  let n = 0
  while (n < frames.count && frames.values[slot(frames, frames.count - 1 - n) * COLUMNS + WORK]) n++
  return n
}

const gaps = new Float64Array(CAPACITY)
/** The refreshes the last `n` frames each began after the frame before it (`GAP`): the middle one,
 *  the lower of two — what half of them reached at least, where a cost swaying about a refresh
 *  begins some a refresh sooner. */
export function middleGap(frames: Ring, n: number) {
  for (let j = 0; j < n; j++)
    gaps[j] = frames.values[slot(frames, frames.count - 1 - j) * COLUMNS + GAP]
  return gaps.subarray(0, n).sort()[(n - 1) >> 1]
}

/** How many of the costs were filed from `from` ms on. */
export function filedFrom(costs: Ring, from: number) {
  let n = 0
  while (n < costs.count && costs.at[slot(costs, costs.count - 1 - n)] >= from) n++
  return n
}

/** The least GPU time of the `n` costs filed last, ms. */
export function leastGpu(costs: Ring, n: number) {
  let least = Infinity
  for (let k = Math.max(0, costs.count - n); k < costs.count; k++)
    least = Math.min(least, gpuOf(costs, k))
  return least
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

/** How sure a rise must be to be read (`framePaceTrend.ts`): its slope this many standard errors
 *  over none; and how far the costs' reading must pass a delay's bound to turn it (`errorOf`). */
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

/** `reading` with its GPU time `gpu` ms at least — its mean, its high and its work —, into `out`. */
export function atLeast(reading: Reading, gpu: number, out: Reading) {
  shift(reading, 0, out)
  out.gpuMean = Math.max(out.gpuMean, gpu)
  out.gpu = Math.max(out.gpu, gpu)
  out.work = Math.max(out.work, gpu)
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
