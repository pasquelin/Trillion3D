import { nanosecondsToMs } from './types.ts'
import { coveredMs } from './spans.ts'
import { PAUSE_MS } from '../../../frame/refreshClock.ts'

/**
 * The device's idle between two consecutive images.
 *
 * `hostGapMs` is the host time INSIDE one image, between two of its own submissions; an image that
 * submits once therefore always reports zero there. What the loop costs is the device's idle
 * BETWEEN two images, and neither end of that gap is a query of its own: they are the previous
 * image's last timestamp and this image's first, both already resolved with the image's passes.
 *
 * Only an image's immediate predecessor is an end to measure from: between two sampled images
 * farther apart, the images in between ran on the device untimed, and the gap would count their
 * work as idle. An image that did not resolve whole — a pair it could not read —
 * leaves no end, and the next image then publishes no idle rather than one measured against an
 * end that is not the image's last.
 *
 * Every timer of a session shares its one timeline: the work between the main images — the work
 * outside the images (`./outside.ts`) and the views drawn beside the main one — tells its spans
 * here (`between`) while it is timed, and the idle leaves out what of them falls in the gap. A
 * span that lands after the image whose gap it ran in corrects the last gap read (`onIdle`). The
 * idle is an upper bound of the device's: work nobody timed may have run in the gap — another
 * session on the device, the queue's writes and copies, a view or a round not sampled, spans past
 * `BUSY` —, and is counted in it. Closed, nothing is told and the idle is the gap, that work in it.
 */

/** An image's first and last timestamps on the device timeline, ns. */
export type ImageSpan = { beginNs: bigint; endNs: bigint }

/**
 * The idle from `previous`'s last timestamp to `span`'s first, ms, or `null` when the two are not
 * comparable: no predecessor, an image with no whole span, a timeline that went backwards, or a gap
 * past the refresh clock's pause (`PAUSE_MS`): the loop sleeps on a still scene and wakes seconds
 * later, and a device clock can stop (a frozen tab, a device loss), so such a gap is withheld,
 * never published as an idle the frame period cannot hold. Zero is a measurement: the image began the nanosecond the last ended.
 */
function idleBetweenMs(span: ImageSpan | null, previous: ImageSpan | null): number | null {
  if (!span || !previous || span.beginNs < previous.endNs) return null
  const idle = nanosecondsToMs(Number(span.beginNs - previous.endNs))
  return idle > PAUSE_MS ? null : idle
}

/** The spans of the work between the images a timeline keeps, the latest: more than a gap holds. */
const BUSY = 64

/** The spans of `busy` within `[beginNs, endNs]`, clipped to it. */
function busyWithin(busy: readonly ImageSpan[], beginNs: bigint, endNs: bigint) {
  const within: ImageSpan[] = []
  for (const span of busy)
    if (span.endNs > beginNs && span.beginNs < endNs)
      within.push({
        beginNs: span.beginNs > beginNs ? span.beginNs : beginNs,
        endNs: span.endNs < endNs ? span.endNs : endNs,
      })
  return within
}

/** What hears a gap's idle corrected (`createTimeline`): the image after it, its round, the idle
 *  and the spans taken off it. */
type IdleHeard = (frame: number, round: number, idleMs: number, spans: number) => void

/** What a timeline keeps (`createTimeline`): the last image read, its round, its span and when the
 *  queue took it (`submittedAt`); the last gap read and its idle before the work between the images
 *  was taken off (`raw`, NaN for none) and after (`idle`), the spans it took off, and whether its
 *  image was queued behind the one before (`chained`); the spans of that work told, and of them
 *  those of the views drawn beside the main images (`views`). */
type TimelineState = {
  frame: number
  round: number
  previous: ImageSpan | null
  submittedAt: number
  chained: boolean
  gapBegin: bigint
  gapEnd: bigint
  raw: number
  idle: number
  taken: number
  busy: ImageSpan[]
  views: ImageSpan[]
  onIdle?: IdleHeard
}

/** The last gap's idle, the work between the images that fell in it left out. */
function corrected(state: TimelineState) {
  const within = state.busy.length ? busyWithin(state.busy, state.gapBegin, state.gapEnd) : []
  state.taken = within.length
  return Math.max(0, state.raw - coveredMs(within))
}

/** The last gap, ms, the views drawn beside the main images within it left out — each the image of
 *  a view, whose time a frame's cost counts with the main one's (`besideMs`,
 *  `frame/prepare/timing.ts`) —, every other work kept: the presents, the queue's writes and
 *  copies, the work outside the images, timed or not. NaN for no gap read. */
function ownOf(state: TimelineState) {
  if (Number.isNaN(state.raw)) return Number.NaN
  const within = state.views.length ? busyWithin(state.views, state.gapBegin, state.gapEnd) : []
  return Math.max(0, state.raw - coveredMs(within))
}

