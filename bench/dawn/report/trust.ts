// Whether a segment's timers can be believed: a doubt is named, never a silent number. A pass that
// reads zero with work encoded, a timer the driver never wrote, frames left out of the GPU time
// because a pass wrote half its pair or none was read whole, passes whose sum is not the frame, a
// bench timer the engine's own contradicts by more than half a ms, a frame time too dispersed to
// give a median.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { BenchPass, TimerCounts } from '../passes/benchPasses.ts'
import type { NotWholeFrames, RoundNumbers, Spread } from './summary.ts'

/** The most the frame time (the union of the passes' spans) may leave the sum of the passes' booked
 *  times, and the engine's own timer, ms: a stretch booked to no pass (a pass encoded late ran in
 *  an idle an earlier end left) shows against the sum. */
const UNION_LEEWAY_MS = 0.5
/** The most the middle half of the frames may span, as a share of their median. */
const DISPERSION_LIMIT = 0.25

/** The doubts the frames left out of a segment's GPU time raise (`roundNumbers`' `notWhole`): the
 *  frames of more passes than the bench's timer has room for, each pass that wrote one timestamp of
 *  its two, in how many of the `drawn` frames; and no GPU time at all (`frame` none) though frames
 *  were drawn. */
function leftOut(drawn: number, notWhole: NotWholeFrames, frame: Spread | null) {
  const { capacity } = notWhole
  const doubts = capacity
    ? [
        `not whole: ${capacity} of ${drawn} drawn frames held more passes than the bench's timer has timestamps for, those past it untimed: their GPU time left out`,
      ]
    : []
  for (const [name, frames] of Object.entries(notWhole.half))
    doubts.push(
      `not whole: "${name}" encoded work and wrote one timestamp of its two in ${frames} of ${drawn} drawn frames: their GPU time left out`,
    )
  if (drawn && !frame)
    doubts.push(
      `no GPU time: none of the ${drawn} drawn frames was read whole (${notWhole.engine} held a pass the engine timed whose timestamps the bench could not read${capacity ? `, ${capacity} more passes than the timer's room` : ''})`,
    )
  return doubts
}

/** The doubts a segment's numbers raise, each a sentence naming what and by how much: `timers` how
 *  each pass's timer read over every drawn frame (`timerStates`), `numbers` the segment's GPU time
 *  on the bench's timer and on the engine's, its frames drawn and those not read whole. */
export function timerDoubts(input: {
  passes: readonly BenchPass[]
  timers: ReadonlyMap<string, TimerCounts>
  numbers: Pick<RoundNumbers, 'gpuMs' | 'engineFrameGpuMs' | 'drawn' | 'notWhole'>
}) {
  const doubts: string[] = []
  const { passes, timers, numbers } = input
  const { gpuMs: frame, engineFrameGpuMs: engineFrame } = numbers
  for (const [name, { lost, unknown }] of timers) {
    if (lost)
      doubts.push(
        `timer lost: "${name}" encoded work and had no pair of timestamps in ${lost} frames`,
      )
    else if (unknown)
      doubts.push(
        `unknown: "${name}" has only indirect work and no pair of timestamps in ${unknown} frames: no size, or a lost timer`,
      )
  }
  appendAll(doubts, leftOut(numbers.drawn, numbers.notWhole, frame))
  if (frame) {
    // Means add up where medians do not: the passes' own shares are the frame's, frame by frame.
    const sum = passes.reduce((total, pass) => total + pass.mean, 0)
    const apart = Math.abs(sum - frame.mean)
    if (apart > UNION_LEEWAY_MS)
      doubts.push(
        `passes sum ${sum.toFixed(2)} ms on average, the frame ${frame.mean.toFixed(2)} ms (${apart.toFixed(2)} ms apart)`,
      )
    if (frame.iqr / frame.median > DISPERSION_LIMIT)
      doubts.push(
        `frame time dispersed: the middle half spans ${((frame.iqr / frame.median) * 100).toFixed(0)} % of the median`,
      )
  }
  if (frame && engineFrame && engineFrame.median > 0) {
    const apart = Math.abs(frame.median - engineFrame.median)
    if (apart > UNION_LEEWAY_MS)
      doubts.push(
        `bench timer ${frame.median.toFixed(2)} ms against the engine's ${engineFrame.median.toFixed(2)} ms (${apart.toFixed(2)} ms apart)`,
      )
  }
  return doubts
}
