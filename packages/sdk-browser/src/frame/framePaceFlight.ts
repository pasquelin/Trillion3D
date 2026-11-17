// The main images on the device as the frame pace sees them (`framePace.ts`): when each is due on
// the display, and the refreshes the loop leaves out behind one that missed its own.
import { PAUSE_MS } from './refreshClock.ts'

/** The main images the flight keeps the due of: past the two the loop admits, the held one and an
 *  explicit render. */
const FLIGHT = 4

/**
 * THE MAIN IMAGES ON THE DEVICE (`loop/slot.ts` `sendImage`, `loop/interactiveFrame.ts`): when each
 * main image the device took is due on the display — its frame's tick and its delay
 * (`presentsAfter` + 1 refreshes), NaN for one no tick began (an explicit render) or the pace does
 * not space —, the last
 * `FLIGHT` in the order sent. The device answers them in that order, so the `n` it still runs
 * (`gpuFramesInFlight`) are the newest `n`. State in fields and a typed array: a frame makes no
 * object.
 */
export function createFlight() {
  return {
    /** The tick the main frame drawn now began at, ms; NaN once its image is sent, or none began. */
    begun: NaN,
    /** The due of the image whose frame holds its submit (`loop/slot.ts` `sendImage`). */
    held: NaN,
    /** The dues of the last `FLIGHT` images sent, the `sent`-th next. */
    dues: new Float64Array(FLIGHT),
    sent: 0,
    /** The tick the first of a run of misses was seen at (`behind`); NaN while none is. */
    waits: NaN,
    /** The ms the frame begun next waits past its cadence (`behind`), 0 once one began
     *  (`loop/slot.ts` `presentAtSlot`); the refreshes the main images missed since the flight was
     *  made. */
    shift: 0,
    missed: 0,
  }
}

type Flight = ReturnType<typeof createFlight>

/** A main image the device took, due on the display at `due` ms. */
export function flightSent(f: Flight, due: number) {
  f.dues[f.sent % FLIGHT] = due
  f.sent++
}

/**
 * Whether the loop leaves out the tick `at` behind a main image that missed its refresh, on a
 * refresh of `period` ms (`loop/interactiveFrame.ts` `waitsForDevice`): the oldest of the
 * `inFlight` main images the device still runs is at or past the tick of the refresh it was due at
 * — shown at the next one at the soonest. Its due and those of the images behind it move to that
 * refresh, a whole number of them (`missed` counts them), and the frame begun next waits as long
 * past its cadence (`shift`, which the pace's skip reads): one miss costs the refreshes it is late,
 * once, and the images after it are shown on the phase it set — where frames begun on the old one
 * queued behind it, each late, then caught up two images a refresh apart. Judged at the refresh's
 * own tick: an image on time ends its margin before it (`framePaceLaw.ts` `FRAME_MARGIN_MS`), and
 * the answer of one that ends in that margin is a miss of a refresh that costs one. A pause
 * (`PAUSE_MS`) after the first miss of a run, the device answering nothing, no tick is left out: a
 * work-done answer that never comes.
 */
export function behind(f: Flight, inFlight: number, at: number, period: number) {
  const n = Math.min(inFlight, f.sent, FLIGHT),
    oldest = n > 0 ? f.dues[(f.sent - n) % FLIGHT] : NaN
  if (!(at >= oldest - 0.5 * period)) {
    f.waits = NaN
    return false
  }
  if (Number.isNaN(f.waits)) f.waits = at
  if (at - f.waits >= PAUSE_MS) return false
  const by = Math.round((at - oldest) / period) + 1
  for (let k = f.sent - n; k < f.sent; k++) f.dues[k % FLIGHT] += by * period
  f.held += by * period
  f.shift += by * period
  f.missed += by
  return true
}
