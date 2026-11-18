import { GRID_TOLERANCE } from './refreshClock.ts'
import { SECOND_MS } from './scale/scaleTargets.ts'

/**
 * The frame cap's rule (`maxFrameRate`) on the display's refresh, alone: the fewest refreshes a
 * drawn frame spans under it, and whether a display frame comes too soon. The main view's cadence
 * (`cadence.ts`) reads it with the frames' pace beside it; any other view reads it alone
 * (`capSkips`), so that what holds a view's cap never holds the pace's judges.
 */

/** The fewest refreshes of `period` ms a drawn frame spans for at most `maxFrameRate` frames a
 *  second: a whole number of them, the fastest such rate at or under the cap, within the timer's
 *  tolerance (12 a second: 5 refreshes at 60 Hz, 10 at 120 Hz, 14 at 165 Hz). 1 without a cap. */
export const capFloor = (maxFrameRate: number, period: number) =>
  maxFrameRate > 0 && Number.isFinite(maxFrameRate)
    ? Math.max(1, Math.ceil(SECOND_MS / maxFrameRate / period - GRID_TOLERANCE))
    : 1

/** Whether a frame `since` ms after the last drawn one is too soon for a cap of `floor` refreshes
 *  of `period` ms: under `floor − ½` of them — the half takes the timestamps' jitter. */
export const tooSoon = (floor: number, period: number, since: number) =>
  floor > 1 && since < (floor - 0.5) * period

/** Whether a view capped at `maxFrameRate` leaves out the display frame that begins `since` ms after
 *  its last drawn one, the display refreshing every `period` ms (null until measured, none left
 *  out): the rule of the main view's cap (`skipsDisplayFrame`, `cadence.ts`), for any view. */
export const capSkips = (maxFrameRate: number, period: number | null, since: number) =>
  period !== null && tooSoon(capFloor(maxFrameRate, period), period, since)
