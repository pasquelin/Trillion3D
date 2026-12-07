import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'

/** Whether a held frame held a still image (`frameHeld`), not one held empty on an answer or on
 *  targets (`heldEmpty`): an image of the view's number, which the page waits for
 *  (`advanceImageNumber`). */
export const heldStill = (run: { readonly frameHeld: boolean; readonly heldEmpty: boolean }) =>
  run.frameHeld && !run.heldEmpty

/**
 * THE IMAGE NUMBER — the session's (`run.frame`, from 0 at each opening) and the world's
 * (`ImageClock.images`, never restarted) —, advanced once per frame entry (`renderWebgpuPages`) after the image's passes have encoded, so that the hold's decision and every pass read the same number.
 * An image drawn counts, and so does a still image held (`heldStill`): the page waits for it. A frame held on an answer in flight or on targets not granted drew nothing and is no image:
 * the number depends on the scene and the images drawn, never on how long a compile took. A frame
 * that encoded and drew no image (`drawn` false, `notDrawn`) moves the session's frame — which
 * every pass's memo of one frame is keyed on, so that its retry measures and primes anew — and the
 * drawn view's (`run.viewFrames`), never the images counted: the session's (`run.images`, every
 * view's together), the drawn view's own (`run.viewImages`, what its noise's clock and its settling
 * count, `../render/noiseFrame.ts`) nor the world's (`FrameMetrics.image`).
 */
export function advanceImageNumber(
  run: {
    frame: number
    images: number
    viewFrames: number
    viewImages: number
    readonly frameHeld: boolean
    readonly heldEmpty: boolean
  },
  held: boolean,
  clock: { images: number } | null,
  drawn = true,
) {
  if (held && !heldStill(run)) return
  run.frame++
  run.viewFrames++
  if (!held && !drawn) return
  run.images++
  run.viewImages++
  // The world's number moves with the main view's own images (`clock`): no session restarts it,
  // and the views beside it and the captures share the main image's (`ImageClock`).
  if (clock) clock.images++
}

/** Whether a history the drawn view wrote at its number `last` is that of its image before `now`:
 *  the one test of every history carried from one image to the next. Both are the view's own
 *  numbers — its images (`run.viewImages`), its frames (`run.viewFrames`) or a pass's own count of
 *  the view's images —, never the session's: an image another view drew between two of its own is
 *  none of them. */
export const followsLast = (last: number, now: number) => last === now - 1

/** The world's number of the image being composed, which the present that puts it on the canvas
 *  tells (`gpu.composingImage`): its frame's stamp (`stampMainImage`) while no image counted took
 *  it — the main image of a loop frame, or one drawn outside the loop's frames after a frame held
 *  empty, which takes the number that frame left (`advanceImageNumber`) —, the views beside the
 *  main one and a capture sharing it. A main image drawn once the image that stamp names was
 *  counted — an explicit render after an image of the loop — is in no count: none (`NO_IMAGE`),
 *  never another image's. A loop frame's main image reads its stamp and the clock alone; the views
 *  and the capture are read past them only. */
export function composedImageNumber(rt: Pick<WebgpuPagesRuntime, 'timing' | 'views' | 'capture'>) {
  const { mainImage, clock } = rt.timing
  if (mainImage === clock.images) return mainImage
  const { views } = rt
  return views.active !== views.main || rt.capture.capturing ? mainImage : NO_IMAGE
}
