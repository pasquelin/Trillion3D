import { PAUSE_MS } from './refreshClock.ts'
import {
  carry,
  clearRing,
  createRing,
  firstLate,
  firstSince,
  measure,
  push,
  sinceRise,
  slide,
  spansSample,
  trendOf,
  WORK,
  type Reading,
  type Trend,
} from './framePaceWindow.ts'
import {
  better,
  choose,
  delayOf,
  FRAME_MARGIN_MS,
  holds,
  stay,
  type Schedule,
} from './framePaceLaw.ts'

/** The share of the window's frames shown late past which the pace slows (`FRAME_DROP_THRESHOLD`). */
const LATE_SHARE = 0.1
/** How long the window must hold a better schedule before the pace takes it, ms: a fall is followed
 *  within the window and this, 2.5 s, and a reading that moves back within it — a drifting cost
 *  swaying about a bound, a costly frame leaving the window — turns nothing. A slower schedule, the
 *  one in force no longer holding, is taken at once. */
const DWELL_MS = 500
/** The longest spacing the pace takes, refreshes of `period` ms: whole, every interval it spaces
 *  under a pause (`PAUSE_MS`), so that every frame it spaces is judged and the pace comes back. */
const slowest = (period: number) => Math.max(1, Math.floor((PAUSE_MS - 1e-6) / period))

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
 * pace takes the least spacing that holds, a later delay only where it saves a margin
 * (`choose`), and keeps it while it holds with no margin but its images' presents (`holds`): the
 * delay turns only through that band, never to and fro at a crossing (`better`).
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
 * - slower: the schedule in force no longer holding its costs to come, to the one they hold — but a
 *   loop on time at every refresh, which the pace never slows on its costs alone —, read from the
 *   rise on: the costs before the oldest at their high left out (`sinceRise`), which would read a
 *   cost that rose low for two seconds, a schedule taken on them too short for it and its images
 *   late. The least that holds at the delay in force, another delay only where it is better
 *   (`rise`);
 * - never past a pause apart (`slowest`): a few heavy images may ask any spacing, and frames drawn a
 *   pause apart (`PAUSE_MS`) would never be judged again, the pace never coming back;
 * - faster: no frame late and a better schedule holding the window (`better`), and the costs to
 *   come with no margin, for `DWELL_MS` — another delay's where it is better than the one in force,
 *   else the least at its delay (`faster`) — judged again at each frame, so a cost that falls is
 *   followed as it leaves the window. Each delay is turned to only where it is better, so a cost
 *   drifting across the edge of a later delay, where an earlier one shows a little fewer images,
 *   keeps the delay it has.
 *
 * An image the page does not see — withheld while the view loads (`../loop/firstImage.ts`) — paces
 * nothing: the window starts again at the first shown (`resetPace`). Without a GPU time there is
 * no cost to judge: the pace stays at every refresh. State in fields and typed arrays: a frame
 * makes no object.
 */
export function createFramePace() {
  return {
    /** The refreshes between two frames' begins on average, by the frames' cost: 1 until they ask
     *  more. */
    spacing: 1,
    /** What the frames begun so far left of their spacing, refreshes, in [−½, ½): the next frame
     *  is begun the whole refreshes nearest the spacing and it after the last. */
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
    /** The window's drawn frames, 1 a late one; the window's frame costs. */
    frames: createRing(),
    costs: createRing(),
    /** The costs as `measure` last read them, ms; the rise they read (`trendOf`); the reading
     *  carried by it to the last frame begun before the next cost is known (`carry`). */
    reading: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    trend: { slope: 0, every: 0 } as Trend,
    coming: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    /** The schedule the reading holds (`choose`), and the least it holds at the delay in force
     *  (`stay`), filled in place. */
    fit: { spacing: 1, late: false } as Schedule,
    same: { spacing: 1, late: false } as Schedule,
    /** Since when, ms, the window has held a better schedule than the one in force, and at which
     *  delay (`DWELL_MS`); NaN while it holds none. */
    betterSince: NaN,
    betterAt: 0,
    /** The last display frame the browser began, ms, and the time from the one before it
     *  (`paceTick`); NaN before two. */
    ticked: NaN,
    tickGap: NaN,
  }
}

