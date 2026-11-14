// The frame pace's law (`framePace.ts`): the schedules a reading of the frames' costs is shown on
// time at — frames begun a spacing apart, each image shown a fixed number of refreshes after its
// frame began, its delay — and the one the pace takes.
//
// The pace judges it at each frame it draws: its steps hand one another their numbers in the fields
// of one record (`Law`), never as arguments nor results, which a call the optimiser does not inline
// boxes — a frame makes no object. Only whole numbers (a delay, a count of refreshes), flags and
// records cross a call; the one-line helpers below that take fractions (`lacks`) are inlined.
import type { TimeWindow } from '../../../sdk-core/src/diagnostic/frameTime.ts'
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import type { Reading } from './framePaceWindow.ts'

/** What a frame's cost is given beside its own work to be shown on time, ms (`FRAME_MARGIN`): its
 *  image's present among it. */
export const FRAME_MARGIN_MS = 1
/** What an image's present takes the device, ms: the display colour copied onto the canvas, one
 *  full-screen pass. The margin holds the presents of four images queued on one another. */
export const PRESENT_MS = 0.25

/**
 * What one judgement of the law reads and hands from step to step, ms unless said, fields of one
 * record stored in place: the display's refresh (`period`), written by the pace before it judges;
 * the most refreshes a schedule may span (`most`, `choose`); what the device was read to run beside
 * each image (`beside`, `readBeside`); what a frame into a run of short intervals needs past its room
 * (`need`, `chainIn`); the room a frame's image ends before its slot (`room`); the least a fraction
 * spans on its work (`least`); and the spacing a step found, refreshes (`spacing`). One record a
 * pace; the law's steps write `beside`, `need`, `room`, `least` and `spacing` alone.
 */
export const createLaw = () => ({
  period: Number.NaN,
  most: Number.NaN,
  beside: Number.NaN,
  need: Number.NaN,
  room: Number.NaN,
  least: Number.NaN,
  spacing: Number.NaN,
})
export type Law = ReturnType<typeof createLaw>

/** What the device was read to run each frame beside the image's timed work, ms, 0 unread, written
 *  into `into.beside`: the gap before an image chained behind the one before (`Reading.untimed`:
 *  presents, the queue's writes and copies, the work outside the images), or the work the session
 *  submits outside its images each frame and the image's present (`Reading.between`, timed at the
 *  engine's own cadence), the larger. The room the render scale's governor leaves it in every aim's
 *  interval (`scale/scaleAim.ts`); a frame takes its present beside its work at the least, more
 *  where the device was read to run more — the law as it was before the device was read where it
 *  was not; the loop's account of the device runs each queued image after it too
 *  (`loop/deviceAccount.ts`). A field written: a frame boxes no number. */
export function readBeside(r: Pick<Reading, 'untimed' | 'between'>, into: { beside: number }) {
  into.beside = Math.max(
    r.untimed > 0 ? r.untimed : 0,
    r.between! >= 0 ? r.between! + PRESENT_MS : 0,
  )
}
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

/** What the image of a frame `j` intervals into a run queued on one another needs past its room,
 *  ms, into `l.need`: the GPU of the `j` frames read high — `j` means and the spread of one grown
 *  as `√j`, as the spread of a sum is, not `j` frames each at its high —, and the run's spare:
 *  `margin`, or its `j + 1` presents where they pass it — the queue runs every image's present
 *  before the next frame's work, so a run of short intervals owes them all, which the run's last
 *  image pays (seven of one refresh at 120 Hz: 2 ms). */
function chainIn(r: Reading, j: number, l: Law, margin: number) {
  l.need =
    j * r.gpuMean + Math.sqrt(j) * (r.gpu - r.gpuMean) + Math.max(margin, (j + 1) * PRESENT_MS)
}

/** The windows of intervals bounded: past `period / (FRAME_MARGIN_MS − PRESENT_MS)` of them the
 *  margin each gives back beyond its present has paid what the spread asks. */
