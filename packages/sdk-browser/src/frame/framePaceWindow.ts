// The frame pace's window (`framePace.ts`): the drawn frames and their costs of the last two
// seconds, in typed arrays, and what the pace reads of them.

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of the
 *  frame pacer the reference ships for its mobile RHIs. */
export const SAMPLE_MS = 2000
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
export const CAPACITY = 1024
/** What each entry of a ring holds: a frame's work — the larger of its GPU and CPU times, or a
 *  frame's lateness, 1 or 0 —, its GPU time and its CPU time, ms. */
export const WORK = 0
const GPU = 1,
  CPU = 2,
  COLUMNS = 3
/** The drawn frames' second column (`GPU` of a cost): 1 where the image of a loop at every refresh
 *  went on the display a refresh later or sooner than the one before (`framePace.ts` `paceFrame`). */
export const SLIP = GPU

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

/** An entry a ring takes (`push`), filled in place by its filer: when it was taken, ms, a frame's
 *  work (or its lateness), its GPU and CPU times — fields, read by the ring where they lie: a frame
 *  passes no number, which a call it is not inlined into boxes. */
type Entry = { at: number; work: number; gpu: number; cpu: number }
export const createEntry = (): Entry => ({
  at: Number.NaN,
  work: Number.NaN,
  gpu: Number.NaN,
  cpu: Number.NaN,
})

