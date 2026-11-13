// The frame pace's law (`framePace.ts`): the schedules a reading of the frames' costs is shown on
// time at — frames begun a spacing apart, each image shown a fixed number of refreshes after its
// frame began, its delay — and the one the pace takes.
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import type { TimeWindow } from '../../../sdk-core/src/diagnostic/frameTime.ts'
import type { Reading } from './framePaceWindow.ts'

/** What a run of frames queued on one another is given at its end beside its work to be shown on
 *  time, ms (`FRAME_MARGIN`): the presents of the run among it (`spareOf`), and what a frame begun
 *  on an idle device leaves before its slot (`framePace.ts` `wholeAt`). Never a frame's own: the
 *  device's time an image is its work and its present (`leastIn`). */
export const FRAME_MARGIN_MS = 1
/** What an image's present takes the device, ms: the display colour copied onto the canvas, one
 *  full-screen pass. The margin holds the presents of four images queued on one another. */
export const PRESENT_MS = 0.25
/** A cost this far past a whole number of refreshes still fits it, ms (`REFRESH_RATE_MARGIN`). */
const ROUNDING_MS = 0.0005
/** Whether `room` ms falls short of `need` by more than `ROUNDING_MS`: a refresh measured a last
 *  bit under its true length never takes a schedule that holds to the bit for one that does not. */
const lacks = (room: number, need: number) => room + ROUNDING_MS < need
/** The images a second a later delay must show over an earlier one, both holding, to be taken: a
 *  refresh of latency for 3 % more, whatever the display's rate. */
const LATER_GAIN = 1.03

/** Frames begun `spacing` refreshes apart on average, each image shown `ceil(spacing)` refreshes
 *  after its frame began, or a refresh later (`late`). */
export type Schedule = { spacing: number; late: boolean }

/** The refreshes each image of `schedule` is shown after its frame began. */
export const delayOf = ({ spacing, late }: Schedule) => Math.ceil(spacing) + (late ? 1 : 0)

/** The GPU time of `j` frames in a row read high: `j` means and the spread of one grown as `√j`,
 *  as the spread of a sum is — not `j` frames each at its high. */
const chained = ({ gpu, gpuMean }: Reading, j: number) =>
  j * gpuMean + Math.sqrt(j) * (gpu - gpuMean)

/** What the image of a frame `j` intervals into a run queued on one another is given beyond the
 *  run's work and its own: `margin`, or the run's `j + 1` presents where they pass it — the queue
 *  runs every image's present before the next frame's work, so a run of short intervals owes them
 *  all, which the run's last image pays (seven of one refresh at 120 Hz: 2 ms). */
const spareOf = (j: number, margin: number) => Math.max(margin, (j + 1) * PRESENT_MS)

/** The windows of intervals bounded: `period / (FRAME_MARGIN_MS − PRESENT_MS)` of them, the runs
 *  whose spare a refresh pays. A frame gives back what its spacing leaves over its work, its
 *  present and the noise of their reading (`leastIn`, `framePace.ts` `raise`); a longer run of
 *  costs read high is one the device's answers see late (`framePace.ts` `overdue`), its frames late,
 *  and the pace slows on them. */
const windows = (period: number) => ceilDiv(period, FRAME_MARGIN_MS - PRESENT_MS)

/** The refreshes `j` intervals must span for a frame `j` into a run, begun on an idle device, to
 *  end `room` ms before its slot with the run's spare (`spareOf`): the GPU of the `j` frames read
 *  high (`chained`) less that room, in whole refreshes. */
const windowNeed = (r: Reading, j: number, room: number, period: number, margin: number) =>
  ceilDiv(chained(r, j) + spareOf(j, margin) - room - ROUNDING_MS, period)

/** The least spacing from `spacing` at which no frame whose work, begun on an idle device, ends
 *  `room` ms before its image's slot is held past it by the frames before it, `margin` to spare
 *  (`spareOf`): after `j` intervals, the shortest of which span `floor(j·s)` refreshes in the
 *  evenest order, its work waits for `chained(j) − floor(j·s)·period` at most. None where the
 *  frame alone does not fit. */
function windowsFrom(spacing: number, r: Reading, room: number, period: number, margin: number) {
  if (lacks(room, spareOf(0, margin))) return Infinity
  for (let j = 1; j <= windows(period); j++)
    spacing = Math.max(spacing, windowNeed(r, j, room, period, margin) / j)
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
 * is its work and its present (`presentOf`), 1 at least: what the device spends an image, the
 * spread of the costs sized by the noise their reading is raised by (`framePace.ts` `raise`) and
 * by the runs (`windowsFrom`) — never a constant a frame, which refused 16.1 ms at every second
 * refresh of 120 Hz (16.1 + 1 > 16.67) where the device, its present among it, runs it in 16.35.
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
) {
  const least = Math.max(1, (r.work + presentOf(margin) - ROUNDING_MS) / period)
  if (held) return heldIn(delay, least, r, period, margin, slotted)
  const n = delay - 1
  if (slotted && fits(r, n, period)) {
    const room = delay * period - lateBy(r, n, period) - r.cpu - r.gpu,
      s = windowsFrom(Math.max(least, n), r, room, period, margin)
    if (s < delay) return s
  }
  // The whole spacing `delay`, every interval its length.
  if (!fits(r, delay, period)) return Infinity
  const room = delay * period - lateBy(r, delay, period) - r.cpu - r.gpu
  return windowsFrom(Math.max(least, delay), r, room, period, margin) <= delay ? delay : Infinity
}

/** What a frame's own throughput is given beside its work under `margin` (`leastIn`): its image's
 *  present where a margin is asked, nothing where the schedule is weighed with none (`holds`). */
