// The main images on the device as the frame pace sees them (`framePace.ts`): when each is due on
// the display, and the refreshes the loop leaves out behind one that missed its own or ahead of a
// device that has not yet run the last.
import { PAUSE_MS } from './refreshClock.ts'

/** The main images the flight keeps the due of: past the two the loop admits, the held one and an
 *  explicit render. */
const FLIGHT = 4
/** The leads a loop frame's lead is the median of (`Flight.lead`): a few, so that a frame's long
 *  script — a collection, a page loading — moves it not at all and a lasting change is followed
 *  within half of them. */
const LEADS = 8

/**
 * THE MAIN IMAGES ON THE DEVICE (`loop/slot.ts` `sendImage`, `loop/interactiveFrame.ts`): of each
 * main image the device took, the last `FLIGHT` in the order sent, when it is due on the display —
 * its frame's tick and its delay (`presentsAfter` + 1 refreshes), NaN for one no tick began (an
 * explicit render) or the pace does not space —, when the device took it, ms on the CPU clock —
 * the frames' clock, a tick's timestamp —, and its place among the loop's own images (NaN for an
 * explicit render). The device answers them in that order, so the `n` it still runs
 * (`gpuFramesInFlight`) are the newest `n`. State in fields and typed arrays: a frame makes no
 * object.
 */
