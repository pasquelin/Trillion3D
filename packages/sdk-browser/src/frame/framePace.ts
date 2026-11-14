import { PAUSE_MS } from './refreshClock.ts'
import {
  clearRing,
  clearUntimed,
  createEntry,
  createRing,
  createUntimed,
  errorOf,
  firstSinceLate,
  keepUntimed,
  measure,
  push,
  raise,
  SAMPLE_MS,
  shift,
  sinceRise,
  slide,
  spansSample,
  SURE,
  WORK,
  type Reading,
} from './framePaceWindow.ts'
import { carry, trendOf, type Trend } from './framePaceTrend.ts'
import { straddles } from './framePaceStraddle.ts'
import {
  better,
  choose,
  createLaw,
  delayOf,
  FRAME_MARGIN_MS,
  holds,
  PRESENT_MS,
  stay,
  type Law,
  type Schedule,
} from './framePaceLaw.ts'

/** A reading of nothing yet (`Reading`), one for each the pace keeps — and the device account's
 *  of a loop's own ring (`loop/interactiveFrame.ts` `ownCosts`). */
export const unread = (): Reading => ({
  work: 0,
  gpuMean: 0,
  gpu: 0,
  cpuMean: 0,
  cpu: 0,
  gpuAt: 0,
  gpuHighAt: 0,
  untimed: Number.NaN,
  between: Number.NaN,
})

/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** The longest spacing the pace takes, refreshes of the law's refresh: whole, every interval it
 *  spaces under a pause (`PAUSE_MS`), so that every frame it spaces is judged and the pace comes
 *  back. */
const slowest = (l: Law) => Math.max(1, Math.floor((PAUSE_MS - 1e-6) / l.period))
/** The images a second an earlier delay shows over the schedule in force for the pace to turn to it
 *  while the costs move (`turned`): 1 % more, as the rule judges two schedules at one delay; under
 *  it, a refresh of latency its gain, it waits for costs that hold. */
const EARLIER_GAIN = 1.01

/** A frame no script was read for (`paceFrame`). */
const NO_SCRIPT = { cpuMs: 0 }

/**
 * THE LOOP'S AUTOMATIC FRAME PACE: frames begun `spacing` refreshes apart, any real number from 1 —
 * the frames' cost and a margin over the refresh —, on the whole refreshes the display's ticks
 * fall on, spread as evenly as they allow: `floor` and `ceil` of the spacing in the evenest order
 * (each frame carries what its whole interval left of the spacing to the next, `ahead`; 2.25 is
 * 2, 2, 2, 3 in turn), as many images a second as the cost allows where a whole number of
 * refreshes past it showed fewer (a cost of 17.5 ms at 60 Hz: 54 a second, not 30). Each image
 * is shown a fixed number of refreshes after its frame began, its delay (`framePaceLaw.ts`): put
 * on the canvas `ceil(spacing) − 1` refreshes on (`presentsAfter`, `loop/slot.ts`
 * `presentAtSlot`) and shown at the next — or a refresh later (`late`) —, so it is shown after the
 * one before by the very refreshes its frame began after the one before — the time the world
 * stepped (`frameGrid.ts`): every image shows the world at the time it is displayed.
 *
 * WebGPU runs a device's work in the order it is submitted: an image put on the canvas after the
 * next frame's work is shown once that work ends. A spacing whose images go on the canvas
 * `ceil(spacing) − 1` refreshes on holds where every image's work ends within `ceil(spacing)`
 * refreshes of its frame's begin, its margin kept: the next frame begins while the last still runs
 * — two frames on the device, never three. Where that cannot be, each image is put on the canvas a
 * refresh later: at the next frame's tick at a whole spacing; at a fractional one, a frame begun
 * before the last image went on the canvas encodes at once and holds its submit till that present,
 * the next tick (`loop/slot.ts`), its CPU time spent while it waits — where the main view's image
 * is the only one the loop draws (`alone`). Never a second refresh: one frame holds at most. The
 * pace decides two things apart: the delay, on the costs as filed, turned only where they pass a
 * bound by their noise (`turned`); and the schedule at that delay, the least spacing that holds the
 * costs to come (`within`), kept while it holds them with no margin but its images' presents
 * (`holds`).
 *
 * Over the last `SAMPLE_MS` of drawn frames (`framePaceWindow.ts`): each frame's GPU time and the
 * CPU time of the engine's image — the two overlap, frame n+1 encoded while the GPU runs frame n
 * (`schedule/frameScheduler.ts`) —, read as one cost cannot move them (`measure`), and each frame
 * begun half a refresh or more past the interval in force, a late frame. The costs come a few
 * images apart and a few images late: where their GPU times rise, the slope they read carries them
 * to the last frame begun before the next is known (`comingOf`), the costs to come. Once the window
 * spans the sample time, at spacing `s`:
 *
 * - slower: more than `LATE_SHARE` of its frames late, to the schedule the frames since the first
 *   late one hold where it is slower, else the next whole number of refreshes — what made them late
 *   is not read; the frames are judged anew;
 * - else, but a loop on time at every refresh, which the pace never slows on its costs alone: the
 *   costs as filed no longer holding the schedule in force, they are read from the rise on — those
 *   before the oldest at their high left out (`sinceRise`), which would read a cost that rose low
 *   for two seconds —; then the delay (`turned`) and the schedule at it (`within`), judged again at
 *   each frame, so a cost that rises is followed as its costs land and one that falls as the
 *   costlier leave the window;
 * - never past a pause apart (`slowest`): a few heavy images may ask any spacing, and frames drawn a
 *   pause apart (`PAUSE_MS`) would never be judged again, the pace never coming back.
 *
 * An image the page does not see — withheld while the view loads (`../loop/firstImage.ts`) — paces
 * nothing: the window starts again at the first shown (`resetPace`). Without a GPU time there is
 * no cost to judge: the pace stays at every refresh. State in fields and typed arrays: a frame
 * makes no object, and its steps hand one another their fractional numbers in fields — the law's
 * (`law`), the frame's interval, the costs' error and noise, a reading's move, the entry a ring
 * takes —, never as arguments nor results, which a call the optimiser does not inline boxes.
 */
