// A display, one GPU queue and the browser's order at a tick, which owe nothing to the engine's
// pace, for the pace grids (`paceGrid*.test.ts`) and the device's played display
// (`tests/gpu/frame/playedQueue.ts`).
//
// - The display refreshes on its own clock (`display`): its refreshes' times, and for each the
//   timestamps the page's animation frame runs at — none on a hidden page or a refresh a browser
//   leaves out, one, or two for a tick run twice.
// - The queue runs every submit's work in submit order, each for its cost, after the work submitted
//   before it (`run`): a frame's own work, its image's present riding in it where it takes the
//   canvas itself; a present on its own is a submit too, `PRESENT_MS` of it.
// - A canvas texture taken is handed to the display by the rendering update that follows the task
//   that took it (`handOver`), and shown at the first refresh after that update once the work that
//   wrote it has ended (`showAll`) — the first the display shows the page at: a browser that gives
//   the page every other refresh may compose it at those alone (`Events.cap.onTicks`). Of two
//   images ready by one refresh the later is shown and the earlier is never seen.
// - THE BROWSER'S ORDER AT A TICK, as the loop draws (`schedule/frameScheduler.ts`,
//   `tickInOrder`): the animation frame's callbacks — the loop's, then the page's: a frame still
//   owed from the tick before drawn first, the slot's presents and a held frame's release
//   (`loop/interactiveFrame.ts` `skipsWebgpuFrame`), the loop's frame there where its image goes on
//   the canvas with it —; the rendering update, which hands the display what they put on the
//   canvas; then, where the loop's frame waits for a later tick's slot (`drawsAfterUpdate`), that
//   frame in a task of its own, its script and its hooks, whatever it puts on the canvas handed by
//   the update of the first refresh once that task ended (`updateAfter`), whose callbacks wait for
//   the main thread. One model for the grids (`paceGrid.fixture.ts` `tick`,
//   `paceGridExplicit.test.ts`) and the device's played display, which hears these tasks as the
//   page runs them.
import {
  beginsAfterUpdate,
  drawsAfterUpdate,
  holdsWebgpuFrame,
  skipsWebgpuFrame,
} from './loop/interactiveFrame.ts'
import type { WebgpuPagesRuntime } from './backend/runtime.ts'

/** A present's own GPU time, ms: the display colour composed onto the canvas, a full-screen pass
 *  that the image's own timed work leaves out. */
export const PRESENT_MS = 0.25

/** The loop's tick on `rt` in the browser's order, through the loop's own calls, for a grid that
 *  plays them: `update` where the rendering update comes between the tick's callbacks and its frame
 *  (`drawsAfterUpdate`, the frame dated again as its task begins: `beginsAfterUpdate`), `draw` the
 *  frame where one is drawn (`session/interactive.ts`). Whether one was. A frame still owed at the
 *  next tick, which the scheduler draws first there, never is: a grid runs the frame's task before
 *  the next tick's callbacks, as a browser does a task the callbacks posted, as a rule. */
export function tickInOrder(rt: WebgpuPagesRuntime, update: () => void, draw: () => void) {
  if (skipsWebgpuFrame(rt)) return false
  if (drawsAfterUpdate(rt)) {
    update()
    beginsAfterUpdate(rt)
  }
  if (holdsWebgpuFrame(rt)) return false
  draw()
  return true
}

/** A display: when each refresh comes, ms, the timestamps the page's animation frame runs at for
 *  each, and whether the display shows the page's images at each (`showAll`). */
export type Display = {
  vsyncs: Float64Array
  ticks: readonly (readonly number[])[]
  shows: readonly boolean[]
}

/** What a display does in a session, from `at` ms: refresh at `hz` (`rate`); give the page every
 *  `every`-th refresh only (`cap`, a browser capping the page's ticks), and show its images at
 *  those alone where `onTicks` (a browser composing the page at that rate too: the display shows
 *  nothing new between them); run one tick `by` ms late (`late`) or twice (`twice`); give no tick
 *  for `ms` (`hidden`, a hidden page). */
