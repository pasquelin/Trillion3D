// The frame pace's law (`framePace.ts`): the schedules a reading of the frames' costs is shown on
// time at — frames begun a spacing apart, each image shown a fixed number of refreshes after its
// frame began, its delay — and the one the pace takes.
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import type { Reading } from './framePaceWindow.ts'

/** What a frame's cost is given beside its own work to be shown on time, ms (`FRAME_MARGIN`): its
 *  image's present among it. */
export const FRAME_MARGIN_MS = 1
/** What an image's present takes the device, ms: the display colour copied onto the canvas, one
 *  full-screen pass. The margin holds the presents of four images queued on one another. */
const PRESENT_MS = 0.25
/** A cost this far past a whole number of refreshes still fits it, ms (`REFRESH_RATE_MARGIN`). */
const ROUNDING_MS = 0.0005
/** Whether `room` ms falls short of `need` by more than `ROUNDING_MS`: a refresh measured a last
 *  bit under its true length never takes a schedule that holds to the bit for one that does not. */
const lacks = (room: number, need: number) => room + ROUNDING_MS < need
/** The images a second a later delay must show over an earlier one, both holding, to be taken: a
 *  refresh of latency for 3 % more, whatever the display's rate. */
const LATER_GAIN = 1.03
/** The images a second an earlier delay must show over the schedule in force to be taken while the
 *  costs move (`better`): 1 % more, as two schedules at one delay are told apart; under it, a refresh
 *  of latency its only gain, the pace waits for costs that hold (`framePace.ts` `turned`). */
const EARLIER_GAIN = 1.01

/** Frames begun `spacing` refreshes apart on average, each image shown `ceil(spacing)` refreshes
 *  after its frame began, or a refresh later (`late`). */
export type Schedule = { spacing: number; late: boolean }

/** The refreshes each image of `schedule` is shown after its frame began. */
export const delayOf = ({ spacing, late }: Schedule) => Math.ceil(spacing) + (late ? 1 : 0)

/** The GPU time the `j` frames in a row before one add to it read high: the run's `j + 1` means
 *  and the spread of one grown as `√(j + 1)`, as the spread of a sum is — not each frame at its
 *  high —, less that one's own high, which its room holds. */
const chained = ({ gpu, gpuMean }: Reading, j: number) =>
  j * gpuMean + (Math.sqrt(j + 1) - 1) * (gpu - gpuMean)

/** What the image of a frame `j` intervals into a run queued on one another is given beyond the
 *  run's work and its own: `margin`, or the run's `j + 1` presents where they pass it — the queue
 *  runs every image's present before the next frame's work, so a run of short intervals owes them
 *  all, which the run's last image pays (seven of one refresh at 120 Hz: 2 ms). */
const spareOf = (j: number, margin: number) => Math.max(margin, (j + 1) * PRESENT_MS)

/** The windows of intervals bounded: past `period / (FRAME_MARGIN_MS − PRESENT_MS)` of them the
 *  margin each gives back beyond its present has paid what the spread asks. */
const windows = (period: number) => ceilDiv(period, FRAME_MARGIN_MS - PRESENT_MS)

/** The least spacing from `spacing` at which no frame whose work, begun on an idle device, ends
 *  `room` ms before its image's slot is held past it by the frames before it, `margin` to spare
 *  (`spareOf`): after `j` intervals, the shortest of which span `floor(j·s)` refreshes in the
 *  evenest order, its work waits for `chained(j) − floor(j·s)·period` at most. None where the
 *  frame alone does not fit. */
function windowsFrom(spacing: number, r: Reading, room: number, period: number, margin: number) {
  if (lacks(room, spareOf(0, margin))) return Infinity
  for (let j = 1; j <= windows(period); j++) {
    const k = ceilDiv(chained(r, j) + spareOf(j, margin) - room - ROUNDING_MS, period)
    spacing = Math.max(spacing, k / j)
  }
  return spacing
}

/** `windowsFrom` for a frame begun after a long interval of `n + 1` refreshes, in a held band
 *  (`heldIn`): its own the last, the `j` intervals before it span `n + 1 + floor((j − 1)·s)`
 *  refreshes at least — never the shortest `j` of the band, which end in a short interval, its frame
 *  held (`heldFrom`). None where its own interval alone is too short. */