export function createFramePace() {
  return { ...paceSchedule(), ...paceReadings(), ...paceTicks() }
}

/** The schedule in force of a pace that has read nothing: every refresh, its images at their
 *  slot. */
function paceSchedule() {
  return {
    /** The refreshes between two frames' begins on average, by the frames' cost: 1 until they ask
     *  more. */
    spacing: 1,
    /** What the frames begun so far left of their spacing, refreshes, in [−½, ½): the next frame
     *  is begun the whole refreshes nearest the spacing and it after the last. More for one frame
     *  where a turn to an earlier delay waits for a frame begun far enough on (`repace`). */
    ahead: 0,
    /** Whether the loop's images go on the canvas at their slot (`presentsAfter`): no view is
     *  placed over the main canvas. Else each is shown as its work ends, and only a whole spacing
     *  shows them evenly. */
    slotted: true,
    /** Whether the main view's image is the only one the loop draws: no view drawn beside it, whose
     *  image would go to the device ahead of a frame that holds its submit (`late`). */
    alone: true,
    /** The refreshes the next frame begins after the last: the spacing's whole numbers in turn. */
    interval: 1,
    /** Whether the images go on the canvas a refresh later (`framePaceLaw.ts` `delayOf`). */
    late: false,
  }
}

/** A pace's window of drawn frames and what it read of their costs, empty. */
function paceReadings() {
  return {
    /** The window's drawn frames, 1 a late one; the window's frame costs. */
    frames: createRing(),
    costs: createRing(),
    /** The costs of a loop on time at every refresh, apart from the pace's, and what is read of
     *  them (`framePaceStraddle.ts`). */
    steady: createRing(),
    even: unread(),
    /** The device's own time between two chained images, the last read (`paceUntimed`); the work
     *  the session submits outside its images each frame, the last read (`paceBetween`). */
    untimed: createUntimed(),
    between: createUntimed(),
    /** The costs as `measure` last read them, ms, and those gaps' median (`untimed`); the rise
     *  they read (`trendOf`); the reading carried by it to the last frame begun before the next
     *  cost is known (`carry`). */
    reading: unread(),
    trend: { slope: 0, falls: false, every: 0 } as Trend,
    /** When the costs last read a rise or a fall, ms: a turn that only saves a refresh of latency
     *  waits for them to read neither for the sample time (`turned`). */
    stirred: -Infinity,
    /** Whether the schedule in force, with no margin, no longer holds the reading raised by the
     *  margin and its noise (`repace`): every image's cost is then timed (`timesEvery`). */
    dense: false,
    coming: unread(),
    /** The reading moved by its noise, either way (`turned`), then the costs to come raised by it
     *  (`within`). */
    moved: unread(),
    /** The schedule a reading holds (`choose`), and the least one holds at a delay (`stay`), filled
     *  in place. */
    fit: { spacing: 1, late: false } as Schedule,
    same: { spacing: 1, late: false } as Schedule,
  }
}

