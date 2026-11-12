// Whether a segment's timers can be believed: a doubt is named, never a silent number. A pass that
// reads zero with work encoded, a timer the driver never wrote, passes whose sum is not the frame, a bench timer the
// engine's own contradicts by more than half a ms, a frame time too dispersed to give a median.
import type { BenchPass } from '../passes/benchPasses.ts'
import type { Spread } from './summary.ts'

/** The most the frame time (the union of the passes' spans) may leave the sum of the passes' booked
 *  times, and the engine's own timer, ms: a stretch booked to no pass (a pass encoded late ran in
 *  an idle an earlier end left) shows against the sum. */
const UNION_LEEWAY_MS = 0.5
/** The most the middle half of the frames may span, as a share of their median. */
const DISPERSION_LIMIT = 0.25

/** The doubts a segment's numbers raise, each a sentence naming what and by how much. */
export function timerDoubts(input: {
  passes: readonly BenchPass[]
  frame: Spread | null
  engineFrame: Spread | null
}) {
  const doubts: string[] = []
  const { passes, frame, engineFrame } = input
  for (const pass of passes) {
    if (pass.lost)
      doubts.push(
        `timer lost: "${pass.name}" encoded work and had no timestamp in ${pass.lost} frames`,
      )
    else if (pass.unknown)
      doubts.push(
        `unknown: "${pass.name}" has only indirect work and no timestamp in ${pass.unknown} frames: no size, or a lost timer`,
      )
  }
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
