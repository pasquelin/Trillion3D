import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { PAUSE_MS } from './refreshClock.ts'

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of the
 *  frame pacer the reference ships for its mobile RHIs. */
const SAMPLE_MS = 2000
/** What a frame's cost is given beside its own work to be shown on time, ms (`FRAME_MARGIN`):
 *  counted once, in the cost (`paceCost`), never again in a threshold. */
const FRAME_MARGIN_MS = 1
/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The slowest interval the pace slows to on its own, ms: 20 frames a second
 *  (`mAutoSwapIntervalThreshold`); past it the frames are too slow for any pace to smooth. */
const SLOWEST_MS = 50
/** The most refreshes of `period` ms the pace spaces the frames by: `SLOWEST_MS` and the margin, so
 *  that every frame it spaces is judged, none a pause (`PAUSE_MS`). */
const slowest = (period: number) => Math.max(1, Math.floor((SLOWEST_MS + FRAME_MARGIN_MS) / period))
/** A cost this far past a whole number of refreshes still fits it, ms (`REFRESH_RATE_MARGIN`). */
const ROUNDING_MS = 0.0005
/** The entries a window holds: two seconds of frames up to 500 Hz, the fastest display sought
 *  (`refreshClock.ts`); past it the oldest go first. */
const CAPACITY = 1024

/** A ring of timed entries, the oldest first: `at` when each was taken, ms, `value` its number. */
const createRing = () => ({
  at: new Float64Array(CAPACITY),
  value: new Float64Array(CAPACITY),
  first: 0,
  count: 0,
  sum: 0,
})
type Ring = ReturnType<typeof createRing>

function push(ring: Ring, at: number, value: number) {
  if (ring.count === CAPACITY) drop(ring)
  const i = (ring.first + ring.count++) % CAPACITY
  ring.at[i] = at
  ring.value[i] = value
  ring.sum += value
}

function drop(ring: Ring) {
  ring.sum -= ring.value[ring.first]
  ring.first = (ring.first + 1) % CAPACITY
  ring.count--
}

/** The entries before `now − SAMPLE_MS` go, but the newest of them: the window spans the sample
 *  time once it has lived it, as the reference's pacer's (`FrameDurations::add`). */
function slide(ring: Ring, now: number) {
  while (ring.count >= 2 && now - ring.at[(ring.first + 1) % CAPACITY] > SAMPLE_MS) drop(ring)
}

/** The ring's `k`-th entry from its oldest. */
const slot = (ring: Ring, k: number) => (ring.first + k) % CAPACITY
const newest = (ring: Ring) => ring.at[slot(ring, ring.count - 1)]

/**
 * THE LOOP'S AUTOMATIC FRAME PACE, the automatic swap interval of the frame pacer the reference
 * ships for its mobile RHIs (`updateSwapInterval`). The reference presents on a whole number of
 * refreshes its game names (`rhi.SyncInterval`, `FPlatformRHIFramePacer::SetFramePace`) and turns
 * that pacer's own choice off for it; a page names no pace beside its cap, so the engine takes the
 * pacer's: the fewest refreshes a drawn frame spans by what the frames cost, so that a scene the
 * device cannot draw on every refresh is drawn on every `interval`-th one, each image shown for the
 * same time (`presentsAfter`), rather than as fast as the device takes them — two images begun a
 * refresh apart and shown three apart, the world's time stepping by one refresh and then by
 * several: the motion jerks. One frame a pace is also one frame on the device: the next is begun
 * once the last can be shown, never queued behind it.
 *
 * Over the last `SAMPLE_MS` of drawn frames: each frame's cost, the larger of its GPU time and the
 * CPU time of the engine's image — the two overlap, frame n+1 encoded while the GPU runs frame n
 * (`schedule/frameScheduler.ts`) —, plus `FRAME_MARGIN_MS`; and each frame begun later than the
 * interval in force by half a refresh or more, a late frame. A cost fits `n` refreshes of `p` ms
 * where it is at most `n·p` (`refreshesFor`), the margin in it. Once the window spans the sample
 * time, at interval `n`:
 *
 * - slower: more than `LATE_SHARE` of its frames late, to the interval the cost of the frames since
 *   the first late one fits (`costSince`), `n + 1` at least, never past `SLOWEST_MS` (`slowest`):
 *   a few heavy images may ask any interval, and frames drawn a pause apart (`PAUSE_MS`) would no
 *   longer be judged, the pace never coming back;
 * - faster: no frame late and the window's mean cost fitting fewer refreshes, to those — judged
 *   again at each frame, so a cost that falls is followed as the mean falls, never past it.
 *
 * The hysteresis is the margin and the lateness: at `n`, a mean cost over `(n − 1)·p − margin` holds
 * `n`, and a frame comes late only once the device still runs the image before the last at a slot.
 * No cost is held above what it fits: a cost that fits `m < n` with the margin ends every frame a
 * refresh and the margin before its slot at `n`, so none is late, and its mean fits `m` — one
 * window after it settled the pace is at `m`. A cost a tenth of a refresh past `n` refreshes makes
 * more than `LATE_SHARE` of the frames late (each late one gives the device a refresh back) and is
 * followed in one step, to the interval the costs since the lateness fit.
 *
 * A slowing starts the frames again (lateness is judged against the interval in force); the costs,
 * the frames' own whatever the interval, stay. An image the page does not see — withheld while the
 * view loads (`../loop/firstImage.ts`) — paces nothing: the window starts again at the first shown
 * (`resetPace`). Without a GPU time there is no cost to judge: the pace stays at every refresh.
 * State in fields and typed arrays: a frame makes no object.
 */
