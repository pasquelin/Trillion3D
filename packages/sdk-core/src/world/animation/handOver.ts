// HAND-OVER: the numbers a mixer's update hands from one of its functions to the next, written into
// one typed array (`handed`) rather than passed. V8 boxes a number — makes a heap object of it —
// wherever it goes into a call or comes out of one the optimiser did not inline, and the optimiser
// may refuse any call once the function it compiles has inlined enough — an accessor too: a getter
// gives its number back, a setter takes it. A number written into a `Float64Array`, or into a field
// that only ever held numbers, and read back is never boxed in optimised code. So on every path a
// frame runs — a mixer's update, plain and rich, a clock's move and the events it tells, the samples
// and the blends, a graph's states, the bank clocks, the world's walk of its mixers —:
// - an action's numbers are read and written as plain fields (`Action._time`, `_weight`,
//   `_timeScale`, `_layer`, `_fade`), never through its accessors, which stay for a page;
// - a number goes into a call or out of one only through here or through a number-only field of
//   the object the call is given (a graph's `StateRun.left`, `synced.time`), and a function that
//   computes one writes it there rather than giving it back;
// - the scalar helpers of `packages/math` (`clamp`, `saturate`, `wrap`, `mix`) are written as their
//   expressions — `Math.min`, `Math.max`, `%` —, never called;
// - nothing is walked through an iterator — a list by its index —, and no closure, array or object
//   literal is made, but once, on first use;
// - no field or list holds a number among other kinds.
// A slot is written by the caller just before the call that reads it, and read by that call as it
// starts: written again after a call of the caller's that may run other code, which may write the
// slots over — one that tells a listener (`flush`), who may move another clock: a stop's or a
// seek's close, never one a hold keeps (`hold`: an update's, a stop of all's, a scrub's); a write
// of a pose, which may reach a page's setter; a binding made, which samples its reference
// (`Action.bindingOf`). Code V8 has not optimised yet — a path run once in many frames — boxes each
// number it computes whatever the code does: those paths compute few.

/** The slots (`CLIP_AT` …): made once, read and written in place. */
export const handed = new Float64Array(9)

/** Where in its clip a sample reads a track (`sampleAt`), in seconds: an action's time made its
 *  clip time in place (`placeInClip`, `clockOf`). */
export const CLIP_AT = 0
/** A weight handed on: the one a blend's next sum counts (`Blend.add`, `Blend.addDifference`), an
 *  action's sample (`Blends.add`, `sampleTracks`) or its root motion's (`mixerRich.ts`'s
 *  `addRoot`), by its fade (`weighFaded`); the one an action is set to (`Action._weightTo`). */
export const WEIGHED = 1
/** Where an action's clock is set to, in seconds of its time: by a move (`moveAction`), an
 *  advance (`advance`) or a write of its time (`Action._timeTo`). */
export const GOAL = 2
/** The move a walk walks (`walkStretch`), from its action's time `SINCE` to `UNTIL`; `UNTIL` too
 *  where the windows its action holds open are left (`leaveWindows`), and both what an end is read
 *  from (`endsAt`). */
export const SINCE = 3,
  UNTIL = 4
/** The weight the move counted, its action's by its fade (`tellsEvents`, `weighFaded`). */
export const COUNTED = 5
/** The stretch of clip time a walk tells and takes the root motion of, `START` to `STOP`
 *  (`tellEvents`, `endWindows`, `takeStretch`). */
export const START = 6,
  STOP = 7
/** The seconds an action's fade lasts (`Action.fadeIn`, `fadeOut`, `_fadeOut`): a montage's blend
 *  out its update starts hands them here. */
export const FADE = 8
