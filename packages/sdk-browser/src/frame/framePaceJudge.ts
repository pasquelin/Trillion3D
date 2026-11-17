// The frame pace judged on its window (`framePace.ts`): the schedule it takes at each frame from
// the costs it read and the frames it began — the law (`framePaceLaw.ts`) applied to the window
// (`framePaceWindow.ts`, `framePaceTrend.ts`).
//
// Over the last `SAMPLE_MS` of drawn frames: each frame's GPU time and the CPU time of the engine's
// image — the two overlap, frame n+1 encoded while the GPU runs frame n
// (`schedule/frameScheduler.ts`) —, read as one cost cannot move them (`measure`), and each frame
// begun half a refresh or more past the interval in force, a late frame. The costs come a few
// images apart and a few images late: where their GPU times rise, the slope they read carries them
// to the next image's due (`comingOf`), the costs to come. Once the window spans the sample time,
// at spacing `s`:
//
// - slower: more than `LATE_SHARE` of its frames late since the schedule in force was taken, to the
//   schedule the costs since the first late one hold where it gives each image more time, else the
//   schedule is refused (`refuse`) — what made them late is not read —; the frames late at the
//   schedule taken are those drawn since (`lateSince`), and the window judges on at each frame — a
//   rise its costs read after its frames came late followed at once, where a window emptied at the
//   slowing held every judgement back for two seconds;
// - else, but a loop on time at every refresh, which the pace never slows on its costs alone: the
//   costs as filed no longer holding the schedule in force, they are read from the rise on — those
//   before the oldest at their high left out (`sinceRise`), which would read a cost that rose low
//   for two seconds —; then the delay (`turned`) and the schedule at it (`within`), judged again at
//   each frame, so a cost that rises is followed as its costs land and one that falls as the
//   costlier leave the window;
// - never past a pause apart (`slowest`): a few heavy images may ask any spacing, and frames drawn a
//   pause apart (`PAUSE_MS`) would never be judged again, the pace never coming back; nor past the
//   cadence an automatic scale aims at while it can still go down (`FramePace.bound`).
//
// Before the window spans the sample time, a loop at every refresh whose work fits none takes the
// schedule its first costs hold (`opening`).
import { clamp } from '../../../math/src/scalar/reals.ts'
import { PAUSE_MS } from './refreshClock.ts'
import {
  firstLate,
  firstSince,
  lateSince,
  measure,
  raise,
  SAMPLE_MS,
  shift,
  sinceRise,
  spansSample,
  SURE,
  type Reading,
} from './framePaceWindow.ts'
import { carry, drifts, noiseOf, trendOf } from './framePaceTrend.ts'
import {
  asTight,
  better,
  choose,
  delayOf,
  FRAME_MARGIN_MS,
  holds,
  stay,
  type Schedule,
} from './framePaceLaw.ts'
import { turned, vsyncOf } from './framePaceTurn.ts'
import type { FramePace } from './framePace.ts'

/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The costs the opening reads at least (`opening`): three, so that one cost cannot move the
 *  schedule (`framePaceWindow.ts` `robust`, the costliest left out from three on). */
const OPENING_COSTS = 3
/** The longest wait of a refusal (`refuse`), ms: sixteen windows. A schedule that fails for good is
 *  tried again twice a minute at most, a fraction of a second of late frames each time. */
const LONGEST_WAIT = 16 * SAMPLE_MS
/** The longest spacing the pace takes, refreshes of `period` ms: whole, every interval it spaces
 *  under a pause (`PAUSE_MS`), so that every frame it spaces is judged and the pace comes back. */
