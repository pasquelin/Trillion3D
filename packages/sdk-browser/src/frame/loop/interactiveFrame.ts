import { wantsContractLighting } from '../prepare/lit.ts'
import { deviceAnswer } from './deviceAnswer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameStart } from '../scheduling.ts'
import { queueSubmits } from '../../gpu/core/sessionHandle.ts'
import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { overdue } from '../framePace.ts'
import { PAUSE_MS } from '../refreshClock.ts'
import { placedOver } from '../io/displayRead.ts'
import { letWaitingGo, presentAtSlot, presentWhileHeld } from './slot.ts'
import { askFramePipelines } from './framePipelines.ts'

/**
 * One of the interactive loop's first display frames: held — nothing drawn, the loop
 * asking the next frame at once (`pendingWebgpuFrame`) — while the display's refresh is measured
 * on intervals no work stretched (`ScaleControl.measuring`). Only the loop's frames: an
 * explicit render (`world.render`, `awaitPages`, a capture) always draws. Whether it held.
 */
function measureWebgpuFrame(rt: WebgpuPagesRuntime) {
  const { scale } = rt.views.main
  if (rt.views.active !== rt.views.main || rt.capture.capturing || !scale.measuring) return false
  scale.tick(frameStart(), rt.timing.gpuTiming?.supported === true)
  if (!scale.measuring) return false
  scale.hold()
  return true
}

/**
 * Whether the engine holds the interactive loop's frame that began, drawing nothing: while a capture
 * of its own draws aside — a sky light's captured scene, a reflection capture (`captureHdrViews`) —,
 * whose images an image of the loop would interleave with, the loop asking its next frame and
 * drawing again once the capture gave the view back, as the reference's captures run between frames
 * and stop none; and while the display is measured (`measureWebgpuFrame`). Only the loop's frames:
 * an explicit render meanwhile draws nothing and is owed, never refused (`captureDrawing`).
 */
export const holdsWebgpuFrame = (rt: WebgpuPagesRuntime) =>
  rt.capture.capturing || measureWebgpuFrame(rt)

/**
 * Whether the device still runs `DAG_READBACK_SLOTS` of the loop's images: the CPU of one hides
 * behind the GPU of the one before, a further one would only queue. The display's own pacing is no
 * bound: a GPU slower than the refresh would otherwise pile frames up on the device, and every
 * readback behind them. Admission, not cadence.
 */
const deviceSaturated = (rt: WebgpuPagesRuntime) => rt.run.gpuFramesInFlight >= DAG_READBACK_SLOTS

/**
 * Whether the loop waits for the device to run out before it begins a frame, at the tick `at`: from
 * the tick a main image the device still runs is a refresh past the vsync it was due at
 * (`../framePace.ts` `overdue`) — a frame heavier than its schedule, a spike —, till the device ran
 * every image it holds. The frame begun then starts on an idle device and its image is shown at the
 * schedule's delay, the spread begun again from it (`paceFrame`), where frames admitted behind the
 * late one would each be late, their queue drained by the margin for seconds. Only the late image
 * and a frame begun before its lateness could be seen are late. The wait ends at once on a lost
 * device, whose loop its loss stops, and a pause (`PAUSE_MS`) after it began whatever the device
 * answers — a work-done answer that never comes; a hidden page's ticks stop, and its first tick
 * back ends it the same way.
 */
function waitsForDevice(rt: WebgpuPagesRuntime, at: number) {
  const { run } = rt,
    { scale } = rt.views.main,
    { flight } = scale,
    period = scale.refreshMs
  if (Number.isNaN(flight.waits)) {
    if (period === null || !overdue(flight, run.gpuFramesInFlight, at, period)) return false
    flight.waits = at
  }
  if (!run.lost && run.gpuFramesInFlight > 0 && at - flight.waits < PAUSE_MS) return true
  flight.waits = Number.NaN
  return false
}

