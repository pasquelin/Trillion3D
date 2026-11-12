import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { PAUSE_MS } from './refreshClock.ts'

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of the
 *  frame pacer the reference ships for its mobile RHIs. */
const SAMPLE_MS = 2000
/** What a frame's cost is given beside its own work to be shown on time, ms (`FRAME_MARGIN`). */
const FRAME_MARGIN_MS = 1
/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The slowest spacing the pace slows to on its own, ms: 20 frames a second
 *  (`mAutoSwapIntervalThreshold`); past it the frames are too slow for any pace to smooth. */
const SLOWEST_MS = 50
/** The longest spacing the pace takes, refreshes of `period` ms: `SLOWEST_MS` and the margin, so
 *  that every frame it spaces — `ceil` of it refreshes apart at most — is judged, none a pause
 *  (`PAUSE_MS`). */
const slowest = (period: number) => Math.max(1, (SLOWEST_MS + FRAME_MARGIN_MS) / period)
/** A cost this far past a whole number of refreshes still fits it, ms (`REFRESH_RATE_MARGIN`). */
const ROUNDING_MS = 0.0005
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
const CAPACITY = 1024
/** The standard deviations past its mean a frame's GPU or CPU time is read at where whether the
 *  frame is shown on time is at stake (`spacingFor`): its spread, not its mean, overruns a slot. */
const SPREAD = 2
/** What each entry of a ring holds: a frame's work — the larger of its GPU and CPU times, or a
 *  frame's lateness, 1 or 0 —, its GPU time and its CPU time, ms. */
const WORK = 0,
  GPU = 1,
  CPU = 2,
  COLUMNS = 3

/** A ring of timed entries, the oldest first: `at` when each was taken, ms, `values` its numbers
 *  (`COLUMNS` an entry), `sums` and `squares` theirs and their squares' over the ring. */
const createRing = () => ({
  at: new Float64Array(CAPACITY),
  values: new Float64Array(CAPACITY * COLUMNS),
  sums: new Float64Array(COLUMNS),
  squares: new Float64Array(COLUMNS),
  first: 0,
  count: 0,
})
type Ring = ReturnType<typeof createRing>