/** A pace's ticks, none read yet, and the fields its judgements hand one another. */
function paceTicks() {
  return {
    /** The last display frame the browser began, ms, and the time from the one before it
     *  (`paceTick`); NaN before two. */
    ticked: NaN,
    tickGap: NaN,
    /** What each judgement hands the law and its steps one another (`framePaceLaw.ts`): the
     *  refresh the last frame was drawn on (`paceFrame`), the most refreshes a schedule spans. */
    law: createLaw(),
    /** The last frame's interval from the one before, ms (`paceFrame`); the standard error of the
     *  costs' GPU mean and the noise read of it, ms (`errorOf`, `SURE`); the move a reading is
     *  shifted or raised by, ms (`shift`, `raise`); the entry a ring takes next (`push`). */
    gap: Number.NaN,
    error: Number.NaN,
    noise: Number.NaN,
    by: Number.NaN,
    entry: createEntry(),
  }
}

export type FramePace = ReturnType<typeof createFramePace>

/** Whether the pace judges its frames' costs: it paces, or a frame of its window came late. An
 *  image drawn so is one of its paced frames: its cost, read a few frames on, is the pace's
 *  (`paceCost`). */
export const paced = (p: FramePace) => p.spacing > 1 || p.late || p.frames.sums[WORK] > 0

/** Whether the pace wants its frames' cost: it paces, a frame of its window came late, or the loop
 *  drew at every refresh for the sample time — its images may end on either side of a refresh,
 *  which its costs alone show (`framePaceStraddle.ts`). A view held still draws none, and the GPU
 *  times no image for it. */
export const wantsCosts = (p: FramePace) => paced(p) || spansSample(p.frames)

/** Whether the pace wants every image's cost, not one in twelve: it spaces its frames at a schedule
 *  with less room over its reading than the margin and the reading's noise (`dense`) — a fraction
 *  whose chain spends its margin on its presents, a schedule kept in its band. A rise its costs
 *  would show half a second apart shows its images late before it is read: 37 ms at 120 Hz is
 *  4.56 refreshes at delay 5, the frame after a short interval 0.25 ms to spare. Or a loop timed
 *  on time at every refresh (`steady`) begins to pace: up to its first paced cost, as one that
 *  timed none times its first image at once — a step read no later than the timer's last sample
 *  allows. */
export const timesEvery = (p: FramePace) =>
  (p.dense && (p.spacing > 1 || p.late)) || (paced(p) && p.steady.count > 0)

/** The refreshes after its start the loop's image waits to be put on the canvas, 0 for with its own
 *  submit: `ceil(spacing) − 1`, the last refresh before the next frame can begin, so that each
 *  image is shown `ceil(spacing)` refreshes after its frame began whether its work ends a refresh
 *  before or within that refresh — the reference's pacer presents at the frame's start and its
 *  interval (`mPresentationTime`); `ceil(spacing)` where the images go a refresh later (`late`).
 *  The page's cap alone holds no image back. */
export const presentsAfter = (p: FramePace) => Math.ceil(p.spacing) - (p.late ? 0 : 1)

/** The refreshes the next frame is begun after the last (`interval`). */
const nextInterval = (p: FramePace) =>
  p.slotted ? Math.max(1, Math.floor(p.ahead + p.spacing + 0.5)) : Math.ceil(p.spacing)

/** The pace back at every refresh, nothing measured: a refresh measured the first time or on
 *  another display, another frame cap, a GPU timer gone silent, an image withheld from the page. */
export function resetPace(p: FramePace) {
  restart(p)
  clearRing(p.costs)
  clearUntimed(p.untimed)
  p.reading.untimed = Number.NaN
}

/** The pace on a measured refresh that took over from another measured one, of `period` ms — the
 *  display's rate changed, or the refreshes the browser gives (`cadence.ts` `resetFrameCap`): the
 *  frames judged anew from none, the costs kept — the device's, whatever the refresh —, and where
 *  their work fits no refresh the schedule they hold at it taken at once, the loop followed as the
 *  refresh is measured rather than a window of frames later. */
