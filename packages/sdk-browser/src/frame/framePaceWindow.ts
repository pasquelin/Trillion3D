// The frame pace's window (`framePace.ts`): the drawn frames and their costs of the last two
// seconds, in typed arrays, and what the pace reads of them.

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of the
 *  frame pacer the reference ships for its mobile RHIs. */
export const SAMPLE_MS = 2000
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
const CAPACITY = 1024
/** The standard deviations past its mean a frame's GPU or CPU time is read at where whether the
 *  frame is shown on time is at stake (`spacingFor`): its spread, not its mean, overruns a slot. */
const SPREAD = 2
/** What each entry of a ring holds: a frame's work — the larger of its GPU and CPU times, or a
 *  frame's lateness, 1 or 0 —, its GPU time and its CPU time, ms. */
export const WORK = 0
const GPU = 1,
  CPU = 2,
  COLUMNS = 3

/** A ring of timed entries, the oldest first: `at` when each was taken, ms, `values` its numbers
 *  (`COLUMNS` an entry), `sums` and `squares` theirs and their squares' over the ring. */
export const createRing = () => ({
  at: new Float64Array(CAPACITY),
  values: new Float64Array(CAPACITY * COLUMNS),
  sums: new Float64Array(COLUMNS),
  squares: new Float64Array(COLUMNS),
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
  for (let c = 0; c < COLUMNS; c++) {
    const value = ring.values[i * COLUMNS + c]
    ring.sums[c] += sign * value
    ring.squares[c] += sign * value * value
  }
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
  ring.squares.fill(0)
}

/** When the first late frame of `frames` was drawn, ms: read where one is. */
export function firstLate(frames: Ring) {
  let k = 0
  while (!frames.values[slot(frames, k) * COLUMNS + WORK]) k++
  return frames.at[slot(frames, k)]
}

/** The first of the costs filed from `from` ms on, the newest at least. */
export function firstSince(costs: Ring, from: number) {
  let k = costs.count - 1
  while (k > 0 && costs.at[slot(costs, k - 1)] >= from) k--
  return k
}

/** The sum of `column` over the costs from the `k`-th oldest on, or of its squares. */
function tail(costs: Ring, k: number, column: number, squared: boolean) {
  if (k === 0) return (squared ? costs.squares : costs.sums)[column]
  let sum = 0
  for (let j = k; j < costs.count; j++) {
    const value = costs.values[slot(costs, j) * COLUMNS + column]
    sum += squared ? value * value : value
  }
  return sum
}

/** The mean of `n` numbers and `SPREAD` deviations: their sum `sum`, their squares' `squares`. */
function high(sum: number, squares: number, n: number) {
  const mean = sum / n
  return mean + SPREAD * Math.sqrt(Math.max(0, squares / n - mean * mean))
}

/** What the pace reads of its costs (`measure`), ms. */
export type Reading = { work: number; gpu: number; cpu: number }

/** The costs from the `k`-th oldest on, read into `reading`: the mean of their work — the rate the
 *  device and the main thread hold —, their GPU and CPU times read high. */
export function measure(costs: Ring, k: number, reading: Reading) {
  const n = costs.count - k
  reading.work = tail(costs, k, WORK, false) / n
  reading.gpu = high(tail(costs, k, GPU, false), tail(costs, k, GPU, true), n)
  reading.cpu = high(tail(costs, k, CPU, false), tail(costs, k, CPU, true), n)
}