function longFrom(
  spacing: number,
  r: Reading,
  room: number,
  n: number,
  period: number,
  margin: number,
) {
  if (lacks(room, spareOf(0, margin))) return Infinity
  for (let j = 1; j <= windows(period); j++) {
    const k = ceilDiv(chained(r, j) + spareOf(j, margin) - room - ROUNDING_MS, period) - (n + 1)
    if (k <= 0) continue
    if (j === 1) return Infinity
    spacing = Math.max(spacing, k / (j - 1))
  }
  return spacing
}

/** `windowsFrom` for a frame begun after a short interval of `n` refreshes: the `j` intervals after
 *  one span `j·n + floor((j + 1)·f)` refreshes at least, `f` the spacing's fraction. */
function heldFrom(
  spacing: number,
  r: Reading,
  room: number,
  n: number,
  period: number,
  margin: number,
) {
  if (lacks(room, spareOf(0, margin))) return Infinity
  for (let j = 1; j <= windows(period); j++) {
    const k = ceilDiv(
      chained(r, j) + spareOf(j, margin) - room - ROUNDING_MS - j * n * period,
      period,
    )
    if (k > 0) spacing = Math.max(spacing, n + k / (j + 1))
  }
  return spacing
}

/**
 * The least spacing whose images are each shown `delay` refreshes after their frame began, with
 * `margin` ms to spare or the presents of a longer run (`spareOf`); Infinity where none. Its least
 * is its work and its spare — the margin, or its image's present with none —, 1 at least.
 *
 * - From `delay − 1` — a whole spacing, each image put on the canvas at the next frame's tick, before
 *   its work — to `delay`, each image put on the canvas the tick before the next frame can begin,
 *   none past it: every frame's work starts as its script ends, `cpu` after its begin, and a short
 *   interval holds the script. A loop whose images go with their frames (`slotted` false) has only
 *   `delay` itself.
 * - `held`: in `(delay − 2, delay − 1)`, a frame begun before the last image went on the canvas
 *   holding its submit till that present, the next tick (`loop/slot.ts`): its work and that
 *   present go at that tick or as its script ends, the later, within two refreshes. Its least may
 *   be the band's floor, `delay − 2` (`heldIn`).
 *
 * THE SCRIPT'S BOUND: its mean within the interval (`fits`) — past it the main thread falls behind
 * for good. Its spread is a late start: a frame after an interval its script read high passes
 * begins that much late (`lateBy`), counted in its room at the delay judged.
 */
function leastIn(
  delay: number,
  held: boolean,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  vsync: number,
) {
  // Each frame's work and its spare at least, the image's present among it with no margin: a
  // spacing under them leaves the device more than it can run, the queue growing image by image.
  const least = Math.max(1, (r.work + spareOf(0, margin) - ROUNDING_MS) / period)
  if (held) return heldIn(delay, least, r, period, margin, slotted, vsync)
  const n = delay - 1,
    by = slotted ? shownBy(delay, period, vsync) : delay * period
  if (slotted && fits(r, n, period)) {
    const room = by - lateBy(r, n, period) - r.cpu - r.gpu,
      s = windowsFrom(Math.max(least, n), r, room, period, margin)
    if (s < delay) return s
  }
  // The whole spacing `delay`, every interval its length.
  if (!fits(r, delay, period)) return Infinity
  const room = by - lateBy(r, delay, period) - r.cpu - r.gpu
  return windowsFrom(Math.max(least, delay), r, room, period, margin) <= delay ? delay : Infinity
}

/** When an image put on the canvas at its slot, `delay − 1` ticks of `period` after its frame
 *  began, is shown, ms after that begin: at the display's first refresh after it, `vsync` on — the
 *  tick's own where the display refreshes at the ticks, sooner where the browser gives the page
 *  fewer (`refreshClock.ts` `vsync`). An image whose work ends after that refresh is shown at a
 *  later one of the display's: one delay only for images done by it. */
const shownBy = (delay: number, period: number, vsync: number) => (delay - 1) * period + vsync

/** Whether the script's mean holds an interval of `k` refreshes. */
const fits = (r: Reading, k: number, period: number) =>
  k >= 1 && r.cpuMean - ROUNDING_MS <= k * period

/** How late a frame begins after an interval of `k` refreshes its script read high passes. */
const lateBy = (r: Reading, k: number, period: number) => Math.max(0, r.cpu - k * period)