const slowest = (period: number) => Math.max(1, Math.floor((PAUSE_MS - 1e-6) / period))

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`), at a
 *  frame begun at `now`, `gap` ms after the last. */
export function repace(p: FramePace, now: number, period: number, gap: number) {
  const { frames, costs, reading, fit } = p
  if (!costs.count) return
  if (!spansSample(frames)) return opening(p, now, period)
  // The frames late at the schedule in force: those of a schedule left were judged with it.
  const late = lateSince(frames, p.changedAt),
    most = clamp(p.spacing, slowest(period), p.bound),
    vsync = vsyncOf(p, period)
  trendOf(costs, p.trend)
  // A step down holds at its new level: it stirs no wait for costs that hold (`turned`).
  if (drifts(p.trend)) p.stirred = now
  if (late > LATE_SHARE * frames.count) {
    if (most === p.spacing) return
    measure(costs, firstSince(costs, firstLate(frames, p.changedAt)), reading)
    choose(comingOf(p, now, period), period, FRAME_MARGIN_MS, p.slotted, most, fit, vsync)
    // The costs ask more time for each image: theirs. Else they still read that it held: refused.
    if (!asTight(fit, p)) return take(p, fit, most, period, now)
    return refuse(p, now, period, most)
  }
  measure(costs, 0, reading)
  // A loop on time at every refresh is never slowed on its costs alone, nor turned at every
  // refresh: its images keep the delay their work gives them. Nor where a frame of its window came
  // late while its work fits a refresh: one spike moves nothing — slowed on the costs it then
  // times, the margin would keep it off every refresh once the spike left the window.
  if (p.spacing === 1 && !p.late && (late === 0 || reading.work <= period)) return
  // The costs as filed no longer holding the schedule in force, they are read from the rise on:
  // those before it would read the new cost low (`sinceRise`).
  if (!holds(p, reading, period, p.slotted, vsync) && sinceRise(costs, reading.gpu))
    measure(costs, 0, reading)
  const noise = SURE * noiseOf(costs, p.trend)
  spent(p, now, noise)
  const coming = comingOf(p, now, period),
    to = turned(p, noise, period, most, late, now - p.stirred >= SAMPLE_MS),
    by = delayOf(p) - to,
    waits = by > 0 && p.spacing < 2 && gap < (by + 0.5) * period
  within(p, waits ? delayOf(p) : to, coming, noise, period, most, late, now)
  // Under two refreshes the frames are begun a refresh apart: one begun within the refreshes an
  // earlier delay saves of the last would put its image on the canvas at the last one's tick or
  // before it, that one never seen, so the turn waits for the next frame, begun that many refreshes
  // and one after this one, where it is judged again. A slower schedule turns down after a fall of
  // several refreshes, at once: the frame it would wait for would be as far apart as the delay it
  // leaves, a pause at the slowest, which the pace never spaces.
  if (waits) p.ahead = Math.max(p.ahead, by + 1 - p.spacing)
  // The schedule taken, with no margin, against the reading raised by the margin and its noise: a
  // rise filed one image in twelve would take that room before it is read (`timesEvery`).
  const raised = shift(reading, FRAME_MARGIN_MS + noise, p.moved)
  p.dense = !holds(p, raised, period, p.slotted, vsync)
}

/** The reading carried by the rise the costs read to the due of the next image, at a frame judged
 *  at `now` (`carry`): the frame begun next, within the spacing's whole refreshes, and its delay,
 *  the time a frame's cost is filed after its begin at the soonest. The pace is judged again at
 *  each frame, the costs carried on as time passes — never ahead to when the next cost is filed,
 *  which one image timed in twelve puts a dozen frames on: 60 ms drifting at 60 Hz, its costs to
 *  come carried 0.78 s past the newest, read 2.8 ms over the frame begun next. */
function comingOf(p: FramePace, now: number, period: number) {
  return carry(p.reading, p.trend, now + (Math.ceil(p.spacing) + delayOf(p)) * period, p.coming)
}

/**
 * THE SCHEDULE AT `delay`, sized on the costs to come raised by the reading's noise, `noise` ms
 * (`raise`), so that a cost a little over its reading shows no image late at a delay that stays —
 * their high raised only where they rise: a cost that reads none is spaced by its spread as filed.
 * The least that holds them with the margin (`stay`), or the costs as filed where the delay cannot
 * hold those; where it holds neither, out of its reach, the schedule `choose` takes for the costs as
 * filed, its delay with it. The schedule in force is kept while the delay stays and it holds them
 * with no margin — the band that keeps a cost swaying within it from moving the cadence —, but for
 * a least that shows more images with no frame of the window late; else the least is taken, at each
 * judgement.
 */
function within(
  p: FramePace,
  delay: number,
  coming: Reading,
  noise: number,
  period: number,
  most: number,
  late: number,
  now: number,
) {
  const { same, slotted, reading } = p,
    vsync = vsyncOf(p, period),
    raised = raise(coming, noise, p.trend.slope > 0, p.moved),
    kept = delay === delayOf(p) && holds(p, raised, period, slotted, vsync)
  stay(delay, raised, period, FRAME_MARGIN_MS, slotted, same, vsync)
  if (kept) {
    if (late === 0 && better(same, p)) take(p, same, most, period, now)
    return
  }
  if (
    !(same.spacing <= most) &&
    !(stay(delay, reading, period, FRAME_MARGIN_MS, slotted, same, vsync).spacing <= most)
  )
    choose(reading, period, FRAME_MARGIN_MS, slotted, most, same, vsync)
  take(p, same, most, period, now)
}

/** The schedule `fit` taken at `now`, the whole spacing `most` where none holds within it — but
 *  one as tight as the schedule refused while its wait runs (`refuse`): the looser one in force
 *  kept. */
function take(p: FramePace, fit: Schedule, most: number, period: number, now: number) {
  if (!(fit.spacing <= most)) return wholeAt(p, most, period, now)
  if (now < p.retryAt && asTight(fit, p.refused) && !asTight(p, fit)) return
  set(p, fit.spacing, fit.late, now)
}

/** The whole spacing `w` at `now`, its images a refresh later — at the next frame's tick — where a
 *  frame begun on an idle device ends past the margin and the display's refresh its image is shown
 *  at, put on the canvas `w − 1` refreshes on (`framePaceLaw.ts` `shownBy`). */
function wholeAt(p: FramePace, w: number, period: number, now: number) {
  const { cpu, gpu } = p.reading
  set(p, w, p.slotted && cpu + gpu + FRAME_MARGIN_MS > (w - 1) * period + vsyncOf(p, period), now)
}

/** The schedule `spacing`, `late` in force from `now` (`changedAt` where it is another). */
function set(p: FramePace, spacing: number, late: boolean, now: number) {
  if (spacing !== p.spacing || late !== p.late) p.changedAt = now
  p.spacing = spacing
  p.late = late
}

/**
 * THE OPENING: a loop at every refresh, its frames' window short of the sample time — a page's
 * first seconds after its load, a pace back from a reset —, whose `OPENING_COSTS` costs read that
 * its work fits no refresh, takes at once the schedule they hold (`takeHeld`), where it ran on the
 * device's admission alone till the window filled: 20 ms at 120 Hz begun two, three and four
 * refreshes apart for two seconds, then every third. Never a faster schedule: from every refresh
 * alone. The window judges it once it spans the sample time, its frames late at every refresh
 * not its own (`lateSince`).
 */
function opening(p: FramePace, now: number, period: number) {
  if (p.spacing > 1 || p.late || p.costs.count < OPENING_COSTS) return
  takeHeld(p, period, now)
}

/** The schedule the pace's costs hold, taken at `now` where their work fits no refresh of `period`
 *  ms (`opening`, `framePace.ts` `refreshPace`). */
export function takeHeld(p: FramePace, period: number, now: number) {
  measure(p.costs, 0, p.reading)
  if (p.reading.work <= period) return
  const most = Math.min(slowest(period), p.bound)
  choose(p.reading, period, FRAME_MARGIN_MS, p.slotted, most, p.fit, vsyncOf(p, period))
  take(p, p.fit, most, period, now)
}

/**
 * THE REFUSAL: the schedule in force, its frames late past `LATE_SHARE` though the costs read that
 * it held — the reading misses some of the device's work, or something else held its frames: a
 * page's load, a busy main thread —, is refused at `now`, it and every schedule as tight
 * (`asTight`), for a wait: a window (`SAMPLE_MS`), so that it is tried again on a window of costs
 * read after it failed, never on those that failed it — at once where they fit it, its margin kept
 * (`within`) —; twice the last wait where a refusal still stands, the try failing again
 * (`LONGEST_WAIT` at most): 2, 4, 8 s… A schedule a passing load failed comes back a window on —
 * where it was refused for good, a cadence of three refreshes held 22 ms at four, a third of each
 * interval idle —; one that fails for good is tried ever more rarely, each try a fraction of a
 * second of late frames. Meanwhile the next looser schedule: the same cadence, its images a refresh
 * later, where the costs hold it with the margin — each image a whole refresh more, as many
 * images —, else the next whole cadence.
 */
function refuse(p: FramePace, now: number, period: number, most: number) {
  const { refused, reading } = p
  p.wait = refused.spacing > 0 ? Math.min(2 * p.wait, LONGEST_WAIT) : SAMPLE_MS
  refused.spacing = p.spacing
  refused.late = p.late
  p.refusedAt = reading.gpuMean
  p.retryAt = now + p.wait
  const vsync = vsyncOf(p, period),
    later = stay(p.spacing + 1, reading, period, FRAME_MARGIN_MS, p.slotted, p.same, vsync)
  if (!p.late && later.spacing === p.spacing) return set(p, p.spacing, true, now)
  wholeAt(p, Math.min(p.spacing + 1, most), period, now)
}

/** The refusal forgotten (`refused`) at a judgement at `now`, the costs' noise `noise` ms: they
 *  read lower than as it failed, past their noise — new evidence —; or a schedule as tight held a
 *  whole window since it was taken, its wait over — the try came good. A failure after it waits a
 *  window again. */
function spent(p: FramePace, now: number, noise: number) {
  const { refused } = p
  if (!refused.spacing) return
  if (
    p.reading.gpuMean + noise < p.refusedAt ||
    (now >= p.retryAt && now - p.changedAt >= SAMPLE_MS && asTight(p, refused))
  )
    forgetRefusal(p)
}

/** No schedule refused (`refused`). */
export function forgetRefusal(p: FramePace) {
  p.refused.spacing = 0
  p.refused.late = false
  p.refusedAt = Infinity
  p.retryAt = -Infinity
  p.wait = 0
}