/**
 * Whether the interactive loop leaves out the display frame that began: while it waits for the
 * device to run out (`waitsForDevice`) or the device is saturated (`deviceSaturated`), and under
 * the frame cap and the pace (`ScaleControl.skips`, `../cadence.ts`), told whether its images wait
 * for their slot — none under a view placed over
 * the main canvas (`placedOver`) — and whether the main view's is the only image it draws — no view
 * drawn beside it. Only the main view's loop frames: an explicit render, a capture or another view
 * always draws. Each such tick puts a paced image on the canvas at its slot, and sends a frame held
 * behind it (`presentAtSlot`), noting whether it put one (`drawsApartWebgpuFrame`). A tick a capture
 * holds (`holdsWebgpuFrame`) still puts the main image due at its slot on the canvas
 * (`presentWhileHeld`): none waits out the capture.
 */
export function skipsWebgpuFrame(rt: WebgpuPagesRuntime) {
  rt.run.slotPut = false
  if (rt.capture.capturing) {
    rt.run.slotPut = presentWhileHeld(rt, frameStart())
    return false
  }
  if (rt.views.active !== rt.views.main) return false
  const at = frameStart()
  // Every display frame the browser gives, drawn or not: one it did not give makes no frame late.
  rt.views.main.scale.ticked(at)
  const slotted = !placedOver(rt.views),
    alone = rt.views.persistent.length === 0,
    skips =
      waitsForDevice(rt, at) || deviceSaturated(rt) || rt.views.main.scale.skips(at, slotted, alone)
  rt.run.slotPut = presentAtSlot(rt, at, skips, slotted, alone)
  return skips
}

/**
 * Whether the frame the loop draws at the display frame that began goes in a task of its own, after
 * the tick's callback (`../schedule/frameScheduler.ts` `apart`): the tick put a paced image on the
 * canvas (`presentAtSlot`), which the browser shows only as the rendering update after the
 * animation frame callbacks runs. Drawn in the same callback, a frame's script that runs past the
 * next refresh holds that image past it, where the next image may be put on too, one of the two never
 * seen — 7.2 ± 1.5 ms of script behind 8.9 ms of GPU at 120 Hz. A tick that puts none draws at once.
 */
export const drawsApartWebgpuFrame = (rt: WebgpuPagesRuntime) => rt.run.slotPut

/** A frame the interactive loop lives without its image (`Engine.foreseeImage`), no tick of the
 *  pace asked (`skipsWebgpuFrame`): what waits for its slot goes on the canvas, the frame held behind
 *  it sent (`letWaitingGo`), then the programs the next image binds are asked
 *  (`askFramePipelines`). */
export function liveWebgpuFrame(rt: WebgpuPagesRuntime) {
  letWaitingGo(rt)
  askFramePipelines(rt)
}

/** Wait for feedback, never capture image pixels or bypass frame admission budgets. */
export async function pendingWebgpuFrame(rt: WebgpuPagesRuntime) {
  const { run, gpu, vis } = rt
  if (run.lost) throw new Error('WEBGPU_LOST')
  // A frame held to measure the display's refresh waits for nothing (`ScaleControl.held`).
  if (rt.views.main.scale.held) return true
  // What the device still answers for: its answer asks a frame, held or not.
  const answer = deviceAnswer(rt, true)
  if (answer) {
    await answer
    return true
  }
  // A held frame asks nothing more: what it waited for — the lit program among them — is answered
  // above (`deviceAnswer`), and a failed compile leaves the loop idle.
  if (run.frameHeld) return false
  // Asked at the frame's submit, all three: the feedback answers for this frame's GPU work and the
  // reads it queued, never for a frame the loop draws meanwhile (`FRAMES_IN_FLIGHT`).
  // The main submit's answer stands only while nothing was submitted after it — a view drawn
  // beside, a capture, a readback: else the device is asked again, for the last submit.
  const submitted = queueSubmits(gpu.device),
    work =
      run.submittedDone && submitted !== undefined && submitted === run.submittedAt
        ? run.submittedDone
        : gpu.device?.queue.onSubmittedWorkDone(),
    cut = run.gpuSelection?.flush(),
    textures = vis.textures?.settled()
  run.submittedDone = run.submittedAt = undefined
  await Promise.all([work, cut, textures])
  if (gpu.deferred && wantsContractLighting(rt)) await gpu.deferred.settle()
  // An image drawn while the effect programs compile is drawn again once, when they arrive,
  // rather than on every frame meanwhile, which would spend the loop's rounds. Waited
  // last: the feedback above is not held back by a compilation.
  await gpu.effects?.settled()
  if (run.lost) throw new Error('WEBGPU_LOST')
  return true
}
