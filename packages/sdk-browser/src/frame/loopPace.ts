/**
 * How many of the loop's running intervals a gap between two frames may span and still be a
 * frame of a running loop: a frame shown up to this many refreshes late is still one, whose time
 * the world integrates, a longer gap a pause — a still scene the loop slept through, a hidden
 * tab —, no time the scene lived. A ratio of the loop's own
 * interval, not a duration: a loop that really slowed down is followed by this factor per frame,
 * so only the first frame of a sudden slowdown reads as a pause.
 */
const LATE_FRAMES = 4

/**
 * THE LOOP'S ONE PAUSE RULE, read by the world's frames (`../session/world/frames/frames.ts`) on their
 * own clock and unit: `read` says whether the `gap` written before it is a pause (`paused`) and
 * writes the time the frame spans (`span`) — the gap itself, or after a pause one running
 * interval, the frame after a pause counted as one ordinary frame; `ran` files the interval `gap`
 * the loop last ran, what the next gap is judged against — after a pause the last one times the
 * factor, so a loop that slowed down is a pause once. Before any interval is known no gap is a
 * pause. Its numbers lie in fields, read and written in place, never a call's argument or result:
 * a number a call takes or returns is boxed wherever the optimiser does not inline the call, so a
 * frame allocates nothing here (`docs/engine/rules-across-files.md`, "No garbage in a frame").
 */
export function createLoopPace() {
  /** The interval the loop last ran, what the next gap is judged against, in the gaps' unit: NaN
   *  before any. A field, written in place, where a variable the methods share boxes each new one. */
  const loop = { interval: Number.NaN }
  const pace = {
    /** The gap between two frames `read` judges, or the interval `ran` files: written by the
     *  caller ahead of the call. */
    gap: 0,
    /** The time the frame of the last `read` spans, in the gap's unit. */
    span: 0,
    /** Whether the last `read` was a pause. */
    paused: false,
    /** Judges `gap`: whether it is a pause, and the time the frame spans. */
    read() {
      pace.paused = pace.gap > LATE_FRAMES * loop.interval
      pace.span = pace.paused ? loop.interval : pace.gap
    },
    /** The loop ran an interval `gap` long. Two frames within one clock tick measure nothing:
     *  a zero interval would make every later gap a pause. */
    ran() {
      if (pace.gap > 0) loop.interval = pace.paused ? LATE_FRAMES * loop.interval : pace.gap
    },
  }
  return pace
}
