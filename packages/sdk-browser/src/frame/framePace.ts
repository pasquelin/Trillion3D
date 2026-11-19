import { PAUSE_MS } from './refreshClock.ts'
import {
  clearRing,
  createRing,
  push,
  slide,
  spansSample,
  WORK,
  type Reading,
} from './framePaceWindow.ts'
import { type Trend } from './framePaceTrend.ts'
import { straddles } from './framePaceStraddle.ts'
import { type Schedule } from './framePaceLaw.ts'
import { forgetRefusal, repace, slowest, takeHeld } from './framePaceJudge.ts'
import { vsyncOf } from './framePaceTurn.ts'

/**
 * THE LOOP'S AUTOMATIC FRAME PACE: frames begun `spacing` whole refreshes apart, its cadence — 1,
 * or the fewest refreshes every image's work fits with its margin (`framePaceLaw.ts`) —, every
 * interval the same: a cadence of two and three refreshes in turn shows the world at an uneven
 * rhythm the eye reads as a stutter, and its short intervals, under the device's time, made each
 * image after one costlier than them late. Each image is shown a fixed number of refreshes after
 * its frame began, its delay: put on the canvas `spacing − 1` refreshes on (`presentsAfter`,
 * `loop/slot.ts` `presentAtSlot`) and shown at the next — or a refresh later (`late`), at the next
 * frame's tick —, so it is shown after the one before by the very refreshes its frame began after
 * the one before — the time the world stepped (`frameGrid.ts`): every image shows the world at the
 * time it is displayed. An image that misses its refresh moves the phase of those after it by the
 * refreshes it is late (`framePaceFlight.ts` `behind`): one miss, one longer interval, then the
 * cadence again. Where the pace gives its images the most time it may (`pinned`, held under their
 * costs by `bound`) and the first image begun on that phase misses too, the schedule holds none of
 * the device's images: no miss moves the phase till one is on time, and the frames go on as the
 * device admits them, each encoded while it runs the one before, never waiting for it to run out.
 *
 * WebGPU runs a device's work in the order it is submitted: an image put on the canvas after the
 * next frame's work is shown once that work ends. Every image's device time fits the cadence, so
 * the next frame's work never waits for the last one's: two frames on the device at most, the CPU
 * of one beside the GPU of the other. The pace decides two things apart: the delay, on the costs as
 * filed, turned only where they pass a bound by their noise (`turned`); and the schedule at that
 * delay, the least cadence that holds the costs to come (`within`), kept while it holds them with
 * no margin but its images' presents (`holds`). A schedule whose frames came late though the costs
 * read that it held is refused for a wait that doubles while it fails (`refused`): tried again on a
 * window of costs read after it failed, never stuck a cadence low on the costs of a passing load.
 *
 * How the pace judges its window at each frame: `framePaceJudge.ts`; the main images on the
 * device and the refreshes they miss: `framePaceFlight.ts`.
 *
 * An image the page does not see — withheld while the view loads (`../loop/firstImage.ts`) — paces
 * nothing: the window starts again at the first shown (`resetPace`). Without a GPU time there is
 * no cost to judge: the pace stays at every refresh. State in fields and typed arrays: a frame
 * makes no object.
 */