/** The entry `e`, taken at `e.at`: a frame's work (or its lateness), its GPU and CPU times. */
export function push(ring: Ring, e: Entry) {
  if (ring.count === CAPACITY) drop(ring)
  const i = slot(ring, ring.count++)
  ring.at[i] = e.at
  ring.values[i * COLUMNS + WORK] = e.work
  ring.values[i * COLUMNS + GPU] = e.gpu
  ring.values[i * COLUMNS + CPU] = e.cpu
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

/** The entries taken more than `SAMPLE_MS` before the newest go, but the newest of them: the
 *  window spans the sample time once it has lived it, as the reference's pacer's
 *  (`FrameDurations::add`). */
export function slide(ring: Ring) {
  const now = ring.at[slot(ring, ring.count - 1)]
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

/** The costs filed before the oldest whose GPU time is the `reading`'s high or more left out, two
 *  kept at least: where the cost rose, those before the rise would read it low. Whether any went. */
export function sinceRise(costs: Ring, reading: Reading) {
  const high = reading.gpu
  let k = 0
  while (k < costs.count - 2 && costs.values[slot(costs, k) * COLUMNS + GPU] < high) k++
  for (let j = 0; j < k; j++) drop(costs)
  return k > 0
}

/** The first of the costs filed from the first late frame of `frames` on — read where one is —, the
 *  newest at least. Its time read in place: a frame passes no number. */
export function firstSinceLate(costs: Ring, frames: Ring) {
  let late = 0
  while (!frames.values[slot(frames, late) * COLUMNS + WORK]) late++
  const from = frames.at[slot(frames, late)]
  let k = costs.count - 1
  while (k > 0 && costs.at[slot(costs, k - 1)] >= from) k--
  return k
}

/** What the pace reads of its costs (`measure`), ms: the mean work, the GPU and CPU times' means,
 *  and both read high; when the GPU times of the mean and of the high were filed; the device's own
 *  time an image takes beyond its timed work, as the gaps between chained images read it
 *  (`keepUntimed`); and the work the session submits outside its images each frame, as its timer
 *  reads it at every frame the engine times (`between`, `framePace.ts` `paceBetween`), NaN unread. */
export type Reading = {
  work: number
  gpuMean: number
  gpu: number
  cpuMean: number
  cpu: number
  gpuAt: number
  gpuHighAt: number
  untimed: number
  /** The pace's own reading always holds it; a reading made beside the pace may say none. */
  between?: number
}

/** What `robust` reads of a column: its mean and its high, and when they were filed. */
type Robust = { mean: number; high: number; at: number; highAt: number }

/** The costs read from which the cheapest is left out too, the costliest with it (`robust`,
 *  `errorOf`, `framePaceTrend.ts` `trendOf`): three kept between them at the least. Of equal
 *  cheapest, the oldest: the newest of 43-ms costs just before a step to 55.9, left out, freed the
 *  line through the window to read the step as a rise, the costs to come carried past every
 *  schedule (60 Hz 43 ms lead 6 step: whole 5 for two seconds, then 3.41). */
export const LOW_TRIM = 5

/** `column` of the costs from the `k`-th oldest on, as one cost cannot move it either way: its mean
 *  and its highest but one, the costliest left out where three or more are read and the cheapest
 *  too where `LOW_TRIM` are — a spike, a page landing, a collection pause, a frame that drew less
 *  moves no schedule; a cost two frames show does —, and when they were filed, the mean's on
 *  average. The cheapest and the costliest are each the oldest of equals (`cheapestOf`), the
 *  newest where all are equal: never the same cost. Written into `read`. */
function robust(costs: Ring, k: number, column: number, read: Robust) {
  let sum = 0,
    at = 0,
    first = -Infinity,
    second = -Infinity,
    firstAt = 0,
    secondAt = 0,
    low = Infinity,
    lowAt = 0,
    lastAt = 0
  for (let j = k; j < costs.count; j++) {
    const i = slot(costs, j),
      value = costs.values[i * COLUMNS + column]
    sum += value
    at += costs.at[i]
    lastAt = costs.at[i]
    if (value < low) {
      low = value
      lowAt = costs.at[i]
    }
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
    trim = n >= 3 ? 1 : 0,
    floor = n >= LOW_TRIM ? 1 : 0,
    kept = n - trim - floor
  // All equal: the costliest is the oldest, the cheapest the newest.
  if (low === first) lowAt = lastAt
  read.mean = (sum - trim * first - floor * low) / kept
  read.high = trim ? second : first
  read.at = (at - trim * firstAt - floor * lowAt) / kept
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

/** The standard error of the GPU times' mean the pace reads (`measure`), ms, into `into.error`:
 *  their spread over the root of their count, the costliest and the cheapest left out as `robust`
 *  leaves them; 0 under four costs. The noise of the reading: two readings this far apart may be the
 *  same cost. One cheaper frame among costs that hold adds none: 40 ms once among 43 at 60 Hz read
 *  0.2 ms, which raised the costs to come past the held schedule they held. Written in a field: a
 *  frame returns no number. */
export function errorOf(costs: Ring, into: { error: number }) {
  const n = costs.count
  into.error = 0
  if (n < 4) return
  let sum = 0,
    squares = 0,
    top = 0,
    low = Infinity
  for (let j = 0; j < n; j++) {
    const gpu = costs.values[slot(costs, j) * COLUMNS + GPU]
    sum += gpu
    squares += gpu * gpu
    top = Math.max(top, gpu)
    low = Math.min(low, gpu)
  }
  let m = n - 1
  sum -= top
  squares -= top * top
  if (n >= LOW_TRIM) {
    m--
    sum -= low
    squares -= low * low
  }
  into.error = Math.sqrt(Math.max(0, squares - (sum * sum) / m) / (m - 1) / m)
}

/** `reading` with its GPU time and its work moved `move.by` ms, into `out`: the same costs read that
 *  much costlier, or cheaper where it is negative, none under 0. The move read in place: a frame
 *  passes no number. */
export function shift(reading: Reading, move: { by: number }, out: Reading) {
  const { by } = move
  out.gpuMean = Math.max(0, reading.gpuMean + by)
  out.gpu = Math.max(out.gpuMean, reading.gpu + by)
  out.work = Math.max(0, reading.work + by)
  out.cpuMean = reading.cpuMean
  out.cpu = reading.cpu
  out.gpuAt = reading.gpuAt
  out.gpuHighAt = reading.gpuHighAt
  out.untimed = reading.untimed
  out.between = reading.between
  return out
}

/** The gaps the pace keeps (`keepUntimed`): the last read, the median of the last `UNTIMED_KEPT`
 *  once `UNTIMED_LEAST` are — a typical image's, which a gap misread moves not (a submit slower to
 *  reach the device than the one before, a frame begun on a device idle a moment, a burst of
 *  uploads): the give a whole spacing is weighed on is a frame's on average, its spread the room's
 *  (`framePaceLaw.ts` `wholeHolds`); and kept whatever their age while the work they were read
 *  beside stands (`framePace.ts` `renewUntimed`), never gone because the schedule they refused
 *  chains no image any more. */
const UNTIMED_KEPT = 31,
  UNTIMED_LEAST = 5

/** The device's own time between two chained images, ms, the last `UNTIMED_KEPT` in turn, where
 *  their median is read, and that median (`keepUntimed`): typed arrays and fields, nothing made a
 *  gap; and the work the last was read beside, its GPU mean and spread (its high less its mean), ms
 *  (`framePace.ts` `renewUntimed`). */
export const createUntimed = () => ({
  values: new Float64Array(UNTIMED_KEPT),
  sorted: new Float64Array(UNTIMED_KEPT),
  count: 0,
  next: 0,
  median: Number.NaN,
  gpuMean: Number.NaN,
  spread: 0,
})
export type Untimed = ReturnType<typeof createUntimed>

/** Gap `ms` kept (`Untimed`), read beside the work `beside` reads: the median of those kept into
 *  `kept.median`, NaN under `UNTIMED_LEAST` — a field: a gap returns no number. */
export function keepUntimed(kept: Untimed, ms: number, beside: Reading) {
  kept.gpuMean = beside.gpuMean
  kept.spread = beside.gpu - beside.gpuMean
  kept.values[kept.next] = ms
  kept.next = (kept.next + 1) % UNTIMED_KEPT
  kept.count = Math.min(kept.count + 1, UNTIMED_KEPT)
  const n = kept.count,
    { values, sorted } = kept
  kept.median = Number.NaN
  if (n < UNTIMED_LEAST) return
  for (let i = 0; i < n; i++) {
    let j = i
    for (; j > 0 && sorted[j - 1] > values[i]; j--) sorted[j] = sorted[j - 1]
    sorted[j] = values[i]
  }
  kept.median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
}

/** No gap kept. */
export const clearUntimed = (kept: Untimed) => void (kept.count = kept.next = 0)

/** The costs to come, `reading` raised by its noise, `move.by` ms, into `out` (`shift`): the mean and
 *  the work a run of frames sums, always; the high a single frame reaches, only where the costs rise
 *  (`rises`), carried by a slope known to that noise. Read with no rise, the high is the spread of
 *  the costs as filed, which bounds the next of them: the noise of their mean — that spread over the
 *  root of their count — would count it twice, a cost swaying from frame to frame spaced past its
 *  spread. */
export function raise(reading: Reading, move: { by: number }, rises: boolean, out: Reading) {
  const high = reading.gpu
  shift(reading, move, out)
  if (!rises) out.gpu = Math.max(out.gpuMean, high)
  return out
}