function push(ring: Ring, at: number, work: number, gpu = 0, cpu = 0) {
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
function slide(ring: Ring, now: number) {
  while (ring.count >= 2 && now - ring.at[slot(ring, 1)] > SAMPLE_MS) drop(ring)
}

/** The ring's `k`-th entry from its oldest. */
const slot = (ring: Ring, k: number) => (ring.first + k) % CAPACITY
const newest = (ring: Ring) => ring.at[slot(ring, ring.count - 1)]

const clearRing = (ring: Ring) => {
  ring.first = ring.count = 0
  ring.sums.fill(0)
  ring.squares.fill(0)
}

/**
 * THE LOOP'S AUTOMATIC FRAME PACE: frames begun `spacing` refreshes apart, any real number from 1 —
 * the frames' cost and a margin over the refresh —, on the whole refreshes the display's ticks
 * fall on, spread as evenly as they allow: `floor` and `ceil` of the spacing in the evenest order
 * (each frame carries what its whole interval left of the spacing to the next, `ahead`; 2.25 is
 * 2, 2, 2, 3 in turn), as many images a second as the cost allows where a whole number of
 * refreshes past it showed fewer (a cost of 17.5 ms at 60 Hz: 54 a second, not 30). Each image
 * is put on the canvas `ceil(spacing) − 1` refreshes after its frame began (`presentsAfter`,
 * `loop/hold.ts` `presentAtSlot`) and shown at the next, so it is shown after the one before by
 * the very refreshes its frame began after the one before — the time the world stepped
 * (`frameGrid.ts`): every image shows the world at the time it is displayed.
 *
 * WebGPU runs a device's work in the order it is submitted: an image put on the canvas after the
 * next frame's work is shown once that work ends. So an image goes on the canvas no later than
 * the next frame begins, `floor(spacing)` refreshes on, and a spacing that is not whole is one
 * only where every image's work ends within the `ceil(spacing)` refreshes, its margin kept
 * (`spacingFor`): the next frame begins while the last still runs — two frames on the device,
 * never three —, and after a short interval its work waits for the last's; a cost in the upper
 * part of its refresh interval cannot be spaced so (one of 14 ms at 120 Hz: the frame begun a
 * refresh after another would end 2.35 refreshes on), and is spaced by the whole refreshes it
 * fits, as before. Each pattern is a whole spacing's at worst: never fewer images.
 *
 * Over the last `SAMPLE_MS` of drawn frames: each frame's GPU time and the CPU time of the
 * engine's image — the two overlap, frame n+1 encoded while the GPU runs frame n
 * (`schedule/frameScheduler.ts`) — and each frame begun half a refresh or more past the interval
 * in force, a late frame. Once the window spans the sample time, at spacing `s`:
 *
 * - slower: more than `LATE_SHARE` of its frames late, to the spacing the frames since the first
 *   late one fit (`spacingFor`), the next whole number of refreshes at least — the frames are
 *   judged anew;
 * - slower: the cost, its margin spent, past what `s` holds (`spacingFor` with no margin), to the
 *   spacing the window fits;
 * - never past `SLOWEST_MS` (`slowest`): a few heavy images may ask any spacing, and frames drawn a
 *   pause apart (`PAUSE_MS`) would never be judged again, the pace never coming back;
 * - faster: no frame late and the window fitting a shorter spacing, to it — judged again at each
 *   frame, so a cost that falls is followed as its mean falls, never past it.
 *
 * The hysteresis is the margin and the lateness: a cost that sways less than the margin moves
 * nothing once followed down. An image the page does not see — withheld while the view loads
 * (`../loop/firstImage.ts`) — paces nothing: the window starts again at the first shown
 * (`resetPace`). Without a GPU time there is no cost to judge: the pace stays at every refresh.
 * State in fields and typed arrays: a frame makes no object.
 */
export function createFramePace() {
  return {
    /** The refreshes between two frames' begins on average, by the frames' cost: 1 until they ask
     *  more. */
    spacing: 1,
    /** What the frames begun so far left of their spacing, refreshes, in [−½, ½): the next frame
     *  is begun the whole refreshes nearest the spacing and it after the last. */
    ahead: 0,
    /** Whether the loop's images go on the canvas at their slot (`presentsAfter`): no view is
     *  placed over the main canvas. Else each is shown as its work ends, and only a whole spacing
     *  shows them evenly. */
    slotted: true,
    /** The refreshes the next frame begins after the last: the spacing's whole numbers in turn. */
    interval: 1,
    /** The window's drawn frames, 1 a late one; the window's frame costs. */
    frames: createRing(),
    costs: createRing(),
    /** The costs as `measure` last read them, ms: the mean work, GPU and CPU times read high. */
    reading: { work: 0, gpu: 0, cpu: 0 },
  }
}

export type FramePace = ReturnType<typeof createFramePace>

/** Whether the pace wants its frames' cost: it paces, or a frame of its window came late. A loop
 *  on time at every refresh needs none, and the GPU times no image for it. */
export const wantsCosts = (p: FramePace) => p.spacing > 1 || p.frames.sums[WORK] > 0

/** The refreshes after its start the loop's image waits to be put on the canvas, 0 for with its own
 *  submit: `ceil(spacing) − 1`, the last refresh before the next frame can begin, so that each
 *  image is shown `ceil(spacing)` refreshes after its frame began whether its work ends a refresh
 *  before or within that refresh — the reference's pacer presents at the frame's start and its
 *  interval (`mPresentationTime`). The page's cap alone holds no image back. */
export const presentsAfter = (p: FramePace) => Math.ceil(p.spacing) - 1

/** The refreshes the next frame is begun after the last (`interval`). */
const nextInterval = (p: FramePace) =>
  p.slotted ? Math.max(1, Math.floor(p.ahead + p.spacing + 0.5)) : Math.ceil(p.spacing)

/** The pace back at every refresh, nothing measured: another display, another frame cap, a GPU
 *  timer gone silent, an image withheld from the page. */
export function resetPace(p: FramePace) {
  p.spacing = p.interval = 1
  p.ahead = 0
  clearRing(p.frames)
  clearRing(p.costs)
}

/** Whether the loop's images go on the canvas at their slot, read at each tick (`slotted`). */
export function slotPace(p: FramePace, slotted: boolean) {
  if (p.slotted === slotted) return
  p.slotted = slotted
  p.ahead = 0
  p.interval = nextInterval(p)
}

/** The cost of a frame read at `now`, ms: its GPU busy time and the CPU time of the engine's image. */
export function paceCost(p: FramePace, now: number, gpuMs: number, cpuMs: number) {
  // Before the first frame drawn there is no time to file it at.
  if (!Number.isFinite(now)) return
  push(p.costs, now, Math.max(gpuMs, cpuMs), gpuMs, cpuMs)
  slide(p.costs, now)
}

/** A frame drawn at `now`, `gap` ms after the last on a display refreshing every `period` ms, the
 *  loop drawing on every `spans`-th refresh at most (the pace's interval, or the page's frame cap):
 *  late when it began half a refresh or more past them. Begun at the pace's own interval, it
 *  carries what that left of the spacing to the next; else (late, capped) the spread starts again.
 *  A gap of a pause (`PAUSE_MS`) is no frame. Then the pace is judged again. */
export function paceFrame(p: FramePace, now: number, gap: number, period: number, spans: number) {
  if (!(gap > 0 && gap < PAUSE_MS)) return
  push(p.frames, now, gap >= (spans + 0.5) * period ? 1 : 0)
  slide(p.frames, now)
  const own = p.slotted && Math.abs(gap - p.interval * period) < 0.5 * period
  p.ahead = own ? p.ahead + p.spacing - p.interval : 0
  repace(p, period)
  p.interval = nextInterval(p)
}

/** When the first late frame of `frames` was drawn, ms: read where one is. */
function firstLate(frames: Ring) {
  let k = 0
  while (!frames.values[slot(frames, k) * COLUMNS + WORK]) k++
  return frames.at[slot(frames, k)]
}

/** The first of the costs filed from `from` ms on, the newest at least. */
function firstSince(costs: Ring, from: number) {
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

/** The costs from the `k`-th oldest on, read into the pace's `reading`: the mean of their work —
 *  the rate the device and the main thread hold —, their GPU and CPU times read high. */
function measure({ costs, reading }: FramePace, k: number) {
  const n = costs.count - k
  reading.work = tail(costs, k, WORK, false) / n
  reading.gpu = high(tail(costs, k, GPU, false), tail(costs, k, GPU, true), n)
  reading.cpu = high(tail(costs, k, CPU, false), tail(costs, k, CPU, true), n)
}

/**
 * The least spacing, refreshes of `period` ms, a frame of the pace's `reading` is shown on time at
 * with `margin` ms to spare: its work and margin, 1 at least, where every image then ends within
 * `n + 1 = ceil(spacing)` refreshes of its frame's start; else the whole `n + 1`. An image begun on
 * an idle device ends its CPU time and its GPU time on, which leaves `slack` of them; after `j`
 * intervals, the shortest of which span `floor(j·spacing)` refreshes in the evenest order, its
 * work waits for `j·gpu − floor(j·spacing)·period` more at most. So the spacing holds where the
 * slack is not negative, a short interval holds the CPU time, and `floor(j·spacing) ≥ (j·gpu −
 * slack) / period` for every `j` — past `period / FRAME_MARGIN_MS` intervals the margin each gives
 * back has paid any wait. Within `(n, n + 1)` a longer spacing waits less: the least is a bound.
 */
function spacingFor({ reading }: FramePace, period: number, margin: number) {
  const { work, gpu, cpu } = reading,
    least = (work + margin - ROUNDING_MS) / period
  if (least <= 1) return 1
  const n = Math.floor(least)
  if (least === n) return n
  const slack = (n + 1) * period - cpu - gpu - margin
  if (slack < 0 || cpu + margin > n * period) return n + 1
  let spacing = least
  for (let j = 1; j <= ceilDiv(period, FRAME_MARGIN_MS); j++)
    spacing = Math.max(spacing, ceilDiv(j * gpu - slack - ROUNDING_MS, period) / j)
  return spacing < n + 1 ? spacing : n + 1
}

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`). */
function repace(p: FramePace, period: number) {
  const { frames, costs } = p
  if (!costs.count || newest(frames) - frames.at[frames.first] < SAMPLE_MS) return
  const late = frames.sums[WORK],
    most = Math.max(p.spacing, slowest(period))
  if (late > LATE_SHARE * frames.count) {
    if (most === p.spacing) return
    measure(p, firstSince(costs, firstLate(frames)))
    // Slower, the frames are judged anew: those late at the faster pace would slow it again.
    clearRing(frames)
    const asked = spacingFor(p, period, FRAME_MARGIN_MS)
    p.spacing = Math.min(Math.max(asked, Math.floor(p.spacing) + 1), most)
    return
  }
  measure(p, 0)
  const next = Math.min(spacingFor(p, period, FRAME_MARGIN_MS), most),
    faster = next < p.spacing && late === 0,
    slower = next > p.spacing && spacingFor(p, period, 0) > p.spacing
  if (faster || slower) p.spacing = next
}
