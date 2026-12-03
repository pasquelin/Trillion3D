// The numbers a frame's evaluation hands from one function to the next. V8 boxes a fractional
// number passed to, or returned from, a call it does not inline — a heap allocation each time —, so
// the channels read their time from these registers and write their value into them: a frame of a
// sequence allocates nothing. One evaluation at a time, every register rewritten before it is read.

/** The registers, by the names below. */
export const registers = new Float64Array(8)
/** The time a channel is read at, in seconds of the sequence. */
export const TIME = 0
/** The value a channel gives there. */
export const VALUE = 1
/** The time among the keys, once a lap away is brought back to them (`cycle.ts`). */
export const AT = 2
/** The share of its segment the time stands at. */
export const SHARE = 3
/** The ends of the range the head swept, for the event tracks. */
export const FROM = 4,
  TO = 5
