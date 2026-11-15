// A device whose answers come late, for the pace grid's plays (`paceGrid.fixture.ts`). The grid's
// device answers an image the instant its work ends: the loop's count of the images it runs
// (`gpuFramesInFlight`) is read off the work's end at each tick (`inFlight`, `Shot.workEnd`). The
// engine's device never does: its work-done answer comes through the browser's process and the
// page's main thread, 4.7 ms after the work at the median on the wall page and 20 ms at the 95th
// percentile (`TimeWindow.cadence.answerLateMs`, the submit's way in it). So no grid row sees what
// a late answer does to the loop's admission. This stage moves each frame's answer — the end the
// grid's count reads — later as its work is submitted, never before the answer of the frame before
// it: the device answers in the order it took the work. The display, the queue and the timer's
// samples keep the work's own end (`heardSubmit`).
import { lastAtMost } from '../../../math/src/scalar/search.ts'
import { createStage, type Stage } from './paceGrid.fixture.ts'
import { periodAt } from './paceGridQueue.fixture.ts'

/** When the device answers image `i` whose work ended at `end` ms, on a display refreshing at
 *  `vsyncs`, ms. */
export type Answer = (i: number, end: number, vsyncs: Float64Array) => number

/** How far past a refresh the answer that comes with it lands, ms: in the task after that refresh's
 *  frame, so the tick of that refresh still awaits it and the next one has it. */
const TASK_MS = 0.5
/** The share of images whose answer comes in the tail (`tailed`): over the wall page's 5 % past its
 *  95th percentile. */
const TAIL_SHARE = 1 / 16
/** The golden ratio's turn, which spreads the tail evenly over the images. */
const GOLDEN = 0.618034

/** Answers a fixed `ms` after the work. */
export const late =
  (ms: number): Answer =>
  (_, end) =>
    end + ms

/** Answers on the display's ticks: with the first refresh at or after the work's end, seen by the
 *  tick after it — half a millisecond to a refresh and a half late, half a refresh on average:
 *  4.7 ms at 120 Hz. */
export const onTicks: Answer = (_, end, vsyncs) => {
  const k = lastAtMost(vsyncs, end),
    refresh = vsyncs[k] >= end ? vsyncs[k] : (vsyncs[k + 1] ?? Infinity)
  return refresh + TASK_MS
}

/** Answers `ms` after the work, but one image in sixteen spread evenly over them `tailMs` after
 *  it. */
export const tailed =
  (ms: number, tailMs: number): Answer =>
  (i, end) =>
    end + ((i * GOLDEN) % 1 >= 1 - TAIL_SHARE ? tailMs : ms)

/** The wall page's answers as measured (`TimeWindow.cadence.answerLateMs`): how late past the work,
 *  ms, at a place in the spread of answers — 0.5 at the least, 4.7 at the median, 20 at the 95th
 *  percentile, 25 at the most —, the answers between on the line through them. */
const MEASURED = [
  [0, 0.5],
  [0.5, 4.7],
  [0.95, 20],
  [1, 25],
] as const

/** Answers as the wall page's came (`MEASURED`), image `i` at its place in an even spread of them
 *  (`GOLDEN`): one in twenty past 20 ms, the longest 25 — so past the loop's reading of how late
 *  answers come, the fourth latest of those of the last two seconds, two or three in a hundred. */
export const measured: Answer = (i, end) => {
  const place = (i * GOLDEN) % 1
  let q = 1
  while (MEASURED[q][0] < place) q++
  const [from, low] = MEASURED[q - 1],
    [to, high] = MEASURED[q]
  return end + low + ((place - from) / (to - from)) * (high - low)
}

/** The grid's stage (`createStage`) whose device answers each frame's work when `answer` says,
 *  never before it answered the frame before: the answers of a play, from its first frame. Where
 *  `every`, the GPU timer reads every image, as the engine's does at an automatic render scale
 *  (`prepare/timing.ts` `controllerEvery`): each landing a refresh after its work, as the grid's
 *  samples do (`paceGrid.fixture.ts` `heardSubmit`). */
export async function lateStage(answer: Answer, every = false): Promise<Stage> {
  const stage = await createStage(),
    { queue } = stage.device,
    submit = queue.submit.bind(queue),
    moved = { play: undefined as unknown, next: 0, last: -Infinity }
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    submit(buffers)
    const play = stage.heard.sim
    if (!play) return
    if (moved.play !== play) Object.assign(moved, { play, next: 0, last: -Infinity })
    const { shots, vsyncs, samples } = play
    // The frames submitted so far, in order: a frame holding its submit stops the walk till it is
    // sent, at the next tick, before any frame after it.
    for (; moved.next < shots.length && Number.isFinite(shots[moved.next].workEnd); moved.next++) {
      const shot = shots[moved.next]
      if (every && !shot.sampled) {
        shot.sampled = true
        samples.push({ at: shot.workEnd + periodAt(vsyncs, shot.k), frame: shot })
      }
      moved.last = Math.max(moved.last, answer(moved.next, shot.workEnd, vsyncs))
      shot.workEnd = moved.last
    }
  }
  return stage
}
