import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuCaptureState } from '../backend/state/capture.ts'

/**
 * THE CAPTURE SLOT: one capture holds the engine at a time — one drawing aside (`captureAside`), or
 * a `capture.surface` result the page has not disposed —, and another is refused
 * (`SURFACE_CAPTURE_BUSY`, `assertCaptureReady`). It is taken in the step that checks it, never
 * after an await: every capture calls `captureAside` in the step of its check, and a
 * `capture.surface` result holds it before its drawing lets it go. The engine's own captures, a
 * sky light's scene and the reflection captures, looked at as the main view's image is submitted
 * and started once the step that submitted it is over — the views drawn beside it, the page's own
 * code after its `render()` and a capture it asks there come first (`skyLightSubmitted`) —, wait
 * for it instead (`captureSlotFree`), each started in the step of that check; its release draws the
 * views once (`captureSlotFreed`, the cause `captureDue`), whose next look starts them: a still
 * view never waits on a camera move for them, and draws nothing for a slot no capture waits for.
 */

/** Whether a capture holds the slot. */
export const captureSlotTaken = (capture: WebgpuCaptureState) =>
  capture.capturing || capture.surfaceCapture !== undefined

/** Whether an engine capture due now may start: the slot is free; held, the capture waits for it,
 *  told when it is let go (`captureSlotFreed`). */
export function captureSlotFree(rt: { capture: WebgpuCaptureState }) {
  const taken = captureSlotTaken(rt.capture)
  if (taken) rt.capture.slotWanted = true
  return !taken
}

/** The slot let go — a capture aside over, a `capture.surface` result disposed —: an engine capture
 *  that found it held is due, and the views are drawn once for the look that starts it. Nothing
 *  while none waits, or the slot is held again. */
export function captureSlotFreed(rt: {
  capture: WebgpuCaptureState
  run: { gate: { resourcesChanged(cause: number): void } }
}) {
  const { capture } = rt
  if (!capture.slotWanted || captureSlotTaken(capture)) return
  capture.slotWanted = false
  rt.run.gate.resourcesChanged(CAUSE.captureDue)
}

/** Whether an engine capture refused with `error` is asked again at a later look, the one rule of
 *  the sky light's scene and the reflection captures: the slot held by another capture
 *  (`SURFACE_CAPTURE_BUSY`), whose release draws the views (`captureSlotFreed`), or nothing the
 *  engine can draw yet (`CAPTURE_NOT_READY`), what readies it drawing the views as it lands. */
export const retryable = (error: unknown) =>
  error instanceof Error && /^(SURFACE_CAPTURE_BUSY|CAPTURE_NOT_READY)/.test(error.message)
