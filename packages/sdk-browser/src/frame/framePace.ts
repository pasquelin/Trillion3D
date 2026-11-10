import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { PAUSE_MS } from './refreshClock.ts'

/** The span of drawn frames the pace is judged over, ms: `FRAME_DURATION_SAMPLE_SECONDS` of
 *  Swappy, the frame pacer the reference ships for its Android RHIs
 *  (`ThirdParty/GoogleGameSDK/gamesdk/games-frame-pacing/common/SwappyCommon.h`). */
const SAMPLE_MS = 2000
/** What a frame's cost is given beside its own work to be shown on time, ms (`FRAME_MARGIN`). */
const FRAME_MARGIN_MS = 1
/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The slowest interval the pace slows to on its own, ms: 20 frames a second
 *  (`mAutoSwapIntervalThreshold`); past it the frames are too slow for any pace to smooth. */
const SLOWEST_MS = 50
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
 *  time once it has lived it, as Swappy's (`FrameDurations::add`). */
function slide(ring: Ring, now: number) {
  while (ring.count >= 2 && now - ring.at[(ring.first + 1) % CAPACITY] > SAMPLE_MS) drop(ring)
}

const newest = (ring: Ring) => ring.at[(ring.first + ring.count - 1) % CAPACITY]

/**
 * THE LOOP'S AUTOMATIC FRAME PACE, Swappy's automatic swap interval
 * (`SwappyCommon::updateSwapInterval`). The reference presents on a whole number of refreshes its
 * game names (`rhi.SyncInterval`, `FPlatformRHIFramePacer::SetFramePace`) and turns Swappy's choice
 * off for it; a page names no pace beside its cap, so the engine takes Swappy's: the fewest
 * refreshes a drawn frame spans by what the frames cost, so that a scene the device cannot draw on
 * every refresh is drawn on every `interval`-th one, each image shown for the same time, rather
 * than as fast as the device takes them — two images begun a refresh apart and shown three apart,
 * the world's time stepping by one refresh and then by several: the motion jerks. One frame a pace
 * is also one frame on the device: the next is begun once the last can be shown, never queued
 * behind it.
 *
 * Over the last `SAMPLE_MS` of drawn frames: each frame's cost, the larger of its GPU time and the
 * CPU time of the engine's image — the two overlap, frame n+1 encoded while the GPU runs frame n
 * (`schedule/frameScheduler.ts`) — plus `FRAME_MARGIN_MS`; and each frame begun later than the
 * interval in force by half a refresh or more, a late frame. Once the window spans the sample time:
 * more than `LATE_SHARE` of its frames late, the pace slows to the interval the mean cost fits, one
 * refresh slower at least, while the interval is not past `SLOWEST_MS`; none late and the mean cost
 * within one refresh less, `FRAME_MARGIN_MS` spare, it goes back to the interval the cost fits.
 * Each change starts the window again.
 *
 * Without a GPU time there is no cost to judge: the pace stays at every refresh (`resetPace`).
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
 *  timer gone silent. */
export function resetPace(p: FramePace) {
  p.interval = 1
  clearWindow(p)
}

const clearRing = (ring: Ring) => void (ring.first = ring.count = ring.sum = 0)

function clearWindow(p: FramePace) {
  clearRing(p.frames)
  clearRing(p.costs)
}

/** The fewest refreshes of `period` ms a frame of `ms` fits in, one at least
 *  (`calculateSwapInterval`): a frame `ROUNDING_MS` past a whole number of them fits it. */
const refreshesFor = (ms: number, period: number) => Math.max(1, ceilDiv(ms - ROUNDING_MS, period))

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

/** The pace judged on a window that spans the sample time and holds a cost. */
function repace(p: FramePace, period: number) {
  const { frames, costs } = p
  if (!costs.count || newest(frames) - frames.at[frames.first] < SAMPLE_MS) return
  const cost = costs.sum / costs.count,
    fits = refreshesFor(cost, period),
    late = frames.sum
  let next = p.interval
  if (late > LATE_SHARE * frames.count) {
    if (period * p.interval <= SLOWEST_MS + FRAME_MARGIN_MS) next = Math.max(fits, p.interval + 1)
  } else if (late === 0 && cost < period * (p.interval - 1) - FRAME_MARGIN_MS) next = fits
  if (next === p.interval) return
  p.interval = next
  clearWindow(p)
}
