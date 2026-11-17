import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { MAX_CUBE_CAPTURES } from '../../lighting/cubeCapture/layout.ts'
import type { WebgpuCaptureState } from '../backend/state/capture.ts'

/**
 * THE CAPTURE SLOT: one capture holds the engine at a time — one drawing aside (`captureAside`), or
 * a result of the explorer's `captureSurfaceView` not disposed —, and another is refused
 * (`SURFACE_CAPTURE_BUSY`, `assertCaptureReady`). It is taken in the step that checks it, never
 * after an await: every capture calls `captureAside` in the step of its check, and a
 * `captureSurfaceView` result holds it before its drawing lets it go. The engine's own captures, a
 * sky light's scene and the cube captures, looked at as the main view's image is submitted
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

/** The slot let go — a capture aside over, a `captureSurfaceView` result disposed —: an engine capture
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

/** A capture begins to draw aside, the slot taken (`captureAside`): what is asked meanwhile waits
 *  for it (`captureDrawing`) — till the slot is let go, or, for an engine capture, till its owner
 *  applied what it drew (`drawnBy`). Returns what lets that wait go as the slot is let go, after the
 *  views are asked again (`captureSlotFreed`). */
export function drawingAside(capture: WebgpuCaptureState) {
  const { promise, resolve } = createDeferred<void>()
  capture.drawing = promise
  return () => {
    if (capture.drawing === promise) capture.drawing = undefined
    resolve()
  }
}

/** A callback that does nothing: a promise's handlers, a wait's redraw, a timer's call. */
export const NOTHING = () => {}

/** The engine capture just started (`skyLightSubmitted`'s `startDue`) is over once `owner`
 *  settles — what it drew applied (its cube filtered, its records written, its light told),
 *  refused or cut short —, not as it lets the slot go: what waits for it waits for that. Nothing
 *  where `owner` took no slot. */
export function drawnBy(capture: WebgpuCaptureState, owner: Promise<unknown>) {
  if (!capture.capturing) return
  const done = owner.then(NOTHING, NOTHING)
  capture.drawing = done
  // Cleared first: what waited for it, going on, finds none under way but a capture it starts.
  void done.then(() => {
    if (capture.drawing === done) capture.drawing = undefined
  })
}

/**
 * WHAT IS ASKED WHILE A CAPTURE DRAWS ASIDE WAITS FOR IT — a sky light's captured scene, a
 * cube capture, a page's own —, never refused: a frame the page asks is drawn once it is over
 * (`frameWaits`), an image asked of the engine meanwhile is held and owed (`render.ts`), a flush, a
 * read of the image and a page's capture wait it out (`waitOutCaptures`). Settles once the capture
 * is over — an engine capture's once its owner applied it (`drawnBy`) —; none while none is under
 * way. While it draws, the slot is marked wanted: its release draws the views once (the cause
 * `captureDue`), so the image owed is drawn by the first frame after, a still view's too.
 */
export function captureDrawing(capture: WebgpuCaptureState) {
  if (capture.capturing) capture.slotWanted = true
  return capture.drawing
}

/** The most captures one wait waits out in a row (`waitOutCaptures`): every cube capture a
 *  scene holds and a sky light's scene, each twice — due, then due again for a cube made again
 *  while it drew —, and a page's own; one begun again at each image runs past it. */
const CAPTURES_IN_A_ROW = 2 * (MAX_CUBE_CAPTURES + 1) + 1

/**
 * Every capture under way waited out (`captureDrawing`), `redraw` drawing after each the image owed
 * — whose look may start the next one due, given a turn of the queue (`skyLightSubmitted`) —: none
 * is under way once this settles, in the step it settles in. `waited` counts the captures the
 * caller's earlier waits waited out, returned with this wait's. Past `CAPTURES_IN_A_ROW` it is
 * refused by name: a capture begun again at each image never holds a wait for ever, nor ends it on
 * an image drawn without it.
 */
export async function waitOutCaptures(capture: WebgpuCaptureState, redraw: () => void, waited = 0) {
  for (let drawing = captureDrawing(capture); drawing; drawing = captureDrawing(capture)) {
    if (waited++ >= CAPTURES_IN_A_ROW)
      throw new Error(`CAPTURES_UNENDING: ${CAPTURES_IN_A_ROW} captures in a row, none settled`)
    await drawing
    redraw()
    await Promise.resolve()
  }
  return waited
}

/** A page's capture asked while another is under way waits it out, never refused for it — bounded
 *  as every wait (`waitOutCaptures`, `waited` the captures already waited) —; its caller looks again
 *  as it resumes, and takes the slot in the step that finds none (`assertCaptureReady`): a page's
 *  capture asked in the step of an image whose look found an engine capture due takes it first. A
 *  result of the explorer's `captureSurfaceView` kept is none under way: a second capture is
 *  refused as ever, its dispose the caller's. */
export const waitForSlot = (capture: WebgpuCaptureState, waited: number) =>
  waitOutCaptures(capture, NOTHING, waited)

/** Whether an engine capture refused with `error` is asked again at a later look, the one rule of
 *  the sky light's scene and the cube captures: the slot held by another capture
 *  (`SURFACE_CAPTURE_BUSY`), whose release draws the views (`captureSlotFreed`), or nothing the
 *  engine can draw yet (`CAPTURE_NOT_READY`), what readies it drawing the views as it lands. */
export const retryable = (error: unknown) =>
  error instanceof Error && /^(SURFACE_CAPTURE_BUSY|CAPTURE_NOT_READY)/.test(error.message)
