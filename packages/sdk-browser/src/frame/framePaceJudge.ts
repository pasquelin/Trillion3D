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
// - slower (`slow`): more than `LATE_SHARE` of its frames late since the schedule in force was
//   taken. Two of the late frames' costs read: to the schedule they hold where it gives each image
//   more time, else the schedule is refused (`refuse`) — what made them late is not read. Fewer
//   read, the late frames a run up to this one: to the schedule that holds what they showed
//   (`shown`), each begun as many refreshes after the last as its work took, at once, proven on
//   the two costs filed next (`proved`). The frames late at the schedule taken are those drawn
//   since (`lateSince`), and the window judges on at each frame — a rise its costs read after its
//   frames came late followed at once, where a window emptied at the slowing held every judgement
//   back for two seconds;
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
  atLeast,
  filedFrom,
  firstLate,
  gpuOf,
  lateRun,
  lateSince,
  leastGpu,
  measure,
  middleGap,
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
  shownBy,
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
/** The costs of its late frames a slowing reads them on, and those filed after a slowing taken on
 *  fewer that prove it (`slow`, `proved`): two — the window leaves one out as a spike
 *  (`framePaceWindow.ts` `robust`), so a schedule taken on one is turned back at the next frame. */
const PROOF_COSTS = 2
/** The longest wait of a refusal (`refuse`), ms: sixteen windows. A schedule that fails for good is
 *  tried again twice a minute at most, a fraction of a second of late frames each time. */
const LONGEST_WAIT = 16 * SAMPLE_MS
/** The longest spacing the pace takes, refreshes of `period` ms: whole, every interval it spaces
 *  under a pause (`PAUSE_MS`), so that every frame it spaces is judged and the pace comes back. */
const slowest = (period: number) => Math.max(1, Math.floor((PAUSE_MS - 1e-6) / period))
/** The most refreshes of `period` ms the pace may space its frames: a pause apart at most
 *  (`slowest`), and the cadence an automatic scale holds it to while it can go down (`bound`). */
