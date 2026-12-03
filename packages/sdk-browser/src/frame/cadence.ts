import { createFramePace, presentsAfter, refreshPace, resetPace } from './framePace.ts'
import { createFlight, forgetRun } from './framePaceFlight.ts'
import { capFloor, tooSoon } from './capRule.ts'

/**
 * THE FRAME CAP, `maxFrameRate`: the loop waits `1 / maxFrameRate` from the last frame before it
 * starts the next. Under the display's vsync a frame starts on a refresh, so the wait is the
 * fewest whole refreshes not under `1 / maxFrameRate`
 * (`floor`): the loop draws on every `floor`-th refresh, each image shown for the same time. No cap,
 * every refresh. The frames' own cost paces the loop too, where the device cannot draw on every
 * refresh the cap leaves it (`pace`, `framePace.ts`): the loop draws on every `spans`-th refresh,
 * the larger of the two.
 *
 * The frame time budget an automatic scale fits to is the interval of the cadence it aims at
 * (`scale/scaleAim.ts`): the page cap's at first, the pace's where the scale at its least could not
 * hold it, the one the floor's frame is shown at where the scale's cost model says a fixed part
 * leaves no scale that meets it, a refresh fewer where the model says a small step of the scale
 * holds that.
 *
 * State in an object's fields, stored in place: a frame boxes no number.
 */
export function createFrameCap(maxFrameRate = Infinity) {
  return {
    /** The page's frame cap, frames a second (`WorldOptions.maxFrameRate`): none when infinite. */
    maxFrameRate,
    /** The fewest display frames a drawn frame spans under the cap (`capFloor`). */
    floor: 1,
    /** The fewest display frames a drawn frame spans by the frames' cost (`framePace.ts`), and the
     *  main images on the device it paces (`framePaceFlight.ts`). */
    pace: createFramePace(),
    flight: createFlight(),
    /** When the last display frame the loop drew began, ms (its rAF timestamp). */
    drawnAt: Number.NaN,
  }
}

export type FrameCap = ReturnType<typeof createFrameCap>

/** The cap read again on a refresh of `period` ms, the pace measured anew — or, `followed` from
 *  another measured refresh, judged anew on it from the costs it kept (`refreshPace`). */
export function resetFrameCap(c: FrameCap, period: number, followed = false) {
  c.floor = capFloor(c.maxFrameRate, period)
  forgetRun(c.flight)
  if (followed) refreshPace(c.pace, period)
  else resetPace(c.pace)
}

/** The pace back at every refresh, nothing measured (`resetPace`), and the run of late images it
 *  paced forgotten with it (`forgetRun`) — once, as a pace that spaced its frames, or a run, goes:
 *  reset at every frame while the pace spaces nothing (`scale/scaleTick.ts` `paceDrawn`), the
 *  flight would forget the first miss of a stuck device each frame, and leave ticks out past a
 *  pause (`behind`, `PAUSE_MS`). */
export function resetCadence(c: FrameCap) {
  if (presentsAfter(c.pace) > 0 || c.flight.runs) forgetRun(c.flight)
  resetPace(c.pace)
}

/** The fewest refreshes a drawn frame spans: the cap's, or the pace's where it is slower. */
export const spans = (c: FrameCap) => Math.max(c.floor, c.pace.interval)

/** What the cap reads of the refresh clock (`refreshClock.ts`), its fields loaded in place. */
type Refresh = { readonly display: number; readonly settled: boolean }

/** Whether the display frame that begins at `now` is left out under the cap and the pace: too soon
 *  (`tooSoon`) after the last drawn, the display's refresh (`refresh`) known. */
export function skipsDisplayFrame(c: FrameCap, refresh: Refresh, now: number) {
  return refresh.settled && tooSoon(spans(c), refresh.display, now - c.drawnAt)
}
