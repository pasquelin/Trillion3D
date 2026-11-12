import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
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

/** The drawing aside under way of each capture state (`captureAside`), settled as it lets go. */
const drawings = new WeakMap<WebgpuCaptureState, Promise<void>>()

/** A capture begins to draw aside, the slot taken (`captureAside`): what is asked of the engine
 *  meanwhile waits for it (`captureDrawing`). Returns what settles that wait, called as it lets the
 *  slot go, after the views are asked again (`captureSlotFreed`). */
export function drawingAside(capture: WebgpuCaptureState) {
  const { promise, resolve } = createDeferred<void>()
  drawings.set(capture, promise)
  return () => {
    if (drawings.get(capture) === promise) drawings.delete(capture)
    resolve()
  }
}

/**
 * WHAT IS ASKED WHILE A CAPTURE DRAWS ASIDE WAITS FOR IT — a sky light's captured scene, a
 * reflection capture, a page's own —, never refused: a frame the page asks is drawn once it lets
 * go (`frameWaits`), an image asked of the engine is held and owed (`render.ts`), a flush or a read
 * of the image waits it out (`waitOutCaptures`). Settles as the capture lets the slot go; none
 * while none draws. The slot is marked wanted: its release draws the views once (the cause
 * `captureDue`), so the image owed is drawn by the first frame after, a still view's too.
 */
export function captureDrawing(capture: WebgpuCaptureState) {
  if (!capture.capturing) return undefined
  capture.slotWanted = true
  return drawings.get(capture)
}

/** Every capture drawing aside waited out (`captureDrawing`), `redraw` drawing after each the
 *  image owed, then a turn of the queue given to a capture that image starts (`skyLightSubmitted`):
 *  none draws aside once this settles, in the step it settles in. */
export async function waitOutCaptures(capture: WebgpuCaptureState, redraw: () => void) {
  for (let drawing = captureDrawing(capture); drawing; drawing = captureDrawing(capture)) {
    await drawing
    redraw()
    await Promise.resolve()
  }
}

/** Whether an engine capture refused with `error` is asked again at a later look, the one rule of
 *  the sky light's scene and the reflection captures: the slot held by another capture
 *  (`SURFACE_CAPTURE_BUSY`), whose release draws the views (`captureSlotFreed`), or nothing the
 *  engine can draw yet (`CAPTURE_NOT_READY`), what readies it drawing the views as it lands. */
export const retryable = (error: unknown) =>
  error instanceof Error && /^(SURFACE_CAPTURE_BUSY|CAPTURE_NOT_READY)/.test(error.message)
