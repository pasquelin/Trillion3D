// The main images on the device as the frame pace sees them (`framePace.ts`): when each is due on
// the display, and the refreshes the loop leaves out behind one that missed its own or ahead of a
// device that has not yet run the last.
import { PAUSE_MS } from './refreshClock.ts'

/** The main images the flight keeps the due of: past the two the loop admits, the held one and an
 *  explicit render. */
const FLIGHT = 4

/**
 * THE MAIN IMAGES ON THE DEVICE (`loop/slot.ts` `sendImage`, `loop/interactiveFrame.ts`): of each
 * main image the device took, the last `FLIGHT` in the order sent, when it is due on the display —
 * its frame's tick and its delay (`presentsAfter` + 1 refreshes), NaN for one no tick began (an
 * explicit render) or the pace does not space —, the tick its frame began at and its place among
 * the loop's own images (NaN for an explicit render). The device answers them in that order, so the
 * `n` it still runs (`gpuFramesInFlight`) are the newest `n`. State in fields and typed arrays: a
 * frame makes no object.
 */
export function createFlight() {
  return {
    /** The tick the main frame drawn now began at, ms; NaN once its image is sent, or none began. */
    begun: NaN,
    /** The due of the image whose frame holds its submit, and the tick that frame began at
     *  (`loop/slot.ts` `sendImage`). */
    held: NaN,
    heldBegun: NaN,
    /** The dues, begins and places of the last `FLIGHT` images sent, the `sent`-th next; the loop's
     *  own images sent (`places`). */
    dues: new Float64Array(FLIGHT),
    begins: new Float64Array(FLIGHT),
    places: new Float64Array(FLIGHT),
    sent: 0,
    loops: 0,
    /** The images the device answered for, and the tick the last answer was seen at: the image
     *  before the oldest it still runs ended by then (`heard`), one answered before its due ending a
     *  run. */
    answered: 0,
    freed: NaN,
    /** The loop image last seen on the device past its due, by its place (`places`), NaN before
     *  any; whether it is one of a run (`behind`). The place of the first loop image begun at or
     *  after the tick the phase last moved at (`movedAt`), NaN till one is. */
    late: NaN,
    runs: false,
    next: NaN,
    movedAt: Infinity,
    /** The tick the first of a run of misses was seen at (`behind`); NaN while none is. */
    waits: NaN,
    /** The ms the frame begun next waits past its cadence (`behind`), 0 once one began
     *  (`loop/slot.ts` `presentAtSlot`); the refreshes the phase moved by since the flight was
     *  made, a miss of the images' at a time. */
    shift: 0,
    missed: 0,
  }
}

type Flight = ReturnType<typeof createFlight>

/** A main image the device took, due on the display at `due` ms, its frame `begun` at a tick (NaN:
 *  an explicit render, none of the loop's images). The first loop image begun at or after the tick
 *  the phase last moved at is the phase's `next`. */
export function flightSent(f: Flight, due: number, begun: number) {
  const k = f.sent % FLIGHT,
    place = Number.isFinite(begun) ? f.loops++ : NaN
  f.dues[k] = due
  f.begins[k] = begun
  f.places[k] = place
  if (Number.isNaN(f.next) && begun >= f.movedAt) f.next = place
  f.sent++
}

/** The device's answers as the loop reads them at the tick `at`, `inFlight` main images still on
 *  it, on a refresh of `period` ms: a new answer seen, the image it answered for ended by `at`
 *  (`freed`); one gone before the tick of the refresh it was due at was on time, and the run of
 *  late images, if one ran, is over (`runs`). */
function heard(f: Flight, inFlight: number, at: number, period: number) {
  const answered = f.sent - Math.min(inFlight, f.sent)
  if (answered <= f.answered) return
  for (let j = Math.max(f.answered, f.sent - FLIGHT); j < answered; j++)
    if (at < f.dues[j % FLIGHT] - 0.5 * period) f.runs = false
  f.answered = answered
  f.freed = at
}