/** `leastIn`'s held fraction under `delay − 1`: none where its least reaches it. A least of
 *  `delay − 2` is no held schedule (`leastAt`), but every fraction above it holds (`holds`). */
function heldIn(
  delay: number,
  least: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  vsync: number,
) {
  const n = delay - 2
  if (!slotted || !fits(r, n, period)) return Infinity
  const start = Math.max(period, lateBy(r, n, period) + r.cpu)
  if (lacks(2 * period - start, margin)) return Infinity
  const by = shownBy(delay, period, vsync),
    long = by - lateBy(r, n + 1, period) - r.cpu - r.gpu,
    short = by - start - r.gpu,
    after = longFrom(Math.max(least, n), r, long, n, period, margin),
    s = heldFrom(after, r, short, n, period, margin)
  return s < n + 1 ? s : Infinity
}

/** The least spacing whose images are each shown `delay` refreshes after their frame began, a frame
 *  holding its submit or none (`leastIn`; `held`: one may); Infinity where none. */
function leastAt(
  delay: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  held: boolean,
  vsync: number,
) {
  const whole = leastIn(delay, false, r, period, margin, slotted, vsync),
    s = held ? leastIn(delay, true, r, period, margin, slotted, vsync) : Infinity
  return s > delay - 2 ? Math.min(whole, s) : whole
}

/**
 * The schedule the pace's `reading` is shown on time at with `margin` to spare, into `out`: the
 * least spacing, a later delay taken only where it shows `LATER_GAIN` more images, as `better`
 * judges a change; none (Infinity) within `most`. `held`: a frame may hold its submit. `vsync`:
 * the display's own refresh, an image put on the canvas at a tick shown a refresh of it on
 * (`shownBy`): the tick's by default.
 */
export function choose(
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  held: boolean,
  most: number,
  out: Schedule,
  vsync = period,
) {
  out.spacing = Infinity
  out.late = false
  let chosen = 0
  for (let delay = 1; delay <= Math.ceil(most) + 1; delay++) {
    const s = leastAt(delay, r, period, margin, slotted, held, vsync)
    if (s <= most && (!chosen || s * LATER_GAIN <= out.spacing)) {
      out.spacing = s
      out.late = Math.ceil(s) < delay
      chosen = delay
    }
    // A later delay's spacing is past `delay − 1`: none shows enough more images any more.
    if (chosen && (delay - 1) * LATER_GAIN >= out.spacing) break
  }
  return out
}

/** Whether `now`, the schedule in force, still holds the `reading` with no margin but its images'
 *  presents: the band that keeps it while a cost sways within its margin. A held fraction holds
 *  where the least of its band reaches the whole refreshes under it — a cost that fell. `vsync`, as
 *  `choose` reads it. */
export function holds(
  now: Schedule,
  r: Reading,
  period: number,
  slotted: boolean,
  held: boolean,
  vsync = period,
) {
  const inHeld = now.late && !Number.isInteger(now.spacing)
  if (inHeld && !held) return false
  return leastIn(delayOf(now), inHeld, r, period, 0, slotted, vsync) <= now.spacing + 1e-9
}

/** The least schedule at `delay` that holds the `reading` with `margin` to spare, into `out`:
 *  Infinity where none. `vsync`, as `choose` reads it. */
export function stay(
  delay: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  held: boolean,
  out: Schedule,
  vsync = period,
) {
  out.spacing = leastAt(delay, r, period, margin, slotted, held, vsync)
  out.late = Math.ceil(out.spacing) < delay
  return out
}

/** Whether `next` is a better schedule than `now`: at one delay, more images; a later delay,
 *  `LATER_GAIN` more at least; an earlier one, `EARLIER_GAIN` more at least — a refresh of latency
 *  saved and more images. Never both ways, and a band between: where the earlier delay shows fewer
 *  images than the later by less than `LATER_GAIN`, or more by less than `EARLIER_GAIN`, the delay
 *  in force stays, so a cost drifting across that edge turns nothing. */
export function better(next: Schedule, now: Schedule) {
  const turn = delayOf(next) - delayOf(now)
  if (turn > 0) return next.spacing * LATER_GAIN <= now.spacing
  return turn < 0 ? next.spacing * EARLIER_GAIN <= now.spacing : next.spacing < now.spacing - 1e-9
}
