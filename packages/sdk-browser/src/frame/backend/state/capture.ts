import type { SurfaceCapture } from '../../../materials/surface/surfaceBuffer.ts'
import { CAPTURE_TEXEL_BYTES } from '../../../gpu/core/readback.ts'

/** The second-view surface capture and the explicit readback of the main image. */
export interface WebgpuCaptureState {
  captureAllocationBytes: number
  surfaceCapture: SurfaceCapture | undefined
  /** A capture holds the engine: the image is rendered aside, into surfaces the host will own,
   *  so nothing presents, nothing feeds back and nothing is held until it is over. */
  capturing: boolean
  surfaceRenderAllowed: boolean
  capturedRevision: number
  capturedPixels: Uint8Array | undefined
  /** The image last read back when the targets it was read from went, and the image `revision` it
   *  was then (`forgetCapturedImage`): the one the canvas keeps showing until a frame composes into
   *  the targets that came (`shownImage`). */
  shown: { pixels: Uint8Array; revision: number } | undefined
  capturePending: Promise<Uint8Array> | undefined
  /** The image revision the pending read was started at. */
  pendingRevision: number
  captureStreamingDeferrals: number
  captureDeferralLogged: boolean
}

/** The main image read back is forgotten: the targets it was read from are gone. Read at
 *  `revision`, the last image drawn, it is kept as the one the canvas shows (`shown`): the targets
 *  that come hold none until a frame composes into them, and are never presented meanwhile
 *  (`freshDisplay`). */
export function forgetCapturedImage(capture: WebgpuCaptureState, revision: number) {
  const pixels = capture.capturedPixels
  capture.shown = pixels && capture.capturedRevision === revision ? { pixels, revision } : undefined
  capture.capturedPixels = undefined
  capture.capturedRevision = -1
}

/** The image the canvas shows at image `revision` while the display in place, `width × height`,
 *  holds none: the one kept when its targets came (`forgetCapturedImage`), where no image was drawn
 *  since and it is of the display's size; none else. */
export function shownImage(
  { shown }: WebgpuCaptureState,
  revision: number,
  width: number,
  height: number,
) {
  if (!shown || shown.revision !== revision) return undefined
  return shown.pixels.length === width * height * CAPTURE_TEXEL_BYTES ? shown.pixels : undefined
}

export function createWebgpuCaptureState(): WebgpuCaptureState {
  return {
    captureAllocationBytes: 0,
    surfaceCapture: undefined,
    capturing: false,
    surfaceRenderAllowed: false,
    capturedRevision: -1,
    capturedPixels: undefined,
    shown: undefined,
    capturePending: undefined,
    pendingRevision: -1,
    captureStreamingDeferrals: 0,
    captureDeferralLogged: false,
  }
}