export function refreshPace(p: FramePace, period: number) {
  const l = p.law
  restart(p)
  if (!p.costs.count) return
  measured(p, 0)
  if (p.reading.work <= period) return
  l.period = period
  l.most = slowest(l)
  choose(p.reading, l, FRAME_MARGIN_MS, p.slotted, p.slotted && p.alone, p.fit)
  take(p, p.fit)
  p.interval = nextInterval(p)
}

/** The schedule back at every refresh and the frames' window emptied (`resetPace`, `refreshPace`). */
function restart(p: FramePace) {
  p.spacing = p.interval = 1
  p.ahead = 0
  p.late = false
  p.trend.slope = p.trend.every = 0
  p.trend.falls = false
  p.stirred = -Infinity
  p.dense = false
  clearRing(p.frames)
  clearRing(p.steady)
}

/** Whether the loop's images go on the canvas at their slot and whether the main view's is the only
 *  image it draws, read at each tick (`slotted`, `alone`): a spacing that held its frames' submits
 *  without both goes to the whole refreshes above it, its images still a refresh later — the
 *  same delay, its present on the next frame's tick, no submit held. */
export function slotPace(p: FramePace, slotted: boolean, alone: boolean) {
  if (p.slotted === slotted && p.alone === alone) return
  p.slotted = slotted
  p.alone = alone
  p.ahead = 0
  if (p.late && !(slotted && alone)) p.spacing = Math.ceil(p.spacing)
  p.interval = nextInterval(p)
}

/** The cost of a frame, filed at the time the last frame was drawn (`clock.drawnAt`, ms): its GPU
 *  busy time `gpuMs` and the CPU time of the engine's image (`script.cpuMs`), read where they lie —
 *  a cost passes no number —; whether that image was drawn as one of the pace's paced frames
 *  (`paced` as it was drawn, the pace's state now where none says). */
export function paceCost(
  p: FramePace,
  clock: { drawnAt: number },
  gpuMs: number,
  script: { cpuMs: number },
  drawnPaced = paced(p),
) {
  const e = p.entry
  e.at = clock.drawnAt
  // Before the first frame drawn there is no time to file it at.
  if (!Number.isFinite(e.at)) return
  e.gpu = gpuMs
  e.cpu = script.cpuMs
  e.work = Math.max(e.gpu, e.cpu)
  // A loop on time at every refresh files its own apart, even read once its successor came late:
  // the pace's costs stay its paced frames' — one heavy image that began the pace is never one of
  // its first, read alone. Their first ends the loop's sample on time.
  const ring = drawnPaced ? p.costs : p.steady
  if (drawnPaced) clearRing(p.steady)
  push(ring, e)
  slide(ring)
}

/** The device's own time between two chained images, `ms` (the GPU timer's `untimedMs`): what a
 *  whole spacing's give is weighed on once enough are read (`framePaceWindow.ts` `keepUntimed`,
 *  `framePaceLaw.ts` `wholeHolds`). */
export function paceUntimed(p: FramePace, ms: number) {
  if (!(ms >= 0)) return
  keepUntimed(p.untimed, ms, p.reading)
  p.reading.untimed = p.untimed.median
}

/** The work the session submitted outside its images over a frame, `ms` (the timer of that work's
 *  round, `diagnostic/time/gpu/outside.ts`, run at the engine's cadence whether a reader is open or
 *  not), kept with the last read (`keepUntimed`): the device runs it each frame beside the image
 *  whatever the scale, so a whole spacing is weighed on it too (`framePaceLaw.ts` `readBeside`).
 *  Never dropped with the costs nor the pace: the work is the session's, not the image's. */
export function paceBetween(p: FramePace, ms: number) {
  if (!(ms >= 0)) return
  keepUntimed(p.between, ms, p.reading)
  p.reading.between = p.between.median
}

/**
 * @internal The gaps kept belong to the work they were read beside: kept whatever their age while it stands,
 * so the schedule they refused, which chains no image and reads none, never comes back for them
 * alone; dropped at once where the work's GPU mean moved past that reading's spread — its high less
 * its mean, an image's present at least —, either way: a scene twice as heavy, another render
 * scale, a quality step. Their median is then unread (the law as before it was read) until five
 * gaps of the new work are, which a schedule that chains images reads at once and one that does not
 * needs not.
 */
