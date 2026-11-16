import { frameTimeBudget, resetFrameCap, spans, type FrameCap } from '../cadence.ts'
import { paceCost, paceFrame, resetPace } from '../framePace.ts'
import { samePeriod, type createRefreshClock } from '../refreshClock.ts'
import { displayMoved, HISTORY } from './scaleTargets.ts'
import type { createScaleMemory } from './scaleMemory.ts'
import { forgetHistory, type ScaleWindow } from './scaleWindow.ts'
import { recordFrame, refreshFraction } from './dynamicResolution.ts'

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
 * pace's (`paceDrawn`), but one whose image the page is not shown (`withheld`).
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
    resetPace(cap.pace)
  }
  w.timed = gpu
  // A display frame began: another call in the same frame (gap 0) moves nothing.
  if (!(refresh.gap > 0)) return
  w.holding = false
  if (refresh.settled) paceDrawn(p, now, period, withheld)
  cap.drawnAt = now
}

/** A frame drawn at `now` on a refresh of `period` ms, one of the pace's where the pace is the
 *  loop's to set: a scale the dynamic resolution can still lower is fitted to the cap's interval by
 *  it, the pace at every refresh meanwhile; a fixed scale, or one at its least, is not. Nor is a
 *  frame whose image is `withheld` while the view loads (`../loop/firstImage.ts`): the page sees
 *  no cadence of it, and its images — streaming, compiling, filling caches — are the opening's,
 *  not the cost of the play the pace is for; the load runs unpaced, the window starts at its end. */
function paceDrawn(p: ScaleParts, now: number, period: number, withheld: boolean) {
  const { w, cap, refresh } = p
  if (withheld || (w.bounds.auto && Math.min(w.s, w.max) > w.bounds.min)) resetPace(cap.pace)
  else paceFrame(cap.pace, now, refresh.gap, period, spans(cap), w.cpuMs)
}

/**
 * The GPU busy time of an image drawn at `scale`, `gpuMs`, null where the timer read none, and the
 * time of its visibility passes, `edgeMs`, and of its shadow raster's, `pagedShadowMs` (`NO_TIMING` where
 * none): a cost of the pace's, whatever the scale, its paced frames' or the loop's on time as the
 * image was drawn (`drawnPaced`, `paceCost`), and one frame of the history, then
 * the fractions refreshed (`dynamicResolution.ts`). An image not drawn at the controller's scale
 * (`steered`), or of a scale that is fixed or a timer silent, is recorded by none. The budget is the
 * page's (`dynamicResolutionFrameTimeBudgetMs`), the frame cap's interval where it names none, less
 * what a frame must take to be over it.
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
  // An image drawn above the least scale the dynamic resolution could still lower is no cost of
  // the pace's (`paceDrawn`): read a frame or two late, it would be filed after the pace begins.
  if (!(w.bounds.auto && scale > w.bounds.min))
    paceCost(cap.pace, cap.drawnAt, gpuMs, w.cpuMs, drawnPaced)
  if (!steered || !w.bounds.auto || !w.timed || !(scale > 0)) return
  recordFrame(w.dynamic, w, gpuMs, scale, edgeMs, pagedShadowMs)
  const {
    dynamicResolutionFrameTimeBudgetMs: named,
    dynamicResolutionOverBudgetHeadroomPercent: late,
  } = w.rules
  w.dynamic.budgetMs =
    (named > 0 ? named : frameTimeBudget(cap, refresh.display)) * (1 - late / 100)
  refreshFraction(w.dynamic, w)
}
