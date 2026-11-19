// A display and one GPU queue that owe nothing to the engine's pace, for the pace grid
// (`paceGrid*.test.ts`) and the device's played display (`tests/gpu/frame/playedDisplay.ts`).
//
// - The display refreshes on its own clock (`display`): its refreshes' times, and for each the
//   timestamps the page's animation frame runs at — none on a hidden page or a refresh a browser
//   leaves out, one, or two for a tick run twice.
// - The queue runs every submit's work in submit order, each for its cost, after the work submitted
//   before it (`run`): a frame's own work, its image's present riding in it where it takes the
//   canvas itself; a present on its own is a submit too, `PRESENT_MS` of it.
// - A canvas texture taken in a refresh's task is handed over as that task ends, and shown at the
//   first refresh after the task once the work that wrote it has ended (`showAll`). Of two images
//   ready by one refresh the later is shown and the earlier is never seen.
// - The GPU timer samples an image as the engine's does (`sampled`).
import { READER_EVERY } from '../diagnostic/time/gpu/cadence.ts'

/** A present's own GPU time, ms: the display colour composed onto the canvas, a full-screen pass
 *  that the image's own timed work leaves out. */
export const PRESENT_MS = 0.25

/** A display: when each refresh comes, ms, and the timestamps the page's animation frame runs at
 *  for each. */
export type Display = { vsyncs: Float64Array; ticks: readonly (readonly number[])[] }

/** What a display does in a session, from `at` ms: refresh at `hz` (`rate`); give the page every
 *  `every`-th refresh only (`cap`, a browser capping the page's ticks); run one tick `by` ms late
 *  (`late`) or twice (`twice`); give no tick for `ms` (`hidden`, a hidden page). */
export type Events = {
  rate?: { at: number; hz: number }
  cap?: { at: number; every: number }
  late?: { at: number; by: number }
  twice?: { at: number }
  hidden?: { at: number; ms: number }
}

/** A display refreshing `hz` times a second for `seconds`, with `events`. */
export function display(hz: number, seconds: number, events: Events = {}): Display {
  const times: number[] = []
  for (let t = 0, period = 1000 / hz; t < seconds * 1000; t += period) {
    times.push(t)
    if (events.rate && t >= events.rate.at) period = 1000 / events.rate.hz
  }
  const from = (at = Infinity) => times.findIndex((t) => t >= at),
    { cap, late, twice, hidden } = events,
    capped = from(cap?.at),
    lateAt = from(late?.at),
    twiceAt = from(twice?.at)
  const ticks = times.map((t, k) => {
    if (hidden && t >= hidden.at && t < hidden.at + hidden.ms) return []
    if (cap && capped >= 0 && k >= capped && (k - capped) % cap.every !== 0) return []
    if (late && k === lateAt) return [t + late.by]
    return k === twiceAt ? [t, t] : [t]
  })
  return { vsyncs: Float64Array.from(times), ticks }
}

/** The display's period at refresh `k`, ms. */
export const periodAt = (vsyncs: Float64Array, k: number) =>
  vsyncs[Math.min(k + 1, vsyncs.length - 1)] - vsyncs[Math.min(k, vsyncs.length - 2)]

/** One image a run drew, as the queue and the display place it. */
export type Shot = {
  /** The refresh its frame began at, and its timestamp, ms: the time its world shows. */
  k: number
  at: number
  /** Its GPU time and the main thread's time from its tick to its submit (its CPU lead), ms. */
  gpu: number
  lead: number
  /** The pace's `presentsAfter` and measured refresh as the image was composed; when its slot was
   *  due, ms, as the engine's slot recorded it (`presentDue`, then `OwedImage.due`), NaN for an
   *  image with no slot — the name a present of it carries. */
  after: number
  refresh: number | null
  due: number
  /** Whether its GPU time is filed through the engine's timer cadence; whether its frame was drawn
   *  as one of the pace's paced frames (`ScaleControl.paced`), its time the pace's; whether the
   *  pace read its costs rising as it began (`ScaleControl.rising`). */
  sampled: boolean
  paced: boolean
  rising: boolean
  /** Whether its frame held its submit, and how long past its CPU time it was sent, ms. */
  held: boolean
  heldMs: number
  cpuEnd: number
  /** When its work was submitted and when it ended, ms. */
  workAt: number
  workEnd: number
  /** How many times it was put on the canvas; its first put: in the task of refresh `task`, ready
   *  at `end` ms, the `order`-th of the run. */
  presents: number
  task: number
  end: number
  order: number
  /** The refresh it is shown at; NaN for never. */
  shown: number
}