export const mostSpacing = (p: FramePace, period: number) => Math.min(slowest(period), p.bound)

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`), at a
 *  frame begun at `now`, `gap` ms after the last. */
export function repace(p: FramePace, now: number, period: number, gap: number) {
  const { frames, costs, reading } = p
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
    if (most !== p.spacing) slow(p, now, period, most)
    return
  }
  measure(costs, 0, reading)
  if (p.proving >= PROOF_COSTS && proved(p, now, period)) return
  // A slowing not yet proven holds a tighter schedule back, as a late frame of the window does.
  const held = late + (p.proving >= 0 ? 1 : 0)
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
    to = turned(p, noise, period, most, held, now - p.stirred >= SAMPLE_MS),
    by = delayOf(p) - to,
    waits = by > 0 && p.spacing < 2 && gap < (by + 0.5) * period
  within(p, waits ? delayOf(p) : to, coming, noise, period, most, held, now)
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

/** The schedule `fit` taken at `now`, the whole spacing `most` where none holds within it (`lateAt`)
 *  — but one as tight as the schedule refused while its wait runs (`refuse`): the looser one in
 *  force kept. */
function take(p: FramePace, fit: Schedule, most: number, period: number, now: number) {
  if (!(fit.spacing <= most)) return set(p, most, lateAt(p, most, period), now)
  if (now < p.retryAt && asTight(fit, p.refused) && !asTight(p, fit)) return
  set(p, fit.spacing, fit.late, now)
}

/** Whether a cadence of `w` refreshes shows its images a refresh later — at the next frame's
 *  tick —: they go on the canvas at their slot, `w − 1` refreshes on (`framePaceLaw.ts`
 *  `shownBy`), and a frame begun on an idle device, its script and work as `r` reads them — the
 *  costs by default —, ends past the margin and the display's refresh its image is shown at. */
function lateAt(p: FramePace, w: number, period: number, r: Reading = p.reading) {
  return p.slotted && r.cpu + r.gpu + FRAME_MARGIN_MS > shownBy(w, period, vsyncOf(p, period))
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
  const most = mostSpacing(p, period)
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
 * second of late frames. Meanwhile the schedule the slowing takes (`slow`): the next looser one
 * (`looser`), or the one its late frames showed (`shown`).
 */
function refuse(p: FramePace, now: number) {
  const { refused } = p
  p.wait = refused.spacing > 0 ? Math.min(2 * p.wait, LONGEST_WAIT) : SAMPLE_MS
  refused.spacing = p.spacing
  refused.late = p.late
  p.refusedAt = p.reading.gpuMean
  p.retryAt = now + p.wait
}

/** The next looser schedule than the one in force, as the costs read it, into `FramePace.left`: the
 *  same cadence, its images a refresh later, where the costs hold it with the margin — each image a
 *  whole refresh more, as many images —, else the next whole cadence. */
function looser(p: FramePace, period: number, most: number) {
  const { left } = p,
    vsync = vsyncOf(p, period),
    later = stay(p.spacing + 1, p.reading, period, FRAME_MARGIN_MS, p.slotted, p.same, vsync),
    same = !p.late && later.spacing === p.spacing
  left.spacing = same ? p.spacing : Math.min(p.spacing + 1, most)
  left.late = same || lateAt(p, left.spacing, period)
}

/**
 * THE SLOWING, more than `LATE_SHARE` of the window's frames late at the schedule in force.
 *
 * Two costs of the late frames read — those filed since the first of them — judge alone: the
 * schedule they hold where it gives each image more time; where they still read that it held, it
 * is refused (`refuse`) for the next looser one (`looser`), a refresh at a time — the timer does
 * not read what makes the frames late, and the late frames bound that work from below only: 30 ms
 * and 3.6 the timer does not read at 90 Hz, begun four refreshes apart at every third, hold every
 * third a refresh later, 29.5 images a second, where every fourth shows 22.5.
 *
 * Fewer read — one cost moves no schedule, the window leaving it out at the next frame —: refused
 * for the next looser one too, or, the late frames a run up to this one (`lateRun` past the
 * share), for the schedule that holds what they showed (`shown`) where that is looser still. Left
 * to the next looser schedule alone, the frames of a step stayed late till their costs came and
 * turned the delay a second time — 37 ms stepping to 48.1 behind 2 ms of script at 120 Hz: each
 * image five on, six, then seven. Taken on its one cost read, the window left that cost out at the
 * next frame, a spike, and turned back, till two more turned it again — 20 ms stepping to 26 at
 * 90 Hz: each image two on, three, two, three. Such a slowing — past the next looser schedule, or
 * with one cost read — awaits its proof (`proved`), nothing tighter taken meanwhile, against the
 * schedule the costs alone would have left the pace at (`FramePace.left`): the next looser one;
 * with one cost read, the one it left, which the window holds again where that cost was a spike.
 */
function slow(p: FramePace, now: number, period: number, most: number) {
  const { frames, costs, reading, fit, left } = p,
    from = firstLate(frames, p.changedAt),
    own = filedFrom(costs, from),
    judged = own >= PROOF_COSTS,
    spacing = p.spacing,
    late = p.late
  if (judged) {
    measure(costs, costs.count - own, reading)
    const vsync = vsyncOf(p, period)
    choose(comingOf(p, now, period), period, FRAME_MARGIN_MS, p.slotted, most, fit, vsync)
    // The costs ask more time for each image: theirs. Else they still read that it held: refused.
    if (!asTight(fit, p)) return take(p, fit, most, period, now)
  } else {
    // One cost of the late frames read: the window whole, that cost read beside it (`shown`); none:
    // the newest cost alone, the level the costs stand at.
    measure(costs, own ? 0 : costs.count - 1, reading)
  }
  refuse(p, now)
  looser(p, period, most)
  const run = judged ? 0 : lateRun(frames),
    level = run > LATE_SHARE * frames.count,
    past = level && shown(p, period, most, run, own === 1),
    to = past ? fit : left
  set(p, to.spacing, to.late, now)
  if (!level || (!past && !own)) return
  p.proving = 0
  p.past = past
  if (!own) return
  left.spacing = spacing
  left.late = late
}

/**
 * WHAT THE LATE FRAMES SHOWED, the last `run` of them in a row: each began as many refreshes after
 * the last as its work took. `g` the middle of them (`middleGap`), the work before a late frame
 * ended past `g − 1` refreshes: its GPU time, that less the script's as read high. With one of
 * their costs read (`one`), the newest: that cost too, less what the costs' high reads over their
 * mean — of a level that sways, one cost is as likely its high as its low. The least schedule that
 * holds it with no margin, into `fit`: a bound on the work, not a reading of it — the whole
 * spacing `most` where none within it holds it, as the costs' own schedule is taken (`take`).
 * Whether that is past the next looser schedule (`FramePace.left`).
 */
function shown(p: FramePace, period: number, most: number, run: number, one: boolean) {
  const { reading, costs, fit } = p,
    ended = (Math.round(middleGap(p.frames, run)) - 1) * period,
    read = one ? gpuOf(costs, costs.count - 1) - (reading.gpu - reading.gpuMean) : 0,
    seen = atLeast(reading, Math.max(ended - reading.cpu, read), p.coming)
  choose(seen, period, 0, p.slotted, most, fit, vsyncOf(p, period))
  if (!(fit.spacing <= most)) {
    fit.spacing = most
    fit.late = lateAt(p, most, period, seen)
  }
  return !asTight(fit, p.left)
}

/**
 * THE PROOF of a slowing taken on what its late frames showed (`slow`), at the second cost filed
 * after it — of images drawn among the late frames, read back a frame or two on —, the window read
 * whole. Where it holds with the margin the schedule the slowing is proven against
 * (`FramePace.left`), the load passed — a page landing, a burst of a few images —: back to it, as
 * the costs alone left the pace. Else the costs read what made the frames late: the slowing
 * stands, and the schedule it left is refused no more — it failed on costs that rose, not though
 * they held. One that stands past the next looser schedule leaves out the costs before the rise
 * (`sinceRise`, from the lowest of those filed since): the schedule taken holds the costs already,
 * so nothing else reads them from the rise on, and two levels read as one spread raised the
 * reading past the cadence taken for the window's two seconds. Whether the pace went back.
 */
function proved(p: FramePace, now: number, period: number) {
  const { left, costs, reading } = p,
    own = p.proving
  p.proving = -Infinity
  if (holds(left, reading, period, p.slotted, vsyncOf(p, period), FRAME_MARGIN_MS)) {
    set(p, left.spacing, left.late, now)
    return true
  }
  forgetRefusal(p)
  if (p.past && sinceRise(costs, leastGpu(costs, own))) measure(costs, 0, reading)
  return false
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