export type Events = {
  rate?: { at: number; hz: number }
  cap?: { at: number; every: number; onTicks?: boolean }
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
    twiceAt = from(twice?.at),
    leftOut = (k: number) =>
      cap !== undefined && capped >= 0 && k >= capped && (k - capped) % cap.every !== 0
  const ticks = times.map((t, k) => {
    if (hidden && t >= hidden.at && t < hidden.at + hidden.ms) return []
    if (leftOut(k)) return []
    if (late && k === lateAt) return [t + late.by]
    return k === twiceAt ? [t, t] : [t]
  })
  const shows = times.map((_, k) => !(cap?.onTicks && leftOut(k)))
  return { vsyncs: Float64Array.from(times), ticks, shows }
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
  /** Whether its GPU time is filed through the engine's timer cadence, and the timer's round it
   *  opened in (`prepare/timing.ts` `beginTimingFrame`), -1 for none; whether its frame was drawn
   *  as one of the pace's paced frames (`ScaleControl.paced`), its time the pace's. */
  sampled: boolean
  round: number
  paced: boolean
  /** Whether its frame was drawn in a task after its tick's rendering update (`tickInOrder`). */
  posted: boolean
  /** Whether its frame held its submit, and how long past its CPU time it was sent, ms. */
  held: boolean
  heldMs: number
  cpuEnd: number
  /** When its work was submitted and when it ended, ms. */
  workAt: number
  workEnd: number
  /** How many times it was put on the canvas; its first put: handed by the rendering update of
   *  refresh `task`'s tick, ready at `end` ms, the `order`-th of the run. */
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
  round: -1,
  paced: false,
  posted: false,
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

/** The images put on the canvas in a task (`handed`) handed to the display by a rendering update at
 *  `at` ms or after — none before —, that of refresh `task`'s tick where it is not the tick of the
 *  task that put them (`updateAfter`); the list emptied for the next. */
export function handOver(handed: Shot[], at: number, task = -1) {
  for (const shot of handed) {
    shot.end = Math.max(shot.end, at)
    shot.task = Math.max(shot.task, task)
  }
  handed.length = 0
}

/** The refresh whose rendering update hands what a task after the update of refresh `tick`, ended
 *  at `at` ms, put on the canvas, on a display refreshing at `vsyncAt`: the next one's, its
 *  callbacks waiting for the task — late where it ran past that refresh, none where it ran past the
 *  one after too (`paceGrid.fixture.ts` `play`): the last that came by its end. */
export function updateAfter(vsyncAt: (refresh: number) => number, at: number, tick: number) {
  let refresh = tick + 1
  while (vsyncAt(refresh + 1) <= at + 1e-9) refresh++
  return refresh
}

/** The images scanned back from the last drawn: one whose work may still run, one a slot names. */
const RECENT = 16

/** The loop's images whose work was submitted before `now` ms and still runs. */
export function inFlight(shots: readonly Shot[], now: number) {
  let n = 0
  for (let i = shots.length - 1; i >= 0 && i >= shots.length - RECENT; i--)
    if (shots[i].workAt < now && shots[i].workEnd > now) n++
  return n
}

/** The image whose slot was due at `due` ms: the oldest not yet on the canvas, else the last; none
 *  for a due no image has. */
export function dueOf(shots: readonly Shot[], due: number) {
  let last: Shot | undefined
  for (let i = Math.max(0, shots.length - RECENT); i < shots.length; i++) {
    const shot = shots[i]
    if (!(Math.abs(shot.due - due) <= 1e-6)) continue
    if (shot.presents === 0) return shot
    last = shot
  }
  return last
}

/** The refresh each image put on the canvas is shown at (`Shot.shown`): the first after the tick
 *  whose update hands it once its work and that update (`end`, which its hand-over raises) have
 *  come, and one the display shows the page at (`Display.shows`, every refresh where none is
 *  given); of two ready by one refresh, the one put later is shown, the other never. */
export function showAll(shots: readonly Shot[], vsyncs: Float64Array, shows?: readonly boolean[]) {
  const placed = shots.filter((shot) => shot.presents > 0).sort((a, b) => a.order - b.order)
  for (const shot of placed) {
    let v = shot.task + 1
    while (v < vsyncs.length && (vsyncs[v] < shot.end - 1e-9 || shows?.[v] === false)) v++
    shot.shown = v < vsyncs.length ? v : NaN
  }
  for (let j = 0; j + 1 < placed.length; j++)
    if (placed[j].shown === placed[j + 1].shown) placed[j].shown = NaN
}
