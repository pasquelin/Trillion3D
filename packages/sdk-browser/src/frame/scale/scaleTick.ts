import {
  budgetRefreshes,
  forgetAim,
  frameTimeBudget,
  resetFrameCap,
  spans,
  type FrameCap,
} from '../cadence.ts'
import { paceAtLeast, paceCost, paceFrame, resetPace } from '../framePace.ts'
import { samePeriod, type createRefreshClock } from '../refreshClock.ts'
import { displayMoved, HISTORY } from './scaleTargets.ts'
import type { createScaleMemory } from './scaleMemory.ts'
import { forgetHistory, type ScaleWindow } from './scaleWindow.ts'
import { newestCosts, recordFrame, refreshFraction, weighCosts } from './dynamicResolution.ts'
import { aimAfter, slowestOf } from './scaleAim.ts'
import { aimGuard, guardTimed, judgeGuard, resetGuard } from './scaleGuard.ts'
import { readBeside } from '../framePaceLaw.ts'

/** What a tick reads and moves: the controller's state, the display's clock and size, the
 *  render targets' memory cap and the frame cap (`../cadence.ts`). */
export interface ScaleParts {
  w: ScaleWindow
  refresh: ReturnType<typeof createRefreshClock>
  display: { width: number; height: number; ratio: number }
  memory: ReturnType<typeof createScaleMemory>
  cap: FrameCap
}

/**
 * A frame of the display the loop draws began at `now`, ms, its rAF timestamp; `timed`: the device
 * has a GPU timer. The refresh is measured; another display or refresh reads the frame cap again
 * and forgets the dynamic resolution's history. A timer silent for `HISTORY` images is none: the
 * dynamic resolution has nothing to record, its history forgotten and its fraction back to 1 —
 * the frame drawn at the bounds' maximum, since without a cost to fit there is no reason to draw
 * below it —, the default fraction's guard back at it (`resetGuard`), its aim back at the refresh
 * and the pace at every refresh. The guard's aim is read on the refresh as it stands (`guardAim`).
 * A frame drawn on a known refresh is one of the pace's (`paceDrawn`), but one whose image the page
 * is not shown (`withheld`), which the guard reads not.
 */
export function tickScale(p: ScaleParts, now: number, timed: boolean, withheld: boolean) {
  const { w, refresh, cap } = p,
    moved = displayMoved(p.display)
  w.guard.withheld = withheld
  if (moved) {
    p.memory.uncap()
    refresh.reset()
  }
  refresh.tick(now)
  const period = refresh.display
  if (moved || (refresh.settled && !samePeriod(period, w.at))) {
    // Measured, from a refresh measured before on this display: the costs follow it.
    const followed = refresh.settled && Number.isFinite(w.at)
    w.at = refresh.settled ? period : Number.NaN
    resetFrameCap(cap, period, followed)
    forgetHistory(w)
  }
  const gpu = timed && w.images - w.timedAt < HISTORY
  if (w.timed && !gpu) {
    forgetHistory(w)
    resetGuard(w.guard)
    forgetAim(cap)
    resetPace(cap.pace)
  }
  w.timed = gpu
  guardAim(p)
  // A display frame began: another call in the same frame (gap 0) moves nothing.
  if (!(refresh.gap > 0)) return
  w.holding = false
  if (refresh.settled) paceDrawn(p, now, withheld)
  cap.drawnAt = now
}

/** Whether the pace spaces the frames drawn at a scale `above` the bounds' floor or not, and files
 *  their costs: a fixed scale, one at its floor, or one the controller fits to more than a refresh —
 *  the cap's interval or its aim (`budgetRefreshes`) —, the frames begun that many apart and their
 *  images slotted. A scale fitted to the refresh with room to fall is the controller's alone: its
 *  frames at every refresh. Told a comparison, never a scale: a frame passes no number. */
const paces = ({ w, cap }: ScaleParts, above: boolean) =>
  !w.bounds.auto || !above || budgetRefreshes(cap) > 1

