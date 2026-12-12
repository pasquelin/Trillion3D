// Whether the image a world's canvas holds after a frame is that frame's pose's, read from the frames
// a proof's engine recorded (`referenceWorld.ts`, `FrameProbe`): what a proof reads after a pose it
// did not hold (`mirrorPillarsPage.ts`).
import {
  SHOWN_FRAME_VERDICTS,
  type FrameVerdict,
} from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { sameRange } from '../../../packages/math/src/matrix/matrixElements.ts'

/** A frame as a proof's engine recorded it: its verdict and its camera's view-projection. */
export interface FrameSeen {
  readonly verdict: string | null
  readonly camera: readonly number[]
}

/** The verdicts of a frame that put an image drawn at its own pose on the canvas: shown with it
 *  (`SHOWN_FRAME_VERDICTS`), or drawn for its slot, which a capture sends before it reads
 *  (`drawnOwed`). */
const ON_CANVAS = new Set<string>([...SHOWN_FRAME_VERDICTS, 'drawnOwed'] satisfies FrameVerdict[])

/** The same camera: the same view-projection to the bit. */
const sameCamera = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && sameRange(a, b, a.length)

/**
 * Whether the canvas holds the pose of the last of `frames`: that frame put its image there; or it
 * held the image before to the bit (`still`) and the last frame that put one there was drawn from
 * the same camera. Any other verdict leaves the image of another frame — withheld, not drawn, held
 * on the device —, which may be of another pose: none.
 */
export function shownAtItsPose(frames: readonly FrameSeen[]): boolean {
  const last = frames.at(-1)
  if (!last) return false
  if (ON_CANVAS.has(last.verdict ?? '')) return true
  if (last.verdict !== 'still') return false
  for (let k = frames.length - 2; k >= 0; k--)
    if (ON_CANVAS.has(frames[k]!.verdict ?? '')) return sameCamera(frames[k]!.camera, last.camera)
  return false
}