const windowsOf = (l: Law) => ceilDiv(l.period, FRAME_MARGIN_MS - PRESENT_MS)

/** The refreshes `j` intervals must span for a frame `j` into a run, begun on an idle device, to
 *  end `l.room` ms before its slot with the run's spare (`chainIn`), `less` of them spanned
 *  already: what the run needs less that room, in whole refreshes — never −0, which no small
 *  integer holds and a return would box (a room within a refresh of the need). */
function needOf(r: Reading, j: number, l: Law, margin: number, less: number) {
  chainIn(r, j, l, margin)
  return ceilDiv(l.need - l.room - ROUNDING_MS - less * l.period, l.period) + 0
}

/** The least spacing from `l.spacing` at which no frame whose work, begun on an idle device, ends
 *  `l.room` ms before its image's slot is held past it by the frames before it, `margin` to spare
 *  (`chainIn`), into `l.spacing`: after `j` intervals, the shortest of which span `floor(j·s)`
 *  refreshes in the evenest order, its work waits for the run's need less `floor(j·s)·period` at
 *  most. None (Infinity) where the frame alone does not fit. */
function windowsFrom(l: Law, r: Reading, margin: number) {
  if (lacks(l.room, Math.max(margin, PRESENT_MS))) {
    l.spacing = Infinity
    return
  }
  const last = windowsOf(l)
  for (let j = 1; j <= last; j++) l.spacing = Math.max(l.spacing, needOf(r, j, l, margin, 0) / j)
}

/** `windowsFrom` for a frame begun after a short interval of `n` refreshes: the `j` intervals after
 *  one span `j·n + floor((j + 1)·f)` refreshes at least, `f` the spacing's fraction. */
function heldFrom(l: Law, r: Reading, n: number, margin: number) {
  if (lacks(l.room, Math.max(margin, PRESENT_MS))) {
    l.spacing = Infinity
    return
  }
  const last = windowsOf(l)
  for (let j = 1; j <= last; j++) {
    const k = needOf(r, j, l, margin, j * n)
    if (k > 0) l.spacing = Math.max(l.spacing, n + k / (j + 1))
  }
}

/**
 * The least spacing whose images are each shown `delay` refreshes after their frame began, with
 * `margin` ms to spare or the presents of a longer run (`chainIn`), into `l.spacing`; Infinity where
 * none. Its least is its work and margin, 1 at least — a fraction's; a whole spacing is weighed
 * apart, on what it gives back (`wholeHolds`). The margin holds the frame's present, and with none
 * (`holds`) the present is still the frame's: a spacing under each frame's work and present grows
 * the device's queue without bound, which no window of runs (`windowsFrom`) sees past its last.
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
 * for good. Its spread is a late start: a frame after an interval of `k` refreshes its script read
 * high passes begins that much late, `max(0, cpu − k·period)`, counted in its room at the delay
 * judged.
 */
function leastIn(
  delay: number,
  held: boolean,
  r: Reading,
  l: Law,
  margin: number,
  slotted: boolean,
) {
  readBeside(r, l)
  const { period } = l
  l.least = Math.max(
    1,
    (r.work + Math.max(margin, Math.max(PRESENT_MS, l.beside)) - ROUNDING_MS) / period,
  )
  if (held) return heldIn(delay, r, l, margin, slotted)
  const n = delay - 1
  if (slotted && fits(r, n, l)) {
    l.room = delay * period - Math.max(0, r.cpu - n * period) - r.cpu - r.gpu
    if (wholeHolds(n, r, l, margin)) {
      l.spacing = n
      return
    }
    l.spacing = Math.max(l.least, n)
    windowsFrom(l, r, margin)
    if (l.spacing < delay) return
  }
  // The whole spacing `delay`, every interval its length.
  if (!fits(r, delay, l)) {
    l.spacing = Infinity
    return
  }
  l.room = delay * period - Math.max(0, r.cpu - delay * period) - r.cpu - r.gpu
  if (wholeHolds(delay, r, l, margin)) {
    l.spacing = delay
    return
  }
  l.spacing = Math.max(l.least, delay)
  windowsFrom(l, r, margin)
  l.spacing = l.spacing <= delay ? delay : Infinity
}