/**
 * THE GUARD'S AIM (`scaleGuard.ts`): once the default fraction's guard read its times, it fits each
 * image to its aim's interval — the fewest whole refreshes the image at the rate's floor holds, 30
 * a second at the slowest (`aimGuard`) —, whatever its rung, and the frames are begun that many
 * refreshes apart at the least (`paceDrawn`, `paceAtLeast`), as the controller's own aim begins
 * them: a whole spacing, each image at its slot, the pace adding only what the costs ask past it.
 * A fraction of a refresh is no schedule the guard sized the scale for: its frames held their
 * submits a refresh (`../loop/slot.ts`), the device ran their images back to back with less than a
 * millisecond to spare — 26 ms of GPU and 1.9 of the device's own between two images at 3.4
 * refreshes of 120 Hz —, and their answers, late on their way back, drained the loop every few
 * images: an interval of 5 to 11 refreshes one in ten, where the whole four showed every image four
 * refreshes apart. The spare goes to the scale: the guard takes rungs up, past the fraction too,
 * once their cost leaves two sways of the interval free (`judgeGuard`). The refresh where the guard
 * has read nothing, the scale is the page's own or the refresh is not measured. Written in place on
 * the refresh as it stands, at each tick and as the guard steps.
 */
function guardAim(p: ScaleParts) {
  const { w, cap, refresh } = p
  if (w.bounds.auto) return
  if (!(w.guard.aim < Number.POSITIVE_INFINITY && refresh.settled)) return forgetAim(cap)
  readRefresh(p, w.aimed)
  cap.aim = Math.min(w.guard.aim, slowestOf(w.aimed))
}

/** A frame drawn at `now` on the display's refresh, one of the pace's where the pace is the loop's
 *  to set (`paces`), at the render scale's aim at the least (`paceAtLeast`): a scale the dynamic
 *  resolution can still lower to fit the refresh is fitted by it, the pace at every refresh
 *  meanwhile. Nor is a frame whose image is `withheld` while the view loads
 *  (`../loop/firstImage.ts`): the page sees no cadence of it, and its images — streaming,
 *  compiling, filling caches — are the opening's, not the cost of the play the pace is for; the
 *  load runs unpaced, the window starts at its end. The clock's interval and refresh and the
 *  script's time are read by the pace where they lie (`refresh`, `w`): a frame passes the pace no
 *  fraction, which a call boxes. */
function paceDrawn(p: ScaleParts, now: number, withheld: boolean) {
  const { w, cap, refresh } = p
  if (withheld || !paces(p, Math.min(w.s, w.max) > w.bounds.min)) return resetPace(cap.pace)
  paceFrame(cap.pace, now, refresh, spans(cap), w)
  paceAtLeast(cap.pace, cap.aim)
}

/** The aim the render scale is fitted to (`scaleAim.ts`), judged on the history's need at the
 *  bounds' floor (`weighCosts`) with what the device runs each frame beside the image, as the pace
 *  reads it (`readBeside`), written in place: none past the refresh where the page names its
 *  budget or the refresh is not measured yet. */
function aimFrom(p: ScaleParts) {
  const { w, refresh, cap } = p,
    { rules, aimed } = w
  readBeside(cap.pace.reading, aimed)
  if (rules.dynamicResolutionFrameTimeBudgetMs > 0 || !refresh.settled) return forgetAim(cap)
  weighCosts(w.dynamic, w, aimed)
  readRefresh(p, aimed)
  aimed.aim = cap.aim
  cap.aim = aimAfter(aimed)
}

/** The refresh, written into `aimed`. */
function readRefresh({ refresh }: ScaleParts, aimed: ScaleWindow['aimed']) {
  aimed.period = refresh.display
}

/**
 * The GPU time of an image drawn under the default fraction's guard, `gpuMs` at `scale`, the times
 * of its visibility passes and shadow raster `edgeMs` and `vsmMs` (`scaleGuard.ts`): one frame of
 * the history, then the guard judged on the middle of its newest times at its rung (`newestCosts`)
 * against its aim's interval — the fewest refreshes the image at the rate's floor holds, 30 images
 * a second at the slowest (`aimGuard`) — less what the device runs beside the image each frame
 * (`readBeside`) and the times' sway, and against the pace's serial bound with the script's lead it
 * reads high (`reading.cpu`), where a frame may take the over-budget headroom's share of an
 * interval. None while the guard is off, the session withholds its image or the refresh is not
 * measured yet. The pace keeps its law, at the guard's aim at the least (`guardAim`), read again as
 * the guard steps. A step down begins the pace again at that aim (`resetPace`, `paceAtLeast`): its
 * costs are the scale's it left, heavier than the frames to come, and a pace slowed on them kept
 * its frames past the aim till they left its window, two seconds — at the boss's strafe, 31.7 ms
 * read six refreshes apart, 20 images a second, where the rung under it drew 27 ms in four. A step
 * up keeps them: lighter, they ask no frame past the aim.
 */
