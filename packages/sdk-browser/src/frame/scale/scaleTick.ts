import { resetCadence, resetFrameCap, spans, type FrameCap } from '../cadence.ts'
import { paceCost, paceFrame } from '../framePace.ts'
import { samePeriod, type createRefreshClock } from '../refreshClock.ts'
import { displayMoved, HISTORY } from './scaleTargets.ts'
import type { createScaleMemory } from './scaleMemory.ts'
import { forgetHistory, type ScaleWindow } from './scaleWindow.ts'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'
import { aimOf, aimScale, boundOf, guardAim, unpaced } from './scaleAim.ts'
import { retryCadence } from './scaleRetry.ts'
import { forgetTail, steerTail } from './scaleTail.ts'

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
 * below it —, and the pace back at every refresh. A frame drawn on a known refresh is one of the
 * pace's (`paceDrawn`), but one whose image the page is not shown (`withheld`). A cadence held long
 * enough is tried faster again where the settings say so (`scaleRetry.ts`).
 */
export function tickScale(p: ScaleParts, now: number, timed: boolean, withheld: boolean) {
  const { w, refresh, cap } = p,
    moved = displayMoved(p.display)
  if (moved) {
    p.memory.uncap()
    refresh.reset()
  }
  refresh.tick(now)
  const period = refresh.display
  // The display's own refresh where the browser gives the page fewer ticks: an image put on the
  // canvas at a tick is shown at it (`../framePace.ts` `vsync`).
  cap.pace.vsync = refresh.vsync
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
    resetCadence(cap)
  }
  w.timed = gpu
  // A guarded scale aims at the slowest cadence from its first frame, before any time is read: its
  // pace is bound to that cadence from the start, never to a single refresh (`scaleAim.ts`
  // `guardAim`, `boundOf`).
  if (w.bounds.guarded) guardAim(w.aim, period)
  // A display frame began: another call in the same frame (gap 0) moves nothing.
  if (!(refresh.gap > 0)) return
  w.holding = false
  if (refresh.settled) paceDrawn(p, now, withheld)
  cap.drawnAt = now
  if (w.rules.dynamicResolutionCadenceRetrySeconds > 0 || w.retry.seconds > 0) retryCadence(w, cap)
}

/** A frame drawn at `now` on the display's refresh, one of the pace's where the pace is the
 *  loop's to set: an automatic scale that can still go down and aims at the cap's interval is
 *  fitted to it by the dynamic resolution, the pace at every refresh meanwhile (`unpaced`); one
 *  that aims at a slower cadence holds the pace to it while it can go down (`boundOf`): a frame
 *  that costs more lowers the scale first, the cadence only at its least. Nor is a frame whose
 *  image is `withheld` while the view loads (`../loop/firstImage.ts`) one of the pace's: the page
 *  sees no cadence of it, and its images — streaming, compiling, filling caches — are the
 *  opening's, not the cost of the play the pace is for; the load runs unpaced, the window starts at
 *  its end. The refresh interval is read of the field it sits in (`refresh.display`), not passed:
 *  a call that is not inlined boxes a fractional number it is passed. */
function paceDrawn(p: ScaleParts, now: number, withheld: boolean) {
  const { w, cap, refresh } = p,
    s = Math.min(w.s, w.max)
  cap.pace.bound = boundOf(w.aim, w.bounds, s, cap.floor)
  if (withheld || unpaced(w.aim, w.bounds, s, cap.floor)) resetCadence(cap)
  else paceFrame(cap.pace, now, refresh.gap, refresh.display, spans(cap), w.cpuMs)
}

/** The fractions refreshed, the render scale then its tail's where the guard aims `onTail`, under
 *  the cap's `floor` refreshes. */
function refreshTailed(w: ScaleWindow, onTail: boolean, floor: number) {
  const byTail = onTail && steerTail(w, floor)
  refreshFraction(w.dynamic, w)
  if (byTail) w.s = w.tail!.s
  else if (!onTail && w.tail) forgetTail(w)
}

/**
 * The GPU busy time of an image drawn at `scale`, `gpuMs`, null where the timer read none, and the
 * time of its visibility passes, `edgeMs`, and of its shadow raster's, `pagedShadowMs` (`NO_TIMING` where
 * none): a cost of the pace's, whatever the scale, its paced frames' or the loop's on time as the
 * image was drawn (`drawnPaced`, `paceCost`), and one frame of the history, then
 * the fractions refreshed (`dynamicResolution.ts`). An image not drawn at the controller's scale
 * (`steered`), or of a scale that is fixed or a timer silent, is recorded by none. The budget is the
 * page's (`dynamicResolutionFrameTimeBudgetMs`), else the interval of the cadence the automatic
 * scale aims at, judged on the pace first (`scaleAim.ts`) — the frame cap's at first —, less what
 * a frame must take to be over it; the scale no lower than a step toward a faster cadence allows.
 * A guarded scale with no budget named keeps its slowest frames (`scaleTail.ts`) and aims on them
 * where the settings say so (`dynamicResolutionFasterCadence`): its tail then moves the render
 * scale, the fit moving the edge and shadow budgets alone; another scale forgets them.
 */
export function observeFrame(
  p: ScaleParts,
  gpuMs: number | null,
  scale: number,
  steered: boolean,
  edgeMs: number,
  pagedShadowMs: number,
  drawnPaced?: boolean,
) {
  const { w, refresh, cap } = p
  if (gpuMs === null) return
  w.timedAt = w.images
  // An image the automatic scale fits to the cap's interval alone is no cost of the pace's
  // (`paceDrawn`): read a frame or two late, it would be filed after the pace begins.
  if (!unpaced(w.aim, w.bounds, scale, cap.floor))
    paceCost(cap.pace, cap.drawnAt, gpuMs, w.cpuMs, drawnPaced)
  if (!steered || !w.bounds.auto || !w.timed || !(scale > 0)) return
  const period = refresh.display,
    { cost } = w.dynamic,
    {
      dynamicResolutionFrameTimeBudgetMs: named,
      dynamicResolutionOverBudgetHeadroomPercent: late,
      dynamicResolutionHeadroomPercent: headroom,
      dynamicResolutionFasterCadence: faster,
    } = w.rules
  cost.budgetShare = 1 - late / 100
  cost.targetShare = cost.budgetShare * (1 - headroom / 100)
  aimScale(w.aim, cap.pace, w.bounds, scale, gpuMs, period, cap.floor, cap.drawnAt)
  w.floor = w.aim.floor
  recordFrame(w.dynamic, w, gpuMs, scale, edgeMs, pagedShadowMs)
  w.dynamic.budgetMs = (named > 0 ? named : aimOf(w.aim, cap.floor) * period) * cost.budgetShare
  w.dynamic.refreshMs = period
  w.dynamic.now = cap.drawnAt
  refreshTailed(w, faster && w.bounds.guarded === true && !(named > 0), cap.floor)
}