export function renewUntimed(p: FramePace) {
  const { untimed, reading } = p
  const spread = Math.max(untimed.spread, PRESENT_MS)
  if (!untimed.count || Math.abs(reading.gpuMean - untimed.gpuMean) <= spread) return
  clearUntimed(untimed)
  reading.untimed = Number.NaN
}

/** The costs read from the `k`-th on (`measure`), the gaps kept renewed by them (`renewUntimed`). */
function measured(p: FramePace, k: number) {
  measure(p.costs, k, p.reading)
  renewUntimed(p)
}

/** A display frame the browser began at `now`, the loop drawing it or not (`interactiveFrame.ts`):
 *  the time since the one before it, which tells a refresh the browser gave from one it did not. */
export function paceTick(p: FramePace, now: number) {
  if (now > p.ticked) p.tickGap = now - p.ticked
  if (!(now <= p.ticked)) p.ticked = now
}

/** A frame drawn at `now`, `clock.gap` ms after the last on a display refreshing every
 *  `clock.display` ms, the loop drawing on every `spans`-th refresh at most (the pace's interval, or
 *  the page's frame cap): late when it began half a refresh or more past them — but where the
 *  browser did not give the refresh before it (`paceTick`) while the last frame's script,
 *  `script.cpuMs`, was done: a browser that gives every other refresh (a battery saver's 30 a
 *  second) makes no frame late, a script that outlasts a refresh does. Begun at the pace's own
 *  interval, it carries what that left of the spacing to the next; else (late, capped) the spread
 *  starts again. A gap of a pause (`PAUSE_MS`) is no frame; one past the sample time starts the
 *  window again: the frames before it, older than any it spans, would judge the first frames back
 *  alone — a hidden page's last before it, its pace slowed at its return and turned back once its
 *  window filled. Then the pace is judged again, and a loop on time at every refresh whose images
 *  straddle it is shown a refresh later (`straddles`). The clock's numbers read where they lie,
 *  into the pace's fields: a frame passes no fraction. */
export function paceFrame(
  p: FramePace,
  now: number,
  clock: { gap: number; display: number },
  spans: number,
  script: { cpuMs: number } = NO_SCRIPT,
) {
  const { frames, entry: e, law: l } = p
  p.gap = clock.gap
  l.period = clock.display
  const { gap } = p,
    { period } = l
  if (gap >= SAMPLE_MS) clearRing(frames)
  if (!(gap > 0 && gap < PAUSE_MS)) return
  const withheld = p.tickGap >= 1.5 * period && script.cpuMs <= gap - period
  e.at = now
  e.work = !withheld && gap >= (spans + 0.5) * period ? 1 : 0
  e.gpu = e.cpu = 0
  push(frames, e)
  slide(frames)
  const own = p.slotted && Math.abs(gap - p.interval * period) < 0.5 * period
  p.ahead = own ? p.ahead + p.spacing - p.interval : 0
  repace(p, now)
  if (!paced(p)) straddles(p)
  p.interval = nextInterval(p)
}

/** The pace judged on a window that spans the sample time and holds a cost (`createFramePace`), at a
 *  frame begun at `now`, `p.gap` ms after the last, on the law's refresh. */