function guardFrame(p: ScaleParts, gpuMs: number, scale: number, edgeMs: number, vsmMs: number) {
  const { w, refresh, cap } = p,
    { guard: g, aimed } = w
  if (!g.on || g.withheld) return
  recordFrame(w.dynamic, w, gpuMs, scale, edgeMs, vsmMs)
  guardTimed(g, scale)
  if (!refresh.settled) return
  readBeside(cap.pace.reading, aimed)
  readRefresh(p, aimed)
  g.lead = cap.pace.reading.cpu
  g.reading.at = g.scale
  newestCosts(w.dynamic, w, g.reading)
  aimGuard(g, aimed, 1 - w.rules.dynamicResolutionOverBudgetHeadroomPercent / 100)
  g.now = cap.drawnAt
  const rung = g.rung
  judgeGuard(g)
  if (g.rung === rung) return
  guardAim(p)
  if (g.rung < rung) return
  resetPace(cap.pace)
  paceAtLeast(cap.pace, cap.aim)
}

/**
 * The GPU busy time of an image drawn at `scale`, `gpuMs`, null where the timer read none, and the
 * time of its visibility passes, `edgeMs`, and of its shadow raster's, `vsmMs` (`NO_TIMING` where
 * none): a cost of the pace's where the pace spaces such frames (`paces`), its paced frames' or the
 * loop's on time as the image was drawn (`drawnPaced`, `paceCost`), and one frame of the history,
 * then the aim judged (`aimFrom`) and the fractions refreshed (`dynamicResolution.ts`); of a scale
 * that is fixed, one of its guard's where it is the default fraction (`guardFrame`). An image not
 * drawn at the controller's scale (`steered`), or a timer silent, is recorded by none, nor one of a
 * scale the page names. The budget is the page's (`dynamicResolutionFrameTimeBudgetMs`), else the
 * frame cap's interval or the aim's, the slower (`frameTimeBudget`), less what a frame must take to
 * be over it.
 */
export function observeFrame(
  p: ScaleParts,
  gpuMs: number | null,
  scale: number,
  steered: boolean,
  edgeMs: number,
  vsmMs: number,
  drawnPaced?: boolean,
) {
  const { w, refresh, cap } = p
  if (gpuMs === null) return
  w.timedAt = w.images
  // An image drawn above the least scale the dynamic resolution could still lower to fit the
  // refresh is no cost of the pace's (`paceDrawn`): read a frame or two late, it would be filed
  // after the pace begins. Nor is one drawn above the scale now in force, the controller's or the
  // default fraction's guard's: it dropped since, and its time would read the frames to come far
  // costlier than they are — a time of the full scale filed as the pace begins beside an aim, the
  // pace would space its frames past the aim till that time left its window.
  const above = w.bounds.auto ? scale > Math.min(w.s, w.max) : w.guard.on && scale > w.guard.scale
  if (paces(p, scale > w.bounds.min) && !above) paceCost(cap.pace, cap, gpuMs, w, drawnPaced)
  if (!steered || !w.timed || !(scale > 0)) return
  if (!w.bounds.auto) return guardFrame(p, gpuMs, scale, edgeMs, vsmMs)
  recordFrame(w.dynamic, w, gpuMs, scale, edgeMs, vsmMs)
  aimFrom(p)
  const {
    dynamicResolutionFrameTimeBudgetMs: named,
    dynamicResolutionOverBudgetHeadroomPercent: late,
  } = w.rules
  // The image's share of the interval: what the device runs beside it each frame, which no scale
  // shortens, left to it (`aimFrom`); a budget the page names is the image's own.
  const interval = Math.max(0, frameTimeBudget(cap, refresh.display) - w.aimed.beside)
  w.dynamic.budgetMs = (named > 0 ? named : interval) * (1 - late / 100)
  refreshFraction(w.dynamic, w)
}