export function createFlight() {
  return {
    /** The tick the main frame drawn now began at, ms; NaN once its image is sent, or none began. */
    begun: NaN,
    /** The due of the image whose frame holds its submit, and the tick that frame began at
     *  (`loop/slot.ts` `sendImage`). */
    held: NaN,
    heldBegun: NaN,
    /** The dues, sends and places of the last `FLIGHT` images sent, the `sent`-th next; the loop's
     *  own images sent (`places`). */
    dues: new Float64Array(FLIGHT),
    sents: new Float64Array(FLIGHT),
    places: new Float64Array(FLIGHT),
    sent: 0,
    loops: 0,
    /** The ms from a loop frame's tick to its image's send, its lead: the median of the last
     *  `LEADS` sent with their own frame (`flightSent`), NaN before one; those leads, the `leadCount`
     *  -th next, and their sort, in place. */
    lead: NaN,
    leads: new Float64Array(LEADS),
    leadCount: 0,
    sorted: new Float64Array(LEADS),
    /** The images the device answered for, and when the last answer came (`heard`): the image
     *  before the oldest it still runs ended by then; one answered before its due ends a run. */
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

/** A main image the device took at `sentAt` ms, due on the display at `due` ms, its frame `begun`
 *  at a tick (NaN: an explicit render, none of the loop's images). The first loop image begun at or
 *  after the tick the phase last moved at is the phase's `next`. Sent with its own frame — not held
 *  for a slot (`held`) —, its lead joins the last ones (`lead`). */
export function flightSent(f: Flight, due: number, begun: number, sentAt: number, held: boolean) {
  const k = f.sent % FLIGHT,
    place = Number.isFinite(begun) ? f.loops++ : NaN
  f.dues[k] = due
  f.sents[k] = sentAt
  f.places[k] = place
  if (Number.isNaN(f.next) && begun >= f.movedAt) f.next = place
  const lead = sentAt - begun
  if (!held && Number.isFinite(lead)) leadSent(f, lead)
  f.sent++
}

/** A loop frame's `lead` filed, and their median read again (`Flight.lead`): the last `LEADS`
 *  sorted in place, the slots none filled yet last. */
function leadSent(f: Flight, lead: number) {
  f.leads[f.leadCount % LEADS] = lead
  f.leadCount++
  const n = Math.min(f.leadCount, LEADS),
    { sorted } = f
  for (let i = 0; i < LEADS; i++) sorted[i] = i < n ? f.leads[i] : Infinity
  sorted.sort()
  f.lead = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
}

/**
 * The device's answers as the loop reads them, `inFlight` main images still on it, the run's
 * `answers` so far and the dates of its last ones (`loop/imageDelay.ts` `answeredAt`): each image the
 * device answered since the last read judged on when its own answer came (`answered`) — one older
 * than the dates kept on the oldest kept, which came after its own —, and the device's end of the
 * image before the oldest it runs dated by the last (`freed`).
 */
export function heard(f: Flight, inFlight: number, answers: number, dates: Float64Array) {
  const done = f.sent - Math.min(inFlight, f.sent)
  if (done <= f.answered) return
  const first = f.answered
  f.answered = done
  if (!(answers > 0)) return
  const kept = dates.length
  for (let j = Math.max(first, f.sent - FLIGHT); j < done; j++)
    answered(f, j % FLIGHT, dates[Math.max(answers - done + j, answers - kept, 0) % kept])
  f.freed = dates[(answers - 1) % kept]
}

/**
 * The image of slot `k` answered at `at` ms. Before the tick of the refresh it was due at — the
 * tick at which, still on the device, it is late (`behind`) — it was on time, and the run of late
 * images, if one ran, is over (`runs`). At that tick or after, it was late as `behind` would have
 * read it had the tick's callback run before the answer: noted so (`late`, `runs`), where else the
 * run broke at it and the image after moved the phase again. Judged on when the answer came, never
 * on the tick it is read at, a refresh later at most.
 */
function answered(f: Flight, k: number, at: number) {
  const due = f.dues[k],
    place = f.places[k]
  if (at < due) f.runs = false
  else if (at >= due) noteLate(f, place)
}

/** The loop image of `place` late, noted once (`late`): one of a run where it is the first begun on
 *  the phase a miss set (`next`), or right behind a late image of a run. */
function noteLate(f: Flight, place: number) {
  if (place === f.late) return
  f.runs = place === f.next || (f.late === place - 1 && f.runs)
  f.late = place
}

/** The run of late images forgotten with the pace's cadence (`cadence.ts` `resetCadence`): another
 *  display, refresh or frame cap, a timer gone silent, a pace that does not space its frames. */
export function forgetRun(f: Flight) {
  f.late = f.next = f.waits = f.freed = NaN
  f.runs = false
  f.movedAt = Infinity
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
  const n = Math.min(inFlight, f.sent, FLIGHT),
    k = (f.sent - n) % FLIGHT,
    oldest = n > 0 ? f.dues[k] : NaN
  if (!(at >= oldest - 0.5 * period)) {
    f.waits = NaN
    return false
  }
  noteLate(f, f.places[k])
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
 * its images' work `gpu` ms as the pace reads it, on a refresh of `period` ms: its work, sent the
 * loop's lead after its tick (`lead`, measured from tick to send: the page's script before the
 * frame, a frame drawn apart and the engine's own encoding), reaches the device half a refresh or
 * more before the device ends the images it still runs (`inFlight`) — each begun on it as the one
 * before ended, the one before the oldest by its answer (`freed`), each at its own send at the
 * soonest. Where the pace gives its images the most time it may (`loop/interactiveFrame.ts`
 * `waitsForDevice`), the frames of a run are so spaced by the device's own time, the lead of the
 * next beside the work of the last: 63 ms of GPU behind 13 of lead at 120 Hz begun every eight
 * refreshes, each image on an idle device, where the admission of two images alone queued each
 * 43 ms behind the one before. Outside a run the schedule holds the images. NaN anywhere — an
 * explicit render on the device, whose work the pace does not read, no answer or lead yet — says
 * nothing: the admission alone.
 */
export function queues(f: Flight, inFlight: number, at: number, period: number, gpu: number) {
  const n = Math.min(inFlight, f.sent, FLIGHT)
  if (!f.runs || n === 0) return false
  let end = f.freed
  for (let j = f.sent - n; j < f.sent; j++) {
    const k = j % FLIGHT
    end = Number.isNaN(f.places[k]) ? NaN : Math.max(f.sents[k], end) + gpu
  }
  return at + f.lead < end - 0.5 * period
}