/**
 * Whether the loop leaves out the tick `at` behind a main image that missed its refresh, on a
 * refresh of `period` ms (`loop/interactiveFrame.ts` `waitsForDevice`): the oldest of the
 * `inFlight` main images the device still runs is at or past the tick of the refresh it was due at
 * — shown at the next one at the soonest —, and its miss moves the phase. Its due and those of the
 * images behind it move to that refresh, a whole number of them (`missed` counts them), and the
 * frame begun next waits as long past its cadence (`shift`, which the pace's skip reads): one miss
 * costs the refreshes it is late, once, and the images after it are shown on the phase it set —
 * where frames begun on the old one queued behind it, each late, then caught up two images a
 * refresh apart. Judged at the refresh's own tick: an image on time ends its margin before it
 * (`framePaceLaw.ts` `FRAME_MARGIN_MS`), and the answer of one that ends in that margin is a miss
 * of a refresh that costs one. A pause (`PAUSE_MS`) after the first miss of a run, the device
 * answering nothing, no tick is left out: a work-done answer that never comes.
 *
 * A miss moves the phase only where the phase can hold. While the pace may still give its images
 * more time, every miss moves it: the images stay on one delay, and the frames the moves leave late
 * are what the pace slows on — 37 ms stepping to 48.1 at 120 Hz shows one change of delay. Where
 * it gives them the most it may (`pinned`, read at each tick), no slower schedule comes for a run:
 * the first loop image begun on the phase a miss set (`next`), late on it too — the schedule holds
 * no image of the device's, whether each runs slower than the cadence or longer than the delay —,
 * and each loop image right behind a late one of a run. Such an image is shown as its work ends:
 * its due goes, and it moves no phase, now or once the pace may slow again — the images begun from
 * then on are judged on their own dues. Moved at each, every image held the frame after it till the
 * device ran it out, a frame costing its CPU and its GPU in turn rather than the longer of the two:
 * 63 ms of GPU behind 13 of CPU at 120 Hz, held to four refreshes, begun ten refreshes apart; 30
 * behind 20, six and four in turn. The device's own time then spaces the frames (`queues`).
 */
export function behind(f: Flight, inFlight: number, at: number, period: number, pinned: boolean) {
  heard(f, inFlight, at, period)
  const n = Math.min(inFlight, f.sent, FLIGHT),
    k = (f.sent - n) % FLIGHT,
    oldest = n > 0 ? f.dues[k] : NaN
  if (!(at >= oldest - 0.5 * period)) {
    f.waits = NaN
    return false
  }
  const place = f.places[k]
  if (place !== f.late) {
    f.runs = place === f.next || (f.late === place - 1 && f.runs)
    f.late = place
  }
  if (pinned && f.runs) {
    f.dues[k] = NaN
    f.waits = NaN
    return false
  }
  if (Number.isNaN(f.waits)) f.waits = at
  if (at - f.waits >= PAUSE_MS) return false
  const by = Math.round((at - oldest) / period) + 1
  for (let j = f.sent - n; j < f.sent; j++) f.dues[j % FLIGHT] += by * period
  f.held += by * period
  f.shift += by * period
  f.missed += by
  f.movedAt = at
  f.next = NaN
  return true
}

/**
 * Whether a frame begun at the tick `at` in a run of late images (`runs`) would wait on the device,
 * its images' work `gpu` ms and its lead `cpu` ms as the pace reads them, on a refresh of `period`
 * ms: its work submitted half a refresh or more before the device ends the images it still runs
 * (`inFlight`), each begun on the device as the one before ended — the one before the oldest by the
 * tick its answer was seen at (`freed`), each at its own submit at the soonest, its frame's tick and
 * the lead. Where the pace gives its images the most time it may (`loop/interactiveFrame.ts`
 * `waitsForDevice`), the frames of a run are so spaced by the device's own time, the lead of the
 * next beside the work of the last: 63 ms of GPU behind 13 of CPU at 120 Hz begun every eight
 * refreshes, each image on an idle device, where the admission of two images alone queued each
 * 43 ms behind the one before. Outside a run the schedule holds the images, and the answers, late
 * by milliseconds and seen at the ticks, would only hold frames back. NaN anywhere — an explicit
 * render on the device, no answer yet — says nothing: the admission alone.
 */
export function queues(
  f: Flight,
  inFlight: number,
  at: number,
  period: number,
  gpu: number,
  cpu: number,
) {
  const n = Math.min(inFlight, f.sent, FLIGHT)
  if (!f.runs || n === 0) return false
  let end = f.freed
  for (let j = f.sent - n; j < f.sent; j++) end = Math.max(f.begins[j % FLIGHT] + cpu, end) + gpu
  return at + cpu < end - 0.5 * period
}