/** `spans` kept at the end of `list`, the oldest let go past `BUSY`. */
function keep(list: ImageSpan[], spans: readonly ImageSpan[]) {
  for (const span of spans) {
    if (list.length === BUSY) list.shift()
    list.push(span)
  }
}

/**
 * Whether an image the queue took at `submittedAt` (CPU clock, ms) was queued behind `previous`,
 * taken at `before`: taken sooner after it than `previous` ran. Whatever the submit's way to the
 * device, the same for both, `previous` began no sooner than it arrived, so this image arrived
 * before `previous` ended: its first timestamp waited for the device, never for the CPU, and the
 * gap before it is the device's own — what it ran there beyond the timed spans, its presents, the
 * queue's writes and copies, the work between images —, no idle. One queued behind an image that
 * itself began late is not seen as such: a gap is read only where it is sure.
 */
function queuedBehind(previous: ImageSpan, before: number, submittedAt: number) {
  const ran = nanosecondsToMs(Number(previous.endNs - previous.beginNs))
  return submittedAt - before < ran
}

/** Image `at` of round `round` resolved `span`, the queue having taken it at `submittedAt`
 *  (`Timeline.read`). */
function readIdle(
  state: TimelineState,
  at: number,
  span: ImageSpan | null,
  round: number,
  submittedAt: number,
) {
  if (at <= state.frame) return null
  state.raw =
    at === state.frame + 1 ? (idleBetweenMs(span, state.previous) ?? Number.NaN) : Number.NaN
  state.taken = 0
  state.chained = false
  if (!Number.isNaN(state.raw)) {
    state.gapBegin = state.previous!.endNs
    state.gapEnd = span!.beginNs
    state.idle = state.busy.length ? corrected(state) : state.raw
    state.chained = queuedBehind(state.previous!, state.submittedAt, submittedAt)
  }
  state.frame = at
  state.round = round
  state.previous = span
  state.submittedAt = submittedAt
  return Number.isNaN(state.raw) ? null : state.idle
}

/** The work between the images ran over `spans`, the work outside the images or a view's image
 *  (`Timeline.between`). */
function tellBetween(state: TimelineState, spans: readonly ImageSpan[], outside: boolean) {
  keep(state.busy, spans)
  if (!outside) keep(state.views, spans)
  if (Number.isNaN(state.raw)) return
  const idle = corrected(state)
  if (idle === state.idle) return
  state.idle = idle
  state.onIdle?.(state.frame, state.round, idle, state.taken)
}

/** A session's timeline (`createTimeline`). */
export type Timeline = ReturnType<typeof createTimeline>

/** The last image's span, kept by the timer that runs the images, and the idle read against it;
 *  `onIdle` hears a gap's idle corrected by work between the images told after it was read, and
 *  the spans of that work it took off (`spans`). */
export function createTimeline(onIdle?: IdleHeard) {
  const state: TimelineState = {
    frame: Number.NaN,
    round: Number.NaN,
    previous: null,
    submittedAt: Number.NaN,
    chained: false,
    gapBegin: 0n,
    gapEnd: 0n,
    raw: Number.NaN,
    idle: Number.NaN,
    taken: 0,
    busy: [],
    views: [],
    onIdle,
  }
  return {
    /** The spans of the work between the images the last gap's idle had taken off: each a
     *  difference of two timestamps, one quantum of error. */
    get spans() {
      return state.taken
    },
    /** Whether the last gap read was before an image queued behind the one before it
     *  (`queuedBehind`): its gap is then the device's own work beyond the timed spans (`own`). */
    get chained() {
      return state.chained
    },
    /** The last gap read, the views drawn beside the main images left out of it (`ownOf`): before
     *  a chained image, the device's own time beside the main image, whether a reader times the
     *  work outside the images or not. NaN for no gap read. */
    get own() {
      return ownOf(state)
    },
    /**
     * Image `at`, opened in round `round` (`at` by default), resolved `span` (`null` when not
     * whole), the queue having taken it at `submittedAt` (CPU clock, ms; NaN not known): returns
     * its idle since image `at − 1` at most, the work between the images timed in the gap left out,
     * and keeps its span for image `at + 1`. A readback that lands after a later image's leaves
     * nothing, so the end kept is always the latest image's.
     */
    read: (at: number, span: ImageSpan | null, round = at, submittedAt = Number.NaN) =>
      readIdle(state, at, span, round, submittedAt),
    /** The work between the images ran over `spans` — the work outside the images (`outside`), else
     *  a view's image —: kept for the gaps still to read, and taken off the last gap read, whose
     *  image hears its idle corrected when it falls in it. */
    between: (spans: readonly ImageSpan[], outside = false) => tellBetween(state, spans, outside),
  }
}