export function createFramePace() {
  return {
    /** The whole refreshes between two frames' begins, by the frames' cost: 1 until they ask more. */
    spacing: 1,
    /** The refreshes the next frame waits past the spacing: where a turn to an earlier delay waits
     *  for a frame begun far enough on (`repace`); 0 else. */
    ahead: 0,
    /** Whether the loop's images go on the canvas at their slot (`presentsAfter`): no view is
     *  placed over the main canvas. Else each is shown as its work ends. */
    slotted: true,
    /** Whether the main view's image is the only one the loop draws: no view drawn beside it
     *  (`framePaceStraddle.ts`). */
    alone: true,
    /** The schedule refused last, spacing 0 for none: one whose frames came late though the
     *  costs read that it held (`framePaceJudge.ts` `refuse`). Neither it nor one as tight is
     *  taken before `retryAt` ms, its wait `wait` ms — a window, twice the last while the refusal
     *  stands —; it is forgotten once the costs' mean reads under `refusedAt`, its own as it
     *  failed, by their noise, or once a schedule as tight held a whole window. */
    refused: { spacing: 0, late: false } as Schedule,
    refusedAt: Infinity,
    retryAt: -Infinity,
    wait: 0,
    /** When the pace last took another schedule, ms: the frames late at it are those drawn since
     *  (`framePaceWindow.ts` `lateSince`). */
    changedAt: -Infinity,
    /** The paced costs filed since the pace slowed on what its late frames showed, a count the
     *  window's sliding leaves whole; -Infinity where no such slowing awaits its proof
     *  (`framePaceJudge.ts` `slow`, `proved`): till two are filed, no tighter schedule is taken.
     *  `left`: the schedule the pace goes back to where the window then holds it; `past`: whether
     *  the slowing went past the next looser schedule — proven, the costs before the rise are left
     *  out. */
    proving: -Infinity,
    left: { spacing: 1, late: false } as Schedule,
    past: false,
    /** The most refreshes the pace may space its frames by: the cadence an automatic scale aims at
     *  while it can still go down (`scale/scaleAim.ts` `boundOf`) — a frame that costs more lowers
     *  the scale first —, none else. */
    bound: Infinity,
    /** The refreshes the next frame begins after the last: the spacing's whole numbers in turn. */
    interval: 1,
    /** Whether the images go on the canvas a refresh later (`framePaceLaw.ts` `delayOf`). */
    late: false,
    /** The display's own refresh where the browser gives the page fewer ticks, ms
     *  (`refreshClock.ts` `vsync`, as the scale's tick reads it); NaN where its ticks are the
     *  display's (`vsyncOf`). */
    vsync: Number.NaN,
    /** The window's drawn frames, 1 a late one, with the refreshes each began after the last; the
     *  window's frame costs. */
    frames: createRing(),
    costs: createRing(),
    /** The costs of a loop on time at every refresh, apart from the pace's, and what is read of
     *  them (`framePaceStraddle.ts`). */
    steady: createRing(),
    even: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    /** The costs as `measure` last read them, ms; the rise they read (`trendOf`); the reading
     *  carried by it to the next image's due (`comingOf`). */
    reading: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    trend: { slope: 0, falls: false, stepped: false, noise: 0 } as Trend,
    /** When the costs last read a rise or a fall, ms: a turn that only saves a refresh of latency
     *  waits for them to read neither for the sample time (`turned`). */
    stirred: -Infinity,
    /** Whether the schedule in force, with no margin, no longer holds the reading raised by the
     *  margin and its noise (`repace`): every image's cost is then timed (`timesEvery`). */
    dense: false,
    coming: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    /** The reading moved by its noise, either way (`turned`), then the costs to come raised by it
     *  (`within`). */
    moved: { work: 0, gpuMean: 0, gpu: 0, cpuMean: 0, cpu: 0, gpuAt: 0, gpuHighAt: 0 } as Reading,
    /** The schedule a reading holds (`choose`), and the least one holds at a delay (`stay`), filled
     *  in place. */
    fit: { spacing: 1, late: false } as Schedule,
    same: { spacing: 1, late: false } as Schedule,
    /** The last display frame the browser began, ms, and the time from the one before it
     *  (`paceTick`); NaN before two. */
    ticked: NaN,
    tickGap: NaN,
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
 *  with less room over its reading than the margin and the reading's noise (`dense`), a schedule
 *  kept in its band. A rise its costs would show half a second apart shows its images late before
 *  it is read. Or a loop timed on time at every refresh (`steady`) begins to pace: up to its first
 *  paced cost, as one that timed none times its first image at once — a step read no later than the
 *  timer's last sample allows. Or the pace opens (`opens`). */
export const timesEvery = (p: FramePace) =>
  (p.dense && (p.spacing > 1 || p.late)) || (paced(p) && (p.steady.count > 0 || opens(p)))

/** Whether the pace opens: at every refresh, a frame of its window late, the window short of the
 *  sample time — its first costs read at once, the schedule they hold taken on them
 *  (`framePaceJudge.ts` `opening`). */
const opens = (p: FramePace) => p.spacing === 1 && !p.late && !spansSample(p.frames)

/** The refreshes after its start the loop's image waits to be put on the canvas, 0 for with its own
 *  submit: `ceil(spacing) − 1`, the last refresh before the next frame can begin, so that each
 *  image is shown `ceil(spacing)` refreshes after its frame began whether its work ends a refresh
 *  before or within that refresh; `ceil(spacing)` where the images go a refresh later (`late`).
 *  The page's cap alone holds no image back. */
export const presentsAfter = (p: FramePace) => Math.ceil(p.spacing) - (p.late ? 0 : 1)

/** Whether the pace gives its images the most time it may (`framePaceFlight.ts` `behind`): its
 *  frames as many refreshes apart as it may space them — a pause apart at most, and the cadence an
 *  automatic scale holds it to while it can go down (`bound`) — and each image a refresh later. No
 *  slower schedule comes for images late at it, on a refresh of `period` ms. */
export const pinned = (p: FramePace, period: number) =>
  p.late && p.spacing >= Math.min(slowest(period), p.bound)

/** The refreshes the next frame is begun after the last (`interval`). */
const nextInterval = (p: FramePace) =>
  p.slotted ? Math.max(1, Math.floor(p.ahead + p.spacing + 0.5)) : Math.ceil(p.spacing)

/** The pace back at every refresh, nothing measured: a refresh measured the first time or on
 *  another display, another frame cap, a GPU timer gone silent, an image withheld from the page. */
export function resetPace(p: FramePace) {
  restart(p)
  clearRing(p.costs)
}

/** The pace on a measured refresh that took over from another measured one, of `period` ms — the
 *  display's rate changed, or the refreshes the browser gives (`cadence.ts` `resetFrameCap`): the
 *  frames judged anew from none, the costs kept — the device's, whatever the refresh —, and where
 *  their work fits no refresh the schedule they hold at it taken at once, the loop followed as the
 *  refresh is measured rather than a window of frames later. */
export function refreshPace(p: FramePace, period: number) {
  restart(p)
  if (!p.costs.count) return
  takeHeld(p, period, -Infinity)
  p.interval = nextInterval(p)
}

/** The schedule back at every refresh and the frames' window emptied (`resetPace`, `refreshPace`). */
function restart(p: FramePace) {
  p.spacing = p.interval = 1
  p.ahead = 0
  p.late = false
  p.trend.slope = 0
  p.trend.falls = p.trend.stepped = false
  p.stirred = -Infinity
  p.dense = false
  forgetRefusal(p)
  p.changedAt = -Infinity
  p.proving = -Infinity
  clearRing(p.frames)
  clearRing(p.steady)
}

/** Whether the loop's images go on the canvas at their slot and whether the main view's is the only
 *  image it draws, read at each tick (`slotted`, `alone`). */
export function slotPace(p: FramePace, slotted: boolean, alone: boolean) {
  if (p.slotted === slotted && p.alone === alone) return
  p.slotted = slotted
  p.alone = alone
  p.ahead = 0
  p.interval = nextInterval(p)
}

/** The cost of a frame read at `now`, ms: its GPU busy time and the CPU time of the engine's image;
 *  whether that image was drawn as one of the pace's paced frames (`paced` as it was drawn, the
 *  pace's state now where none says). */
export function paceCost(
  p: FramePace,
  now: number,
  gpuMs: number,
  cpuMs: number,
  drawnPaced = paced(p),
) {
  // Before the first frame drawn there is no time to file it at.
  if (!Number.isFinite(now)) return
  // A loop on time at every refresh files its own apart, even read once its successor came late:
  // the pace's costs stay its paced frames' — one heavy image that began the pace is never one of
  // its first, read alone. Their first ends the loop's sample on time.
  const ring = drawnPaced ? p.costs : p.steady
  if (drawnPaced) {
    clearRing(p.steady)
    // -Infinity, no slowing awaiting its proof, counts nothing: it stays so.
    p.proving++
  }
  push(ring, now, Math.max(gpuMs, cpuMs), gpuMs, cpuMs)
  slide(ring, now)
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
 *  is no frame; the first frame filed the sample time or more after the last starts the window
 *  again (`push`). Then the pace is judged again. */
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
  push(p.frames, now, !withheld && gap >= (spans + 0.5) * period ? 1 : 0, gap / period)
  slide(p.frames, now)
  const own = p.slotted && Math.abs(gap - p.interval * period) < 0.5 * period
  p.ahead = own ? p.ahead + p.spacing - p.interval : 0
  repace(p, now, period, gap)
  if (!paced(p)) straddles(p, period, vsyncOf(p, period))
  p.interval = nextInterval(p)
}