export function createFramePace() {
  return {
    /** The refreshes a drawn frame spans at least, by the frames' cost: 1 until they ask more. */
    interval: 1,
    /** The window's drawn frames, 1 a late one; the window's frame costs, ms. */
    frames: createRing(),
    costs: createRing(),
  }
}

export type FramePace = ReturnType<typeof createFramePace>

/** Whether the pace wants its frames' cost: it paces, or a frame of its window came late. A loop
 *  on time at every refresh needs none, and the GPU times no image for it. */
export const wantsCosts = (p: FramePace) => p.interval > 1 || p.frames.sum > 0

/** The pace back at every refresh, nothing measured: another display, another frame cap, a GPU
 *  timer gone silent, an image withheld from the page. */
export function resetPace(p: FramePace) {
  p.interval = 1
  clearRing(p.frames)
  clearRing(p.costs)
}

const clearRing = (ring: Ring) => void (ring.first = ring.count = ring.sum = 0)

/** The fewest refreshes of `period` ms a frame of `ms` fits in, one at least
 *  (`calculateSwapInterval`): a frame `ROUNDING_MS` past a whole number of them fits it. */
const refreshesFor = (ms: number, period: number) => Math.max(1, ceilDiv(ms - ROUNDING_MS, period))

/** The refreshes after its start the loop's image waits to be put on the canvas, 0 for with its own
 *  submit: the last refresh of its slot where the pace spaces the frames, so that each image is
 *  shown as its slot ends whether its work ends a refresh before it or within it — the reference's
 *  pacer presents at the frame's start and its interval (`mPresentationTime`). The page's cap alone
 *  holds no image back: its frames are shown as their work ends. */
export const presentsAfter = (p: FramePace) => p.interval - 1

/** The cost of a frame read at `now`, ms: its GPU busy time and the CPU time of the engine's image. */
export function paceCost(p: FramePace, now: number, gpuMs: number, cpuMs: number) {
  // Before the first frame drawn there is no time to file it at.
  if (!Number.isFinite(now)) return
  push(p.costs, now, Math.max(gpuMs, cpuMs) + FRAME_MARGIN_MS)
  slide(p.costs, now)
}

/** A frame drawn at `now`, `gap` ms after the last on a display refreshing every `period` ms, the
 *  loop drawing on every `spans`-th refresh at most (the pace, or the page's frame cap): late when
 *  it began half a refresh or more past them. A gap of a pause (`PAUSE_MS`) is no frame. Then the
 *  pace is judged again. */
export function paceFrame(p: FramePace, now: number, gap: number, period: number, spans: number) {
  if (!(gap > 0 && gap < PAUSE_MS)) return
  push(p.frames, now, gap >= (spans + 0.5) * period ? 1 : 0)
  slide(p.frames, now)
  repace(p, period)
}

/** When the first late frame of `frames` was drawn, ms: read where one is. */
function firstLate(frames: Ring) {
  let k = 0
  while (!frames.value[slot(frames, k)]) k++
  return frames.at[slot(frames, k)]
}

/** The mean of the costs filed from `from` ms on, the newest at least: what the frames cost since
 *  the first late one, the cost the lateness shows. Read at a slowing alone. */
function costSince(costs: Ring, from: number) {
  let k = costs.count - 1,
    sum = costs.value[slot(costs, k)]
  while (k > 0 && costs.at[slot(costs, k - 1)] >= from) sum += costs.value[slot(costs, --k)]
  return sum / (costs.count - k)
}

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`). */
function repace(p: FramePace, period: number) {
  const { frames, costs } = p
  if (!costs.count || newest(frames) - frames.at[frames.first] < SAMPLE_MS) return
  const late = frames.sum
  let next = p.interval
  if (late > LATE_SHARE * frames.count) {
    const asked = refreshesFor(costSince(costs, firstLate(frames)), period)
    next = Math.min(Math.max(asked, p.interval + 1), Math.max(p.interval, slowest(period)))
  } else if (late === 0) next = Math.min(p.interval, refreshesFor(costs.sum / costs.count, period))
  if (next === p.interval) return
  // Slower, the frames are judged anew: those late at the faster pace would slow it again.
  if (next > p.interval) clearRing(frames)
  p.interval = next
}