function repace(p: FramePace, now: number) {
  const { frames, costs, reading, fit, law: l } = p
  if (!costs.count || !spansSample(frames)) return
  // The frames late, a count: a whole number, which a call passes unboxed.
  const late = frames.sums[WORK] | 0,
    held = p.slotted && p.alone
  l.most = Math.max(p.spacing, slowest(l))
  trendOf(costs, p.trend)
  if (p.trend.slope > 0 || p.trend.falls) p.stirred = now
  if (late > LATE_SHARE * frames.count) {
    if (l.most === p.spacing) return
    measured(p, firstSinceLate(costs, frames))
    // Slower, the frames are judged anew: those late at the faster pace would slow it again.
    clearRing(frames)
    choose(comingOf(p), l, FRAME_MARGIN_MS, p.slotted, held, fit)
    if (fit.spacing > p.spacing) take(p, fit)
    else {
      p.spacing = Math.min(Math.floor(p.spacing) + 1, l.most)
      wholeAt(p)
    }
    return
  }
  measured(p, 0)
  // A loop on time at every refresh is never slowed on its costs alone, nor turned at every
  // refresh: its images keep the delay their work gives them. Nor where a frame of its window came
  // late while its work fits a refresh: one spike moves nothing — slowed on the costs it then
  // times, the margin would keep it off every refresh once the spike left the window.
  if (p.spacing === 1 && !p.late && (late === 0 || reading.work <= l.period)) return
  // The costs as filed no longer holding the schedule in force, they are read from the rise on:
  // those before it would read the new cost low (`sinceRise`).
  if (!holds(p, reading, l, p.slotted, held) && sinceRise(costs, reading)) measured(p, 0)
  errorOf(costs, p)
  p.noise = SURE * p.error
  const coming = comingOf(p),
    to = turned(p, held, late, now - p.stirred >= SAMPLE_MS),
    by = delayOf(p) - to,
    waits = by > 0 && p.spacing < 2 && p.gap < (by + 0.5) * l.period
  within(p, waits ? delayOf(p) : to, coming, held, late)
  // Under two refreshes the frames are begun a refresh apart: one begun within the refreshes an
  // earlier delay saves of the last would put its image on the canvas at the last one's tick or
  // before it, that one never seen, so the turn waits for the next frame, begun that many refreshes
  // and one after this one, where it is judged again. A slower schedule turns down after a fall of
  // several refreshes, at once: the frame it would wait for would be as far apart as the delay it
  // leaves, a pause at the slowest, which the pace never spaces.
  if (waits) p.ahead = Math.max(p.ahead, by + 1 - p.spacing)
  // The schedule taken, with no margin, against the reading raised by the margin and its noise: a
  // rise filed one image in twelve would take that room before it is read (`timesEvery`).
  p.by = FRAME_MARGIN_MS + p.noise
  p.dense = !holds(p, shift(reading, p, p.moved), l, p.slotted, held)
}

/** The reading carried by the rise the costs read to the last frame begun before the next cost is
 *  known, the time a frame's cost is filed after its begin its delay at the soonest (`carry`). */
function comingOf(p: FramePace) {
  return carry(p.costs, p.reading, p.trend, delayOf(p), p.law, p.coming)
}

/**
 * THE DELAY: the refreshes each image is shown after its frame began, a state on the costs as filed
 * — never on the rise they carry (`comingOf`), which comes and goes with a few costs. Each delay
 * holds a band of costs: while it shows a schedule under its own number of refreshes, the schedule
 * in force kept with no margin (`upward`). The images a second of the schedules choose the schedule
 * within a delay, never the delay but past its band: two delays' least spacings climb the cost in
 * steps that interleave, so that their counts cross both ways within a millisecond of a cost that
 * drifts. The band's two edges are a margin apart and moved apart again by the reading's noise,
 * `p.noise` ms (`errorOf`), so that a reading that crosses one of them and back within its noise
 * turns nothing: one turn a crossing. (Out of its reach, the schedule leaves it at once: `within`.)
 *
 * - Past its upper edge (`upward`), never while a fall is read: to the later delay.
 * - Under an earlier delay's edge, with no frame of the window late and no rise read — a delay
 *   turned down on a rise would turn back as it goes on: the reading raised by its noise as the
 *   schedule at a delay is sized on it (`raise`: its high as filed), the margin kept, at the delay
 *   the law takes for it (`choose`) where it is earlier — and past no upper edge of its own. Where
 *   it shows under `EARLIER_GAIN` more images than the schedule in force, a refresh of latency its
 *   only gain, once the costs read neither a rise nor a fall for the sample time (`still`): a cost
 *   that drifts through such an edge and back would turn twice for no image — 25 ms behind 2 ms of
 *   script at 60 Hz drifting ±20 % turned from 1.322 at delay 3 to 1.333 at delay 2 at its trough,
 *   and back as it rose; 20 ms behind 6 ms from 1.081 at delay 3 to 1.079 at delay 2 as it fell. A
 *   cost that steps down reads no fall (`trendOf`): it turns once the costlier leave the window.
 *   While they move, the earlier schedule is weighed as showing no more images than the least a
 *   fraction spans with the margin (`Law.least`, as `choose` leaves it): a whole spacing held under
 *   it on what its frames give back alone (`framePaceLaw.ts` `wholeHolds`) is a gain for costs
 *   that hold — a cost that moves leaves it within its sway, and the delay's band past it holds the
 *   fractions that least sizes, an image a refresh apart or fewer images: 24 ± 0.3 ms at 120 Hz
 *   turned from 3.03 at delay 5 to whole 3 at delay 4, then to a held fraction under 3 at its
 *   troughs; 20 ms ± 20 % behind 6 ms at 60 Hz to every refresh at delay 2 near 16 ms, then 1.5
 *   refreshes at 20 where delay 3 shows 1.26.
 */
