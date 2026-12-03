// The frame pace's law (`framePace.ts`): the schedules a reading of the frames' costs is shown on
// time at — frames begun a whole number of refreshes apart, the cadence, each image shown a fixed
// number of refreshes after its frame began, its delay — and the one the pace takes.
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
 *  refresh of latency for a whole refresh fewer between images, which is always more than this. */
const LATER_GAIN = 1.03
/** The images a second an earlier delay must show over the schedule in force for the pace to turn
 *  down to it while the costs move (`framePaceTurn.ts` `turned`): a refresh fewer between images.
 *  Under it, a refresh of latency its only gain, the pace waits for costs that hold. Only that turn
 *  asks it: `better` takes an earlier delay for as many images. */
export const EARLIER_GAIN = 1.01

/** Frames begun `spacing` whole refreshes apart, each image shown `spacing` refreshes after its
 *  frame began, or a refresh later (`late`). */
export type Schedule = { spacing: number; late: boolean }

/** The refreshes each image of `schedule` is shown after its frame began. */
export const delayOf = ({ spacing, late }: Schedule) => Math.ceil(spacing) + (late ? 1 : 0)

/** When an image put on the canvas at its slot, `delay − 1` ticks of `period` after its frame
 *  began, is shown, ms after that begin: at the display's first refresh after it, `vsync` on — the
 *  tick's own where the display refreshes at the ticks, sooner where the browser gives the page
 *  fewer (`refreshClock.ts` `vsync`). An image whose work ends after that refresh is shown at a
 *  later one of the display's: one delay only for images done by it. */
export const shownBy = (delay: number, period: number, vsync: number) =>
  (delay - 1) * period + vsync

/** How late a frame begins after an interval of `k` refreshes its script read high passes. */
const lateBy = (r: Reading, k: number, period: number) => Math.max(0, r.cpu - k * period)

/** Whether the script's mean holds an interval of `k` refreshes. */
const fits = (r: Reading, k: number, period: number) =>
  k >= 1 && r.cpuMean - ROUNDING_MS <= k * period

/** The GPU time the `j` frames in a row before one add to it read high: the run's `j + 1` means
 *  and the spread of one grown as `√(j + 1)`, as the spread of a sum is — not each frame at its
 *  high —, less that one's own high, which its room holds. */
const chained = ({ gpu, gpuMean }: Reading, j: number) =>
  j * gpuMean + (Math.sqrt(j + 1) - 1) * (gpu - gpuMean)

/** What the image of a frame `j` intervals into a run queued on one another is given beyond the
 *  run's work and its own: `margin`, or the run's `j + 1` presents where they pass it — the queue
 *  runs every image's present before the next frame's work, so a run owes them all, which the
 *  run's last image pays. */
const spareOf = (j: number, margin: number) => Math.max(margin, (j + 1) * PRESENT_MS)

/** The runs of intervals bounded: past `period / (FRAME_MARGIN_MS − PRESENT_MS)` of them the
 *  margin each gives back beyond its present has paid what the spread asks. */
const windows = (period: number) => ceilDiv(period, FRAME_MARGIN_MS - PRESENT_MS)

/** Whether frames begun every `k` refreshes hold every image whose work, begun on an idle device,
 *  ends `room` ms before its slot, `margin` to spare (`spareOf`): after `j` intervals of `k`, the
 *  work of the `j` frames before it, read high as a run sums (`chained`), ends within them and that
 *  room. None where the frame alone does not fit. */
function runsHold(k: number, r: Reading, room: number, period: number, margin: number) {
  if (lacks(room, spareOf(0, margin))) return false
  for (let j = 1; j <= windows(period); j++)
    if (lacks(j * k * period + room, chained(r, j) + spareOf(j, margin))) return false
  return true
}