const presentOf = (margin: number) => Math.min(margin, PRESENT_MS)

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
) {
  const n = delay - 2
  if (!slotted || !fits(r, n, period)) return Infinity
  const start = Math.max(period, lateBy(r, n, period) + r.cpu)
  if (lacks(2 * period - start, margin)) return Infinity
  const long = delay * period - lateBy(r, n + 1, period) - r.cpu - r.gpu,
    short = delay * period - start - r.gpu,
    after = windowsFrom(Math.max(least, n), r, long, period, margin),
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
) {
  const whole = leastIn(delay, false, r, period, margin, slotted),
    s = held ? leastIn(delay, true, r, period, margin, slotted) : Infinity
  return s > delay - 2 ? Math.min(whole, s) : whole
}

/**
 * The schedule the pace's `reading` is shown on time at with `margin` to spare, into `out`: the
 * least spacing, a later delay taken only where it shows `LATER_GAIN` more images, as `better`
 * judges a change; none (Infinity) within `most`. `held`: a frame may hold its submit.
 */
export function choose(
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  held: boolean,
  most: number,
  out: Schedule,
) {
  out.spacing = Infinity
  out.late = false
  let chosen = 0
  for (let delay = 1; delay <= Math.ceil(most) + 1; delay++) {
    const s = leastAt(delay, r, period, margin, slotted, held)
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
 *  where the least of its band reaches the whole refreshes under it — a cost that fell. */
export function holds(now: Schedule, r: Reading, period: number, slotted: boolean, held: boolean) {
  const inHeld = now.late && !Number.isInteger(now.spacing)
  if (inHeld && !held) return false
  return leastIn(delayOf(now), inHeld, r, period, 0, slotted) <= now.spacing + 1e-9
}

/** The least schedule at `delay` that holds the `reading` with `margin` to spare, into `out`:
 *  Infinity where none. */
export function stay(
  delay: number,
  r: Reading,
  period: number,
  margin: number,
  slotted: boolean,
  held: boolean,
  out: Schedule,
) {
  out.spacing = leastAt(delay, r, period, margin, slotted, held)
  out.late = Math.ceil(out.spacing) < delay
  return out
}

/** Whether `next` is a better schedule than `now`: at one delay, more images; a later delay,
 *  `LATER_GAIN` more at least; an earlier one, as many at least — a refresh of latency saved, no
 *  image lost. Never both ways, and a band between: where the earlier delay shows fewer images
 *  than the later, by less than `LATER_GAIN`, the delay in force stays, so a cost drifting across
 *  that edge turns nothing. */
export function better(next: Schedule, now: Schedule) {
  const turn = delayOf(next) - delayOf(now)
  if (turn > 0) return next.spacing * LATER_GAIN <= now.spacing
  return turn < 0 ? next.spacing <= now.spacing + 1e-9 : next.spacing < now.spacing - 1e-9
}

/** Why the pace shows no schedule of one refresh fewer (`TimeWindow.cadence.pace.refusal`). */
type Refusal = NonNullable<NonNullable<NonNullable<TimeWindow['cadence']>['pace']>['refusal']>

/**
 * THE LAW READ BACK: why a pace at `spacing` on `r` shows no schedule of `refreshes` = `ceil(spacing)
 * − 1` whole refreshes an image — one image a refresh sooner —, at the latest delay that can show it
 * (`refreshes + 1`, its images put on the canvas the tick before the next frame; `refreshes` itself
 * where they go with their frames, not `slotted`), the delay holding the most room, the earlier ones
 * less (`leastIn`'s checks in its order, the margin `FRAME_MARGIN_MS`): `mean`, the frames' mean work
 * and its present pass those refreshes; `script`, the main thread's mean (`fits`); `serial`, the
 * frame's CPU read high then its GPU, in series, its late start (`lateBy`) and the margin pass the
 * delay's refreshes; `chained`, the GPU of `frames` frames in a row read high (`windowNeed`) and their
 * spare pass their refreshes and the room the first left. Where the law holds them, the pace keeps
 * its own schedule (`./framePace.ts`): `late`, frames of its window came late (`lateShare` above 0),
 * and it never speeds up while one does; else `kept`, within its band. `null` at every refresh. Read
 * once a window by its reader, never on the frame's path.
 */
export function refusalOf(
  r: Reading,
  period: number,
  slotted: boolean,
  spacing: number,
  lateShare: number | null,
): Refusal | null {
  if (!(spacing > 1)) return null
  const refreshes = Math.ceil(spacing) - 1,
    delay = slotted ? refreshes + 1 : refreshes,
    have = refreshes * period
  const said = (rule: Refusal['rule'], needMs: number | null, haveMs: number | null, j = 0) => ({
    rule,
    refreshes,
    delay,
    frames: j || null,
    needMs,
    haveMs,
  })
  const own = r.work + presentOf(FRAME_MARGIN_MS)
  if (lacks(have, own)) return said('mean', own, have)
  if (!fits(r, refreshes, period)) return said('script', r.cpuMean, have)
  const late = lateBy(r, refreshes, period),
    spare = spareOf(0, FRAME_MARGIN_MS),
    room = delay * period - late - r.cpu - r.gpu
  if (lacks(room, spare)) return said('serial', r.cpu + r.gpu + late + spare, delay * period)
  for (let j = 1; j <= windows(period); j++)
    if (windowNeed(r, j, room, period, FRAME_MARGIN_MS) > j * refreshes) {
      const need = chained(r, j) + spareOf(j, FRAME_MARGIN_MS)
      return said('chained', need, j * refreshes * period + room, j)
    }
  return said(lateShare !== null && lateShare > 0 ? 'late' : 'kept', null, null)
}
