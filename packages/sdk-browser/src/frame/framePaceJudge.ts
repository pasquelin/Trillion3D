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
// - slower: more than `LATE_SHARE` of its frames late, to the schedule the frames since the first
//   late one hold where it is slower, else the next whole number of refreshes — what made them late
//   is not read, and the cadence that failed is refused on that reading (`refused`) —; the frames
//   are judged anew;
// - else, but a loop on time at every refresh, which the pace never slows on its costs alone: the
//   costs as filed no longer holding the schedule in force, they are read from the rise on — those
//   before the oldest at their high left out (`sinceRise`), which would read a cost that rose low
//   for two seconds —; then the delay (`turned`) and the schedule at it (`within`), judged again at
//   each frame, so a cost that rises is followed as its costs land and one that falls as the
//   costlier leave the window;
// - never past a pause apart (`slowest`): a few heavy images may ask any spacing, and frames drawn a
//   pause apart (`PAUSE_MS`) would never be judged again, the pace never coming back.
import { PAUSE_MS } from './refreshClock.ts'
import {
  clearRing,
  firstLate,
  firstSince,
  measure,
  raise,
  SAMPLE_MS,
  shift,
  sinceRise,
  spansSample,
  SURE,
  WORK,
  type Reading,
} from './framePaceWindow.ts'
import { carry, drifts, noiseOf, trendOf } from './framePaceTrend.ts'
import {
  better,
  choose,
  delayOf,
  EARLIER_GAIN,
  FRAME_MARGIN_MS,
  holds,
  stay,
  type Schedule,
} from './framePaceLaw.ts'
import type { FramePace } from './framePace.ts'

/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The longest spacing the pace takes, refreshes of `period` ms: whole, every interval it spaces
 *  under a pause (`PAUSE_MS`), so that every frame it spaces is judged and the pace comes back. */
export const slowest = (period: number) => Math.max(1, Math.floor((PAUSE_MS - 1e-6) / period))

/** The display's own refresh as the law reads it on a refresh of `period` ms (`framePaceLaw.ts`
 *  `shownBy`): the pace's `vsync` where shorter, else the refresh itself. */
