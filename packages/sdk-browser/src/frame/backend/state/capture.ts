import type { SurfaceCapture } from '../../../materials/surface/surfaceBuffer.ts'

/** The second-view surface capture and the explicit readback of the main image. */
export interface WebgpuCaptureState {
  captureAllocationBytes: number
  surfaceCapture: SurfaceCapture | undefined
  /** A capture holds the engine: the image is rendered aside, into surfaces the host will own,
   *  so nothing presents, nothing feeds back and nothing is held until it is over. */
  capturing: boolean
  /** An engine capture — a sky light's scene, a reflection capture — found the slot held by
   *  another, and waits for it: its release draws the views once (`captureSlotFreed`). */
  slotWanted: boolean
  /** The capture under way, settled once it is over: from the slot's claim to its release, or to
   *  its owner's end for an engine capture (`../../io/captureSlot.ts`, `captureDrawing`). */
  drawing: Promise<void> | undefined
  /** The frame (`timing.mainImage`) an engine capture drew no image in: none is drawn aside again
   *  before the next frame (`../../io/hdrCapture.ts`). NaN for none. */
  undrawnAt: number
  surfaceRenderAllowed: boolean
  capturedRevision: number
  capturedPixels: Uint8Array | undefined
  capturePending: Promise<Uint8Array> | undefined
  /** The image revision the pending read was started at. */
  pendingRevision: number
  captureStreamingDeferrals: number
  captureDeferralLogged: boolean
}

/** The main image read back is forgotten: the targets it was read from are gone. */
export function forgetCapturedImage(capture: WebgpuCaptureState) {
  capture.capturedPixels = undefined
  capture.capturedRevision = -1
}

export function createWebgpuCaptureState(): WebgpuCaptureState {
  return {
    captureAllocationBytes: 0,
    surfaceCapture: undefined,
    capturing: false,
    slotWanted: false,
    drawing: undefined,
    undrawnAt: NaN,
    surfaceRenderAllowed: false,
    capturedRevision: -1,
    capturedPixels: undefined,
    capturePending: undefined,
    pendingRevision: -1,
    captureStreamingDeferrals: 0,
    captureDeferralLogged: false,
  }
}
