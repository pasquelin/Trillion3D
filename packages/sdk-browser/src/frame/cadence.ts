import { createFramePace, refreshPace, resetPace } from './framePace.ts'
import { GRID_TOLERANCE } from './refreshClock.ts'
import { SECOND_MS } from './scale/scaleTargets.ts'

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
 * hold it, a refresh fewer where a small step of the scale holds that.
 *
 * State in an object's fields, stored in place: a frame boxes no number.
 */
export function createFrameCap(maxFrameRate = Infinity) {
  return {
    /** The page's frame cap, frames a second (`WorldOptions.maxFrameRate`): none when infinite. */
    maxFrameRate,
    /** The fewest display frames a drawn frame spans under the cap (`capFloor`). */
    floor: 1,
    /** The fewest display frames a drawn frame spans by the frames' cost (`framePace.ts`). */
    pace: createFramePace(),
    /** When the last display frame the loop drew began, ms (its rAF timestamp). */
    drawnAt: Number.NaN,
  }
}

export type FrameCap = ReturnType<typeof createFrameCap>

/** The fewest refreshes of `period` ms a drawn frame spans for at most `maxFrameRate` frames a
 *  second: a whole number of them, the fastest such rate at or under the cap, within the timer's
 *  tolerance (12 a second: 5 refreshes at 60 Hz, 10 at 120 Hz, 14 at 165 Hz). 1 without a cap. */
const capFloor = (maxFrameRate: number, period: number) =>
  maxFrameRate > 0 && Number.isFinite(maxFrameRate)
    ? Math.max(1, Math.ceil(SECOND_MS / maxFrameRate / period - GRID_TOLERANCE))
    : 1

/** The cap read again on a refresh of `period` ms, the pace measured anew — or, `followed` from
 *  another measured refresh, judged anew on it from the costs it kept (`refreshPace`). */
export function resetFrameCap(c: FrameCap, period: number, followed = false) {
  c.floor = capFloor(c.maxFrameRate, period)
  if (followed) refreshPace(c.pace, period)
  else resetPace(c.pace)
}

/** The fewest refreshes a drawn frame spans: the cap's, or the pace's where it is slower. */
export const spans = (c: FrameCap) => Math.max(c.floor, c.pace.interval)

/** Whether a frame `since` ms after the last drawn one is too soon for a cap of `floor` refreshes
 *  of `period` ms: under `floor − ½` of them — the half takes the timestamps' jitter. */
const tooSoon = (floor: number, period: number, since: number) =>
  floor > 1 && since < (floor - 0.5) * period

/** Whether a view capped at `maxFrameRate` leaves out the display frame that begins `since` ms after
 *  its last drawn one, the display refreshing every `period` ms (null until measured, none left
 *  out): the rule of the main view's cap (`skipsDisplayFrame`), for any view. */
export const capSkips = (maxFrameRate: number, period: number | null, since: number) =>
  period !== null && tooSoon(capFloor(maxFrameRate, period), period, since)

/** What the cap reads of the refresh clock (`refreshClock.ts`), its fields loaded in place. */
type Refresh = { readonly display: number; readonly settled: boolean }

/** Whether the display frame that begins at `now` is left out under the cap and the pace: too soon
 *  (`tooSoon`) after the last drawn, the display's refresh (`refresh`) known. */
export function skipsDisplayFrame(c: FrameCap, refresh: Refresh, now: number) {
  return refresh.settled && tooSoon(spans(c), refresh.display, now - c.drawnAt)
}