export const vsyncOf = (p: FramePace, period: number) => (p.vsync < period ? p.vsync : period)

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`), at a
 *  frame begun at `now`, `gap` ms after the last. */
export function repace(p: FramePace, now: number, period: number, gap: number) {
  const { frames, costs, reading, fit } = p
  if (!costs.count || !spansSample(frames)) return
  const late = frames.sums[WORK],
    most = Math.max(p.spacing, slowest(period)),
    vsync = vsyncOf(p, period)
  trendOf(costs, p.trend)
  // A step down holds at its new level: it stirs no wait for costs that hold (`turned`).
  if (drifts(p.trend)) p.stirred = now
  if (late > LATE_SHARE * frames.count) {
    if (most === p.spacing) return
    measure(costs, firstSince(costs, firstLate(frames)), reading)
    // Slower, the frames are judged anew: those late at the faster pace would slow it again.
    clearRing(frames)
    choose(comingOf(p, now, period), period, FRAME_MARGIN_MS, p.slotted, most, fit, vsync)
    if (fit.spacing > p.spacing) return take(p, fit, most, period)
    // The costs still read that the cadence held: it is refused on that reading (`refused`), and
    // the next whole one taken — the cadence that held before it, never one slower.
    p.refused = p.spacing
    p.refusedAt = reading.gpuMean
    wholeAt(p, Math.min(p.spacing + 1, most), period)
    return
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
  // The costs read lower than as the refused cadence failed, past their noise: new evidence.
  if (reading.gpuMean + noise < p.refusedAt) p.refused = 0
  const coming = comingOf(p, now, period),
    to = turned(p, noise, period, most, late, now - p.stirred >= SAMPLE_MS),
    by = delayOf(p) - to,
    waits = by > 0 && p.spacing < 2 && gap < (by + 0.5) * period
  within(p, waits ? delayOf(p) : to, coming, noise, period, most, late)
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
 * THE DELAY: the refreshes each image is shown after its frame began, a state on the costs as filed
 * — never on the rise they carry (`comingOf`), which comes and goes with a few costs. Each delay
 * holds a band of costs: while it shows a cadence under its own number of refreshes, the schedule
 * in force kept with no margin (`upward`). The band's two edges are a margin apart and moved apart
 * again by the reading's noise, `noise` ms (`noiseOf`), so that a reading that crosses one of them
 * and back within its noise turns nothing: one turn a crossing. (Out of its reach, the schedule
 * leaves it at once: `within`.)
 *
 * - Past its upper edge (`upward`), never while a fall is read: to the later delay.
 * - Under an earlier delay's edge, with no frame of the window late, no rise read — a delay
 *   turned down on a rise would turn back as it goes on — and no step down (`stepped`), whose
 *   reading mixes both levels, the costlier still read high while they are in the window: the
 *   reading raised by its noise as the schedule at a delay is sized on it (`raise`: its high as
 *   filed), the margin kept, at the delay the law takes for it (`choose`) where it is earlier — and
 *   past no upper edge of its own. Where it shows no more images (`EARLIER_GAIN`), a refresh of
 *   latency its only gain, once the costs read neither a rise nor a fall for the sample time
 *   (`still`): a cost that drifts through such an edge and back would turn twice for no image. A
 *   cost that steps down turns once the costlier leave the window: 30 ms stepping to 5 at 120 Hz
 *   turns after the step, on a reading still 30 ms high.
 */
function turned(
  p: FramePace,
  noise: number,
  period: number,
  most: number,
  late: number,
  still: boolean,
) {
  const { reading, moved, fit, slotted } = p,
    delay = delayOf(p)
  if (upward(p, delay, noise, period, most)) return delayOf(fit)
  if (late > 0 || p.trend.slope > 0 || p.trend.stepped) return delay
  raise(reading, noise, false, moved)
  const vsync = vsyncOf(p, period),
    to = delayOf(choose(moved, period, FRAME_MARGIN_MS, slotted, most, fit, vsync))
  if (!(to < delay) || (!still && !(fit.spacing * EARLIER_GAIN <= p.spacing))) return delay
  return upward(p, to, noise, period, most) ? delay : to
}

/**
 * Whether `delay` is past its upper edge, for the reading lowered by its noise but where a rise is
 * read: no fall is read, the delay shows its whole refreshes or none — a refresh later, put on the
 * canvas at the next frame's tick, its images would be shown a refresh fewer apart —, and a later
 * delay shows `LATER_GAIN` more images (`better`), into `fit`. What the delay shows: the schedule in
 * force where it is the delay's and holds that reading with no margin — the band `within` keeps it
 * in —, else the least at the delay with the margin, as `within` sizes it. Never on a fall: where
 * the delay shows its whole refreshes, a later delay's least shrinks as the cost falls and passes
 * it. Nor on a step down (`stepped`), whose reading mixes both levels while it is in the window:
 * stepping from 24 to 16 at 120 Hz, its last costs read 16.2 with 24 high. A delay that no longer
 * holds the costs at all is left by its schedule (`within`).
 */
function upward(p: FramePace, delay: number, noise: number, period: number, most: number) {
  const { reading, moved, fit, same, slotted } = p,
    vsync = vsyncOf(p, period)
  if (p.trend.falls || p.trend.stepped) return false
  shift(reading, p.trend.slope > 0 ? 0 : -noise, moved)
  const shown =
    delay === delayOf(p) && holds(p, moved, period, slotted, vsync)
      ? p
      : stay(delay, moved, period, FRAME_MARGIN_MS, slotted, same, vsync)
  if (shown.spacing < delay) return false
  choose(moved, period, FRAME_MARGIN_MS, slotted, most, fit, vsync)
  return fit.spacing <= most && delayOf(fit) > delay && better(fit, shown)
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
) {
  const { same, slotted, reading } = p,
    vsync = vsyncOf(p, period),
    raised = raise(coming, noise, p.trend.slope > 0, p.moved),
    kept = delay === delayOf(p) && holds(p, raised, period, slotted, vsync)
  stay(delay, raised, period, FRAME_MARGIN_MS, slotted, same, vsync)
  if (kept) {
    if (late === 0 && better(same, p)) take(p, same, most, period)
    return
  }
  if (
    !(same.spacing <= most) &&
    !(stay(delay, reading, period, FRAME_MARGIN_MS, slotted, same, vsync).spacing <= most)
  )
    choose(reading, period, FRAME_MARGIN_MS, slotted, most, same, vsync)
  take(p, same, most, period)
}

/** The schedule `fit` taken, the whole spacing `most` where none holds within it — but a faster
 *  cadence of no more refreshes than the one refused (`refused`), the schedule in force kept. */
export function take(p: FramePace, fit: Schedule, most: number, period: number) {
  if (!(fit.spacing <= most)) return wholeAt(p, most, period)
  if (fit.spacing < p.spacing && fit.spacing <= p.refused) return
  p.spacing = fit.spacing
  p.late = fit.late
}

/** The whole spacing `w`, its images a refresh later — at the next frame's tick — where a frame
 *  begun on an idle device ends past the margin and the display's refresh its image is shown at,
 *  put on the canvas `w − 1` refreshes on (`framePaceLaw.ts` `shownBy`). */
function wholeAt(p: FramePace, w: number, period: number) {
  const { cpu, gpu } = p.reading
  p.spacing = w
  p.late = p.slotted && cpu + gpu + FRAME_MARGIN_MS > (w - 1) * period + vsyncOf(p, period)
}
