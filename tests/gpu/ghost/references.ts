// The references of the presence law (#1598, `presencePlay.ts`): a world that always stood at a pose
// — the held image of a fresh world of the chart there, its mark shown, on the regime's canvas, at
// the share of the engine's scale the moved world draws that image at, living the play's step —, and
// the pixels round which it is smooth (`smoothOf`). A run opens one a pose its plays read, serves it
// to every play that reads that pose, and lets it go once its last reader took it; a play takes its
// own before its world opens — no two worlds of the proof stand at once — and lets each go once
// read. The rest's, for the plays of the plan's first cadence — the step the soundness pair lived
// —, is the image of that pair's world whose mark shows (`freshPair`), drawn already; for the plays
// of another cadence, a fresh world of their step, drawn at its first take as any other.
import type { ChartMotion, ChartPose } from '../../../bench/kit/charts/chart.ts'
import { smoothOf } from './ghostReading.ts'
import { framesOf, imageAt, shareAt } from './wake.ts'

/** Where a reference stands: its pose, the share of the engine's default scale its world draws at,
 *  the step it lives a frame. */
export interface ReferenceAt {
  pose: ChartPose
  share: number
  stepMs: number
}

/** A world's held image, bottom row first, and whether it held. */
type Drawn = { holds: boolean; image: Uint8Array }

/** A reference: its image, whether its world held, and the pixels round which it is smooth. */
export type Reference = Drawn & { smooth: Uint8Array }

/** The levels a channel may spread by over a pixel's 3 × 3 neighbourhood for a reference to be
 *  smooth round it (`smoothOf`): a surface's own shading and the converged grain of its light move a
 *  few levels across three pixels; an edge — of a shape, a shadow, the sky — moves tens, and a
 *  moving camera softens it against a reference at rest, which is the antialiasing's work and
 *  another chart's proof. */
export const SMOOTH_LEVELS = 6

/** Where a play of `motion` at `cadence` reads its references: at each of `instants`, by its image,
 *  the motion's pose of that image, drawn at the share of scale that image is drawn at
 *  (`shareAt`); and at `rest`, the pose every motion stops at, whole. Both on the cadence's step. */
export function readsOf(
  motion: ChartMotion,
  cadence: number,
  instants: readonly number[],
  scaleStep: number | null,
  rest: ChartPose,
) {
  const frames = framesOf(motion, cadence)
  const stepMs = 1000 / cadence
  const at = new Map<number, ReferenceAt>()
  for (const t of instants) {
    const j = imageAt(t, cadence)
    at.set(j, { pose: motion.at(j / cadence), share: shareAt(j, frames, scaleStep), stepMs })
  }
  const whole: ReferenceAt = { pose: rest, share: 1, stepMs }
  return { at, rest: whole }
}
export type CaseReads = ReturnType<typeof readsOf>

/** One key a place a reference stands at: two reads of one pose, share and step are one
 *  reference. */
const keyOf = ({ pose, share, stepMs }: ReferenceAt) =>
  JSON.stringify([pose.mover, pose.eye, pose.target, share, stepMs])

/**
 * The references of a run whose plays read them at `reads`, one entry a read, on a canvas `width`
 * pixels wide: each drawn by `open` at its first take, served to every take of its place, and let
 * go once the reads of its place are all taken; `drawn`, one drawn already (the rest's), served
 * alike without an opening. How many it opened.
 */
export function referenceStore(
  open: (at: ReferenceAt) => Promise<Drawn>,
  reads: readonly ReferenceAt[],
  width: number,
  drawn?: Drawn & { at: ReferenceAt },
) {
  const readers = new Map<string, number>()
  for (const at of reads) readers.set(keyOf(at), (readers.get(keyOf(at)) ?? 0) + 1)
  const referenceOf = ({ holds, image }: Drawn): Reference => ({
    holds,
    image,
    smooth: smoothOf(image, width, SMOOTH_LEVELS),
  })
  const kept = new Map<string, Reference>()
  if (drawn && readers.has(keyOf(drawn.at))) kept.set(keyOf(drawn.at), referenceOf(drawn))
  let opened = 0
  return {
    /** The truth image at `at`: drawn at its place's first take, let go at its last. */
    async take(at: ReferenceAt) {
      const key = keyOf(at)
      let reference = kept.get(key)
      if (!reference) {
        reference = referenceOf(await open(at))
        opened++
      }
      const left = (readers.get(key) ?? 0) - 1
      readers.set(key, left)
      if (left > 0) kept.set(key, reference)
      else kept.delete(key)
      return reference
    },
    opened: () => opened,
  }
}
export type ReferenceStore = ReturnType<typeof referenceStore>