function turned(p: FramePace, held: boolean, late: number, still: boolean) {
  const { reading, moved, fit, slotted, law: l } = p,
    delay = delayOf(p)
  if (upward(p, delay, held)) return delayOf(fit)
  if (late > 0 || p.trend.slope > 0) return delay
  p.by = p.noise
  raise(reading, p, false, moved)
  const to = delayOf(choose(moved, l, FRAME_MARGIN_MS, slotted, held, fit)),
    shows = Math.max(fit.spacing, l.least)
  if (!(to < delay) || (!still && !(shows * EARLIER_GAIN <= p.spacing))) return delay
  return upward(p, to, held) ? delay : to
}

/**
 * Whether `delay` is past its upper edge, for the reading lowered by its noise but where a rise is
 * read: no fall is read, the schedule the delay shows is its whole refreshes or none, and a later
 * delay shows `LATER_GAIN` more images (`better`), into `fit`. What the delay shows: the schedule in
 * force where it is the delay's and holds that reading with no margin — the band `within` keeps it
 * in —, else the least at the delay with the margin, as `within` sizes it. A delay that still holds
 * a fraction of its refreshes with no margin, but shows its whole refreshes, is so past its edge:
 * 9.1 ms behind 2 ms of script at 144 Hz fits 1.5 refreshes at delay 2 with 0.6 ms to spare, shows
 * whole 2, and delay 3 shows 1.45. Never on a fall: where the delay shows its whole refreshes, a
 * later delay's least shrinks as the cost falls and passes it — 24 ms at 120 Hz is whole 3 at delay
 * 3 to the bit, and at 23.8 ms delay 4's held 2.91 shows 3 % more. A delay that no longer holds the
 * costs at all is left by its schedule (`within`).
 */
function upward(p: FramePace, delay: number, held: boolean) {
  const { reading, moved, fit, same, slotted, law: l } = p
  if (p.trend.falls) return false
  p.by = p.trend.slope > 0 ? 0 : -p.noise
  shift(reading, p, moved)
  const shown =
    delay === delayOf(p) && holds(p, moved, l, slotted, held)
      ? p
      : stay(delay, moved, l, FRAME_MARGIN_MS, slotted, held, same)
  if (shown.spacing < delay) return false
  choose(moved, l, FRAME_MARGIN_MS, slotted, held, fit)
  return fit.spacing <= l.most && delayOf(fit) > delay && better(fit, shown)
}

/** Whether `schedule` spans a fraction of refreshes: neither whole nor none (Infinity). */
const fractional = (schedule: Schedule) => schedule.spacing % 1 > 0

/**
 * THE SCHEDULE AT `delay`, sized on the costs to come raised by the reading's noise, `p.noise` ms
 * (`raise`), so that a cost a little over its reading shows no image late at a delay that stays —
 * their high raised only where they rise: a cost that reads none is spaced by its spread as filed.
 * The least that holds them with the margin (`stay`), or the costs as filed where the delay cannot
 * hold those; where it holds neither, out of its reach, the schedule `choose` takes for the costs as
 * filed, its delay with it. The schedule in force is kept while the delay stays and it holds them
 * with no margin — the band that keeps a cost swaying within it from moving the spacing —, but for
 * a least that shows more images with no frame of the window late; else the least is taken, at each
 * judgement.
 *
 * The noise never costs the delay its fraction: where the costs to come hold one at it with the
 * margin and only their noise passes its far edge — the frame after a short interval ending past
 * its slot —, that fraction is the least at the delay (`spared`), with no frame of the window late,
 * rather than the whole spacing, while the delay waits within its band for the reading to turn it
 * (`turned`): a cost that drifts up to an edge it never passes shows every image it allows.
 */