/** An image begun at refresh `k`, timestamp `at`, of `gpu` ms behind a lead of `lead` ms, composed
 *  under a pace that put it `after` refreshes on, on a refresh measured `refresh` ms. */
export const shotOf = (
  k: number,
  at: number,
  gpu: number,
  lead: number,
  after: number,
  refresh: number | null,
): Shot => ({
  k,
  at,
  gpu,
  lead,
  after,
  refresh,
  due: NaN,
  sampled: false,
  paced: false,
  rising: false,
  held: false,
  heldMs: 0,
  cpuEnd: NaN,
  workAt: NaN,
  workEnd: NaN,
  presents: 0,
  task: -1,
  end: NaN,
  order: 0,
  shown: NaN,
})

/** Whether image `i` is sampled, the last one sampled `clock.sampled`: while its costs are `wanted`,
 *  `READER_EVERY` images after the last, or the one right after it
 *  (`../diagnostic/time/gpu/admission.ts`) — `every` one where they are asked so
 *  (`prepare/timing.ts`). */
export function sampled(clock: { sampled: number }, i: number, wanted: boolean, every: boolean) {
  if (!wanted) return false
  if (every || i - clock.sampled >= READER_EVERY) {
    clock.sampled = i
    return true
  }
  return i === clock.sampled + 1
}

/** The images whose work may still run on the device, scanned back from the last drawn. */
export const RECENT = 16

/** The loop's images the device still answers for at `now` ms: submitted by then — a submit that
 *  ended the main thread's task at the very time a tick then runs is on the device — and whose
 *  answer, `answer` ms after their work ends, has not come. */
export function inFlight(shots: readonly Shot[], now: number, answer = 0) {
  let n = 0
  for (let i = shots.length - 1; i >= 0 && i >= shots.length - RECENT; i--)
    if (shots[i].workAt <= now && shots[i].workEnd + answer > now) n++
  return n
}

/** The device's answers for the loop's images by `now` ms, each `answer` ms after its work ended
 *  — in the order the queue ran them —, written into the run as the engine's own count and dates
 *  them (`ImageDelay.answers`, `answeredAt`). */
export function answeredBy(
  shots: readonly Shot[],
  now: number,
  answer: number,
  run: { answers: number; answeredAt: Float64Array },
) {
  let n = 0
  for (const shot of shots) {
    const at = shot.workEnd + answer
    if (!(at <= now)) continue
    run.answeredAt[n % run.answeredAt.length] = at
    n++
  }
  run.answers = n
}

/** The device's one queue: when its work ends, ms, and the puts on the canvas so far. */
export const createQueue = () => ({ free: 0, puts: 0 })
export type Queue = ReturnType<typeof createQueue>

/** Work of `cost` ms submitted at `at` ms, after all submitted before it: when it ends. */
export const run = (queue: Queue, at: number, cost: number) =>
  (queue.free = Math.max(at, queue.free) + cost)

/** `shot` put on the canvas in the task of refresh `task` by work that ends at `end` ms: its first
 *  put places it, each other one counts. Whether it was its first. */
export function put(queue: Queue, shot: Shot, task: number, end: number) {
  if (shot.presents++) return false
  shot.task = task
  shot.end = end
  shot.order = ++queue.puts
  return true
}

/** The refresh each image put on the canvas is shown at (`Shot.shown`): the first after its task
 *  once its work and its task (`end`, which the task's end raises) have ended; of two ready by one
 *  refresh, the one put later is shown, the other never. */
export function showAll(shots: readonly Shot[], vsyncs: Float64Array) {
  const placed = shots.filter((shot) => shot.presents > 0).sort((a, b) => a.order - b.order)
  for (const shot of placed) {
    let v = shot.task + 1
    while (v < vsyncs.length && vsyncs[v] < shot.end - 1e-9) v++
    shot.shown = v < vsyncs.length ? v : NaN
  }
  for (let j = 0; j + 1 < placed.length; j++)
    if (placed[j].shown === placed[j + 1].shown) placed[j].shown = NaN
}