export type FramePace = ReturnType<typeof createFramePace>

/** Whether the pace wants its frames' cost: it paces, or a frame of its window came late. A loop
 *  on time at every refresh needs none, and the GPU times no image for it. */
export const wantsCosts = (p: FramePace) => p.spacing > 1 || p.late || p.frames.sums[WORK] > 0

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

/** The pace back at every refresh, nothing measured: another display, another frame cap, a GPU
 *  timer gone silent, an image withheld from the page. */
export function resetPace(p: FramePace) {
  p.spacing = p.interval = 1
  p.ahead = 0
  p.late = false
  p.betterSince = Number.NaN
  p.trend.slope = p.trend.every = 0
  clearRing(p.frames)
  clearRing(p.costs)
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

/** The cost of a frame read at `now`, ms: its GPU busy time and the CPU time of the engine's image. */
export function paceCost(p: FramePace, now: number, gpuMs: number, cpuMs: number) {
  // Before the first frame drawn there is no time to file it at.
  if (!Number.isFinite(now)) return
  push(p.costs, now, Math.max(gpuMs, cpuMs), gpuMs, cpuMs)
  slide(p.costs, now)
}

/** A display frame the browser began at `now`, the loop drawing it or not (`interactiveFrame.ts`):
 *  the time since the one before it, which tells a refresh the browser gave from one it did not. */
export function paceTick(p: FramePace, now: number) {
  if (now > p.ticked) p.tickGap = now - p.ticked
  if (!(now <= p.ticked)) p.ticked = now
}

/** A frame drawn at `now`, `gap` ms after the last on a display refreshing every `period` ms, the
 *  loop drawing on every `spans`-th refresh at most (the pace's interval, or the page's frame cap):
 *  late when it began half a refresh or more past them — but where the browser did not give the
 *  refresh before it (`paceTick`) while the last frame's script, `cpu` ms, was done: a browser that
 *  gives every other refresh (a battery saver's 30 a second) makes no frame late, a script that
 *  outlasts a refresh does. Begun at the pace's own interval, it carries what that left of the
 *  spacing to the next; else (late, capped) the spread starts again. A gap of a pause (`PAUSE_MS`)
 *  is no frame. Then the pace is judged again. */
export function paceFrame(
  p: FramePace,
  now: number,
  gap: number,
  period: number,
  spans: number,
  cpu = 0,
) {
  if (!(gap > 0 && gap < PAUSE_MS)) return
  const withheld = p.tickGap >= 1.5 * period && cpu <= gap - period
  push(p.frames, now, !withheld && gap >= (spans + 0.5) * period ? 1 : 0)
  slide(p.frames, now)
  const own = p.slotted && Math.abs(gap - p.interval * period) < 0.5 * period
  p.ahead = own ? p.ahead + p.spacing - p.interval : 0
  repace(p, now, period)
  p.interval = nextInterval(p)
}

/** The pace judged at `now` on a window that spans the sample time and holds a cost
 *  (`createFramePace`). */
function repace(p: FramePace, now: number, period: number) {
  const { frames, costs, reading, fit } = p
  if (!costs.count || !spansSample(frames)) return
  const late = frames.sums[WORK],
    most = Math.max(p.spacing, slowest(period)),
    held = p.slotted && p.alone
  trendOf(costs, p.trend)
  if (late > LATE_SHARE * frames.count) {
    if (most === p.spacing) return
    measure(costs, firstSince(costs, firstLate(frames)), reading)
    // Slower, the frames are judged anew: those late at the faster pace would slow it again.
    clearRing(frames)
    choose(comingOf(p, period), period, FRAME_MARGIN_MS, p.slotted, held, most, fit)
    if (fit.spacing > p.spacing) take(p, fit, most, period)
    else wholeAt(p, Math.min(Math.floor(p.spacing) + 1, most), period)
    return
  }
  measure(costs, 0, reading)
  choose(reading, period, FRAME_MARGIN_MS, p.slotted, held, most, fit)
  if (!holds(p, comingOf(p, period), period, p.slotted, held)) {
    p.betterSince = Number.NaN
    // A loop on time at every refresh is never slowed on its costs alone, nor turned at every
    // refresh: its images keep the delay their work gives them, one spike moving nothing.
    if (p.spacing === 1 && !p.late && (late === 0 || fit.spacing <= 1)) return
    rise(p, period, held, most)
  } else if (late > 0) p.betterSince = Number.NaN
  else faster(p, now, period, held, most)
}

/** The reading carried by the rise the costs read to the last frame begun before the next cost is
 *  known, the time a frame's cost is filed after its begin its delay at the soonest (`carry`). */
function comingOf(p: FramePace, period: number) {
  return carry(p.costs, p.reading, p.trend, delayOf(p) * period, p.coming)
}

/** The schedule in force no longer holding its costs to come: they are read from the rise on — the
 *  costs before it would read the new cost low, and the schedule taken on them would not hold it,
 *  its images late till the window forgot them (`sinceRise`) —, carried by the rise read before
 *  (`comingOf`), and the least that holds them at the delay in force is taken, another delay's only
 *  where it is better (`better`) and the costs as filed no longer hold the schedule in force: the
 *  rise they carry sizes a schedule, never turns the delay alone — a slope read from a few costs
 *  comes and goes, and the delay would turn there and back with it. */
function rise(p: FramePace, period: number, held: boolean, most: number) {
  const { costs, reading, fit, same } = p
  const crossed = !holds(p, reading, period, p.slotted, held)
  if (crossed && sinceRise(costs, reading.gpu)) measure(costs, 0, reading)
  const r = comingOf(p, period)
  stay(p, r, period, FRAME_MARGIN_MS, p.slotted, held, same)
  if (!crossed) {
    if (same.spacing <= most) take(p, same, most, period)
    return
  }
  choose(r, period, FRAME_MARGIN_MS, p.slotted, held, most, fit)
  take(p, same.spacing <= most && !better(fit, same) ? same : fit, most, period)
}

/** A better schedule than the one in force, taken once the window has held it `DWELL_MS`
 *  (`dwell`): another delay's where it is better than the one in force, else the least at the
 *  delay in force — one that holds the costs to come (`comingOf`), else a rising cost would take it
 *  and leave it at the next rise, its delay turned there and back. */
function faster(p: FramePace, now: number, period: number, held: boolean, most: number) {
  const { reading, fit, same } = p
  stay(p, reading, period, FRAME_MARGIN_MS, p.slotted, held, same)
  const next = delayOf(fit) !== delayOf(p) && better(fit, p) ? fit : same
  if (better(next, p) && holds(next, p.coming, period, p.slotted, held))
    dwell(p, next, now, most, period)
  else p.betterSince = Number.NaN
}

/** The better schedule `next` the window holds at `now` taken once it has held one at that delay
 *  for `DWELL_MS`: one at another delay starts the dwell again. */
function dwell(p: FramePace, next: Schedule, now: number, most: number, period: number) {
  const delay = delayOf(next)
  if (!(p.betterSince <= now) || delay !== p.betterAt) {
    p.betterSince = now
    p.betterAt = delay
  } else if (now - p.betterSince >= DWELL_MS) take(p, next, most, period)
}

/** The schedule `fit` taken, the whole spacing `most` where none holds within it. */
function take(p: FramePace, fit: Schedule, most: number, period: number) {
  if (!(fit.spacing <= most)) return wholeAt(p, most, period)
  p.spacing = fit.spacing
  p.late = fit.late
  p.betterSince = Number.NaN
}

/** The whole spacing `w`, its images a refresh later — at the next frame's tick — where a frame
 *  begun on an idle device ends past its `w` refreshes and the margin. */
function wholeAt(p: FramePace, w: number, period: number) {
  const { cpu, gpu } = p.reading
  p.spacing = w
  p.late = p.slotted && cpu + gpu + FRAME_MARGIN_MS > w * period
  p.betterSince = Number.NaN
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