function within(p: FramePace, delay: number, coming: Reading, held: boolean, late: number) {
  const { same, fit, slotted, reading, law: l } = p
  p.by = p.noise
  const raised = raise(coming, p, p.trend.slope > 0, p.moved),
    kept = delay === delayOf(p) && holds(p, raised, l, slotted, held)
  stay(delay, raised, l, FRAME_MARGIN_MS, slotted, held, same)
  const spared =
      late === 0 &&
      !fractional(same) &&
      fractional(stay(delay, coming, l, FRAME_MARGIN_MS, slotted, held, fit)),
    least = spared ? fit : same
  if (kept) {
    if (late === 0 && better(least, p)) take(p, least)
    return
  }
  if (spared) return take(p, fit)
  if (
    !(same.spacing <= l.most) &&
    !(stay(delay, reading, l, FRAME_MARGIN_MS, slotted, held, same).spacing <= l.most)
  )
    choose(reading, l, FRAME_MARGIN_MS, slotted, held, same)
  take(p, same)
}

/** The schedule `fit` taken, the whole spacing `law.most` where none holds within it. */
function take(p: FramePace, fit: Schedule) {
  if (!(fit.spacing <= p.law.most)) {
    p.spacing = p.law.most
    return wholeAt(p)
  }
  p.spacing = fit.spacing
  p.late = fit.late
}

/** The whole spacing in force (`p.spacing`), its images a refresh later — at the next frame's tick —
 *  where a frame begun on an idle device ends past its refreshes and the margin. */
function wholeAt(p: FramePace) {
  const { cpu, gpu } = p.reading
  p.late = p.slotted && cpu + gpu + FRAME_MARGIN_MS > p.spacing * p.law.period
}

/**
 * The pace spaced `least` refreshes apart at the least — the render scale's aim
 * (`scale/scaleAim.ts`), which begins the frames that many apart whatever the pace —, after its
 * frame is judged (`paceFrame`), on the refresh that frame was drawn on: a schedule under it takes
 * that whole spacing (`wholeAt`), its images a refresh later where a frame begun on an idle device
 * ends past it and the margin. The aim fits each image to its interval, so its work ends about a
 * vsync: the images go on the canvas at their slot, each shown at one delay, never as its work ends
 * a refresh before or after it. A pace on time at every refresh would never leave it, its frames
 * never late at the aim's spacing.
 */
export function paceAtLeast(p: FramePace, least: number) {
  if (!(p.spacing < least)) return
  p.ahead = 0
  p.spacing = least
  wholeAt(p)
  p.interval = nextInterval(p)
}

/** The main images the flight keeps the due of: past the two the loop admits, the held one and an
 *  explicit render. */
const FLIGHT = 4

/**
 * THE MAIN IMAGES ON THE DEVICE (`loop/slot.ts` `sendImage`, `loop/interactiveFrame.ts`): when each
 * main image the device took is due on the display — its frame's tick and its delay
 * (`presentsAfter` + 1 refreshes), NaN for one no tick began (an explicit render) or the pace does
 * not space —, the last
 * `FLIGHT` in the order sent. The device answers them in that order, so the `n` it still runs
 * (`gpuFramesInFlight`) are the newest `n`. State in fields and a typed array: a frame makes no
 * object.
 */
export function createFlight() {
  return {
    /** The tick the main frame drawn now began at, ms; NaN once its image is sent, or none began. */
    begun: NaN,
    /** The due of the image whose frame holds its submit (`loop/slot.ts` `sendImage`). */
    held: NaN,
    /** The dues of the last `FLIGHT` images sent, the `sent`-th next. */
    dues: new Float64Array(FLIGHT),
    sent: 0,
    /** The tick the loop began to wait for the device at (`loop/interactiveFrame.ts`); NaN while it
     *  waits for none. */
    waits: NaN,
  }
}

type Flight = ReturnType<typeof createFlight>

/** A main image the device took, due on the display at `due` ms. */
export function flightSent(f: Flight, due: number) {
  f.dues[f.sent % FLIGHT] = due
  f.sent++
}

/** Whether the oldest of the `inFlight` main images the device still runs is a refresh of `period`
 *  ms or more past the vsync it was due at, at the tick `at`: shown late whatever comes, and every
 *  frame begun behind it with it. A refresh, not the vsync itself: the device answers some time
 *  after its work ends, and an image on time whose answer comes under a refresh late is never taken
 *  for a late one. */
export function overdue(f: Flight, inFlight: number, at: number, period: number) {
  const n = Math.min(inFlight, f.sent, FLIGHT)
  return n > 0 && at >= f.dues[(f.sent - n) % FLIGHT] + 0.5 * period
}