/**
 * Whether the whole spacing `w` — every frame begun `w` refreshes after the last — holds `r`, each
 * image ending `l.room` ms before its slot with `margin` to spare, whatever a fraction's least asks
 * a frame (`leastIn`). Its intervals are all one length: no run of short intervals waits for a long
 * one to pay it back, the margin a fraction's frame gives back for (`windowsOf`). Each frame gives
 * back what `w` refreshes leave over its work and what it takes the device beside it — its present,
 * or the device's own time the gaps between chained images read (`l.beside`, `readBeside`) —,
 * `give`; a run of `j` frames read high owes `√j · (high − mean)` over their means (`chainIn`), and
 * `√j · h − j · give` is at most `h² / 4·give` over every run: held where that and the spare fit the
 * room. None where nothing is given back. 16.1 ms at 120 Hz: two refreshes give back 0.32 ms a frame
 * where only its present is known, 1 ms refused them; a device read at 0.4 ms beside each image
 * gives back 0.17.
 */
function wholeHolds(w: number, r: Reading, l: Law, margin: number) {
  const beside = Math.max(PRESENT_MS, l.beside),
    give = w * l.period - r.gpuMean - beside + ROUNDING_MS,
    h = r.gpu - r.gpuMean
  if (!(give > 0) || lacks(w * l.period, r.work + beside)) return false
  return !lacks(l.room, (h * h) / (4 * give) + Math.max(margin, PRESENT_MS))
}

/** Whether the script's mean holds an interval of `k` refreshes. */
const fits = (r: Reading, k: number, l: Law) => k >= 1 && r.cpuMean - ROUNDING_MS <= k * l.period

/** `leastIn`'s held fraction under `delay − 1`, from `l.least`, into `l.spacing`: none where its
 *  least reaches it. A least of `delay − 2` is no held schedule (`leastAt`), but every fraction above
 *  it holds (`holds`). The run after a long interval is weighed, then the one after a short one. */
function heldIn(delay: number, r: Reading, l: Law, margin: number, slotted: boolean) {
  const n = delay - 2
  if (!slotted || !fits(r, n, l)) {
    l.spacing = Infinity
    return
  }
  const { period } = l,
    start = Math.max(period, Math.max(0, r.cpu - n * period) + r.cpu)
  if (lacks(2 * period - start, margin)) {
    l.spacing = Infinity
    return
  }
  l.room = delay * period - Math.max(0, r.cpu - (n + 1) * period) - r.cpu - r.gpu
  l.spacing = Math.max(l.least, n)
  windowsFrom(l, r, margin)
  l.room = delay * period - start - r.gpu
  heldFrom(l, r, n, margin)
  if (!(l.spacing < n + 1)) l.spacing = Infinity
}

/** The least spacing whose images are each shown `delay` refreshes after their frame began, a frame
 *  holding its submit or none (`leastIn`; `held`: one may), into `l.spacing`; Infinity where none. */
function leastAt(
  delay: number,
  r: Reading,
  l: Law,
  margin: number,
  slotted: boolean,
  held: boolean,
) {
  leastIn(delay, false, r, l, margin, slotted)
  if (!held) return
  const whole = l.spacing
  leastIn(delay, true, r, l, margin, slotted)
  l.spacing = l.spacing > delay - 2 ? Math.min(whole, l.spacing) : whole
}

/**
 * The schedule the pace's `reading` is shown on time at with `margin` to spare on the refresh
 * `l.period`, into `out`: the least spacing, a later delay taken only where it shows `LATER_GAIN`
 * more images, as `better` judges a change; none (Infinity) within `l.most`. `held`: a frame may
 * hold its submit.
 */