/**
 * The cadence whose images are each shown `delay` refreshes after their frame began, with `margin`
 * ms to spare or the presents of a longer run (`spareOf`); Infinity where none. A cadence of `k`
 * whole refreshes, every interval the same: two and three in turn show the world at an uneven
 * rhythm, and their short intervals, under the device's time, made the image after each costlier
 * one late — 19 to 22 ms at 120 Hz, two and three refreshes in turn, was late at every other image.
 *
 * - `k` holds the work's mean and its spare (the device would fall behind image by image) and the
 *   script's mean (the main thread would) — the script's spread is a late start, a frame after an
 *   interval its script read high passes beginning that much late (`lateBy`), counted in its room.
 * - Every image's script and GPU time, read high, end by the refresh it is shown at (`shownBy`),
 *   behind the runs of frames before it (`runsHold`): at `delay − 1` refreshes, each image put on
 *   the canvas at the next frame's tick, a refresh later (`late`), where the images go at their
 *   slot (`slotted`); at `delay`, each put on the canvas `delay − 1` ticks on, or with its frame
 *   where they are not slotted.
 */
function leastAt(
  delay: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  vsync: number,
) {
  // Each frame's work and its spare at least, the image's present among it with no margin.
  const least = (r.work + spareOf(0, margin) - ROUNDING_MS) / period,
    by = slotted ? shownBy(delay, period, vsync) : delay * period
  for (let k = slotted ? delay - 1 : delay; k <= delay; k++) {
    if (!fits(r, k, period) || least > k) continue
    if (runsHold(k, r, by - lateBy(r, k, period) - r.cpu - r.gpu, period, margin)) return k
  }
  return Infinity
}

/**
 * The schedule the pace's `reading` is shown on time at with `margin` to spare, into `out`: the
 * least cadence, a later delay taken only where it shows `LATER_GAIN` more images — a whole refresh
 * fewer between them —, as `better` judges a change; none (Infinity) within `most`. `vsync`: the
 * display's own refresh, an image put on the canvas at a tick shown a refresh of it on (`shownBy`):
 * the tick's by default.
 */
export function choose(
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  most: number,
  out: Schedule,
  vsync = period,
) {
  out.spacing = Infinity
  out.late = false
  let chosen = 0
  for (let delay = 1; delay <= Math.ceil(most) + 1; delay++) {
    const s = leastAt(delay, r, period, margin, slotted, vsync)
    if (s <= most && (!chosen || s * LATER_GAIN <= out.spacing)) {
      out.spacing = s
      out.late = s < delay
      chosen = delay
    }
    // A later delay's cadence is `delay − 1` at least: none shows enough more images any more.
    if (chosen && (delay - 1) * LATER_GAIN >= out.spacing) break
  }
  return out
}

/** Whether the schedule `now` holds the `reading` with `margin` to spare — none by default, but its
 *  images' presents: the band that keeps the schedule in force while a cost sways within its
 *  margin. `vsync`, as `choose` reads it. */
export function holds(
  now: Schedule,
  r: Reading,
  period: number,
  slotted: boolean,
  vsync = period,
  margin = 0,
) {
  return leastAt(delayOf(now), r, period, margin, slotted, vsync) <= now.spacing
}

/** The least schedule at `delay` that holds the `reading` with `margin` to spare, into `out`:
 *  Infinity where none. `vsync`, as `choose` reads it. */
export function stay(
  delay: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  out: Schedule,
  vsync = period,
) {
  out.spacing = leastAt(delay, r, period, margin, slotted, vsync)
  out.late = out.spacing < delay
  return out
}

/** Whether `a` asks as much of the device as `b` at least: its frames begun no further apart
 *  and, at the same cadence, each image shown no later — no image given more time. A schedule
 *  refused, and every one as tight, is not taken while its wait runs (`framePaceJudge.ts`
 *  `refuse`). */
export const asTight = (a: Schedule, b: Schedule) =>
  a.spacing < b.spacing || (a.spacing === b.spacing && delayOf(a) <= delayOf(b))

/** Whether `next` is a better schedule than `now`: at one delay, more images; a later delay,
 *  `LATER_GAIN` more at least; an earlier one, as many at least — a refresh of latency saved, no
 *  image lost. Never both ways. */
export function better(next: Schedule, now: Schedule) {
  const turn = delayOf(next) - delayOf(now)
  if (turn > 0) return next.spacing * LATER_GAIN <= now.spacing
  return turn < 0 ? next.spacing <= now.spacing : next.spacing < now.spacing
}
