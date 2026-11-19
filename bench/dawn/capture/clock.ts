// The bench's clock: the display time and frame number the frames run on, carried from one call to the next.

/** The display interval the bench's clock advances by, ms: a 120 Hz display. */
export const REFRESH_MS = 1000 / 120

/** The clock and frame number the frames run on, carried from one call to the next. A `frozen` clock gives the page the same
 *  timestamp at every frame: the world's time stands still while its pages load, so that a play starts the animations, the
 *  clip and the exposure from the same instant whatever the loading took. */
export const createClock = () => ({ time: 1000, frame: 0, frozen: false, step: REFRESH_MS })
export type BenchClock = ReturnType<typeof createClock>

/** Moves the clock on by its step — a display interval unless a scenario sets another, ms —, unless it is frozen; the frame number counts either way. */
export function tickClock(clock: BenchClock) {
  if (!clock.frozen) clock.time += clock.step
  clock.frame++
}