export function choose(
  r: Reading,
  l: Law,
  margin: number,
  slotted: boolean,
  held: boolean,
  out: Schedule,
) {
  out.spacing = Infinity
  out.late = false
  let chosen = 0
  for (let delay = 1; delay <= Math.ceil(l.most) + 1; delay++) {
    leastAt(delay, r, l, margin, slotted, held)
    const s = l.spacing
    if (s <= l.most && (!chosen || s * LATER_GAIN <= out.spacing)) {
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
 *  presents on the refresh `l.period`: the band that keeps it while a cost sways within its margin.
 *  A held fraction holds where the least of its band reaches the whole refreshes under it — a cost
 *  that fell. */
export function holds(now: Schedule, r: Reading, l: Law, slotted: boolean, held: boolean) {
  const inHeld = now.late && !Number.isInteger(now.spacing)
  if (inHeld && !held) return false
  leastIn(delayOf(now), inHeld, r, l, 0, slotted)
  return l.spacing <= now.spacing + 1e-9
}

/** The least schedule at `delay` that holds the `reading` with `margin` to spare on the refresh
 *  `l.period`, into `out`: Infinity where none. */
export function stay(
  delay: number,
  r: Reading,
  l: Law,
  margin: number,
  slotted: boolean,
  held: boolean,
  out: Schedule,
) {
  leastAt(delay, r, l, margin, slotted, held)
  out.spacing = l.spacing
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

/** The law's record of its reader (`refusalOf`), off the frame's path. */
const readBack = createLaw()

/**
 * THE LAW READ BACK: why a pace at `spacing` on `r` shows no schedule of `refreshes` = `ceil(spacing)
 * − 1` whole refreshes an image — one image a refresh sooner —, at the latest delay that can show it
 * (`refreshes + 1`, its images put on the canvas the tick before the next frame; `refreshes` itself
 * where they go with their frames, not `slotted`), the delay holding the most room, the earlier ones
 * less (`leastIn`'s checks in its order, the margin `FRAME_MARGIN_MS`): `mean`, the frames' mean work
 * and the margin pass those refreshes, the whole spacing not held on what it gives back
 * (`wholeHolds`); `script`, the main thread's mean (`fits`); `serial`, the
 * frame's CPU read high then its GPU, in series, its late start and the margin pass the
 * delay's refreshes; `chained`, the GPU of `frames` frames in a row read high (`needOf`) and their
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
  const l = readBack,
    refreshes = Math.ceil(spacing) - 1,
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
  l.period = period
  readBeside(r, l)
  const beside = Math.max(PRESENT_MS, l.beside),
    own = r.work + Math.max(FRAME_MARGIN_MS, beside)
  // Past the refreshes with the margin, and with what a whole spacing asks beside each frame.
  if (lacks(have, own) && lacks(have, r.work + beside)) return said('mean', own, have)
  if (!fits(r, refreshes, l)) return said('script', r.cpuMean, have)
  const late = Math.max(0, r.cpu - refreshes * period),
    spare = Math.max(FRAME_MARGIN_MS, PRESENT_MS),
    room = delay * period - late - r.cpu - r.gpu
  if (lacks(room, spare)) return said('serial', r.cpu + r.gpu + late + spare, delay * period)
  // The whole spacing weighed on what it gives back (`wholeHolds`), as `leastIn` weighs it first;
  // refused there, the fraction's margin and runs.
  l.room = room
  if (!wholeHolds(refreshes, r, l, FRAME_MARGIN_MS)) {
    if (lacks(have, own)) return said('mean', own, have)
    for (let j = 1; j <= windowsOf(l); j++)
      if (needOf(r, j, l, FRAME_MARGIN_MS, 0) > j * refreshes)
        return said('chained', l.need, j * refreshes * period + room, j)
  }
  return said(lateShare !== null && lateShare > 0 ? 'late' : 'kept', null, null)
}
