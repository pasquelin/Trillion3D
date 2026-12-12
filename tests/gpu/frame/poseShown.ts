// Whether the image a world's canvas holds after a frame is that frame's pose's, read from the frames
// a proof's engine recorded (`referenceWorld.ts`, `FrameProbe`): what a proof reads after a pose it
// did not hold (`mirrorPillarsPage.ts`).
import { CANVAS_FRAME_VERDICTS } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { sameRange } from '../../../packages/math/src/matrix/matrixElements.ts'

/** The verdicts of a frame whose image of its pose the canvas holds, read as text. */
const ON_CANVAS: ReadonlySet<string> = CANVAS_FRAME_VERDICTS

/** A frame as a proof's engine recorded it: its verdict and its camera's view-projection. */
export interface FrameSeen {
  readonly verdict: string | null
  readonly camera: readonly number[]
}

/** The same camera: the same view-projection to the bit. */
const sameCamera = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && sameRange(a, b, a.length)

/**
 * The frame of `frames` that drew the image the canvas holds at the pose of the last of them: the last
 * frame, where it put its image there; or, where it held the image before to the bit (`still`), the
 * last frame that put one there, drawn from the same camera. Any other verdict leaves the image of
 * another frame — withheld, not drawn, held on the device —, which may be of another pose: none, -1.
 */
export function shownFrame(frames: readonly FrameSeen[]): number {
  const last = frames.at(-1)
  if (!last) return -1
  if (ON_CANVAS.has(last.verdict ?? '')) return frames.length - 1
  if (last.verdict !== 'still') return -1
  for (let k = frames.length - 2; k >= 0; k--)
    if (ON_CANVAS.has(frames[k]!.verdict ?? ''))
      return sameCamera(frames[k]!.camera, last.camera) ? k : -1
  return -1
}

/** Whether the canvas holds the pose of the last of `frames` (`shownFrame`). */
export const shownAtItsPose = (frames: readonly FrameSeen[]) => shownFrame(frames) >= 0
