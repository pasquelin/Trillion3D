import { wantsContractLighting } from '../prepare/lit.ts'
import { deviceAnswer } from './deviceAnswer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameStart } from '../scheduling.ts'
import { queueSubmits } from '../../gpu/core/sessionHandle.ts'
import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { behind, heard, queues } from '../framePaceFlight.ts'
import { placedOver } from '../io/displayRead.ts'
import { letWaitingGo, presentAtSlot, presentWhileHeld } from './slot.ts'
import { askFramePipelines } from './framePipelines.ts'

/**
 * One of the interactive loop's first display frames: held — nothing drawn, the loop
 * asking the next frame at once (`pendingWebgpuFrame`) — while the display's refresh is measured
 * on intervals no work stretched (`ScaleControl.measuring`). Only the loop's frames: an
 * explicit render (`world.render`, `awaitPages`, a capture) always draws. Whether it held; held,
 * the tick it began at is no image's (`Flight.begun`): an explicit render after it is none of the
 * loop's images.
 */
function measureWebgpuFrame(rt: WebgpuPagesRuntime) {
  const { scale } = rt.views.main
  if (rt.views.active !== rt.views.main || rt.capture.capturing || !scale.measuring) return false
  scale.tick(frameStart(), rt.timing.gpuTiming?.supported === true)
  if (!scale.measuring) return false
  scale.hold()
  scale.flight.begun = Number.NaN
  return true
}

/**
 * Whether the engine holds the interactive loop's frame that began, drawing nothing: while a capture
 * of its own draws aside — a sky light's captured scene, a cube capture (`captureHdrViews`) —,
 * whose images an image of the loop would interleave with, the loop asking its next frame and
 * drawing again once the capture gave the view back; and while the display is measured (`measureWebgpuFrame`). Only the loop's frames:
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
 * Whether the loop leaves out the tick `at` behind a main image that missed its refresh
 * (`../framePaceFlight.ts` `behind`): still on the device at the tick of the refresh it was due at. The
 * images behind it are due as many refreshes later, the one waiting for its slot among them
 * (`presentDue`), and the frame begun next waits as long past its cadence: one miss costs the
 * refreshes it is late, once, every image after it shown on the phase it set — where the loop
 * waited for the device to run every image it held, the frame begun behind the late one queued
 * too, and began a refresh or two past the phase. Only where the phase can hold
 * (`ScaleControl.pinned`): past it, a run of late images is shown as the device ends them, and the
 * loop leaves out each tick at which a frame begun would wait on the device (`queues`) — the frames
 * spaced by the device's own time, the CPU of the next beside the GPU of the last, no image queued
 * behind another. Never on a lost device, whose loop its loss stops.
 */
function waitsForDevice(rt: WebgpuPagesRuntime, at: number) {
  const { scale } = rt.views.main,
    period = scale.refreshMs
  if (period === null || rt.run.lost) return false
  const pinned = scale.pinned
  if (readsLate(rt, at, period, pinned)) return true
  return pinned && queues(scale.flight, rt.run.gpuFramesInFlight, at, period, scale.reading.gpuMean)
}

/** The device's answers read, each judged on when it came (`heard`), then the main images late at
 *  the tick `at` on a refresh of `period` ms (`behind`, the pace `pinned` or not): whether the loop
 *  leaves the tick out behind one, the image waiting for its slot moved with the phase
 *  (`presentDue`). State no view trades. */
function readsLate(rt: WebgpuPagesRuntime, at: number, period: number, pinned: boolean) {
  const { run } = rt,
    { flight } = rt.views.main.scale,
    shift = flight.shift
  heard(flight, run.gpuFramesInFlight, run.delay.answers, run.delay.answeredAt)
  if (!behind(flight, run.gpuFramesInFlight, at, period, pinned)) return false
  run.presentDue += flight.shift - shift
  return true
}

/** A tick a capture holds at `at`: the main images late at it read as at any tick (`readsLate`) —
 *  else the image after one whose refresh fell in the capture moved the phase a second time —,
 *  then the image due at its slot put on the canvas (`presentWhileHeld`). Whether it put one. */
function heldTick(rt: WebgpuPagesRuntime, at: number) {
  const { scale } = rt.views.main,
    period = scale.refreshMs
  if (period !== null && !rt.run.lost) readsLate(rt, at, period, scale.pinned)
  return presentWhileHeld(rt, at)
}

/** Whether the pace leaves out the tick `at` (`ScaleControl.skips`), judged as far back as the frame
 *  begun next waits past its cadence behind a missed refresh (`Flight.shift`). */
const paceSkips = (rt: WebgpuPagesRuntime, at: number) => {
  const { scale } = rt.views.main
  return scale.skips(at - scale.flight.shift)
}

/**
 * Whether the interactive loop leaves out the display frame that began: behind an image that missed
 * its refresh (`waitsForDevice`), while the device is saturated (`deviceSaturated`), and under
 * the frame cap and the pace (`paceSkips`, `../cadence.ts`), told whether its images wait
 * for their slot — none under a view placed over
 * the main canvas (`placedOver`) — and whether the main view's is the only image it draws — no view
 * drawn beside it. Only the main view's loop frames: an explicit render, a capture or another view
 * always draws. Each such tick puts a paced image on the canvas at its slot, and sends a frame held
 * behind it (`presentAtSlot`), noting whether it put one (`drawsApartWebgpuFrame`). A tick a capture
 * holds (`holdsWebgpuFrame`) still judges the images late at it and puts the main image due at its
 * slot on the canvas (`heldTick`): none waits out the capture. The pace is told where its images go
 * (`ScaleControl.placed`) before anything reads it.
 */
export function skipsWebgpuFrame(rt: WebgpuPagesRuntime) {
  rt.run.slotPut = false
  if (rt.capture.capturing) {
    rt.run.slotPut = heldTick(rt, frameStart())
    return false
  }
  if (rt.views.active !== rt.views.main) return false
  const at = frameStart(),
    { scale } = rt.views.main
  // Every display frame the browser gives, drawn or not: one it did not give makes no frame late.
  scale.ticked(at)
  const slotted = !placedOver(rt.views),
    alone = rt.views.persistent.length === 0
  scale.placed(slotted, alone)
  const skips = waitsForDevice(rt, at) || deviceSaturated(rt) || paceSkips(rt, at)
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
 *  (`askFramePipelines`). No image of it: an explicit render after it is none of the loop's
 *  (`Flight.begun`). */
export function liveWebgpuFrame(rt: WebgpuPagesRuntime) {
  letWaitingGo(rt)
  rt.views.main.scale.flight.begun = Number.NaN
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
  // above (`deviceAnswer`), and a failed compile leaves the loop idle. A view beside may still be awaited.
  if (run.frameHeld) return run.besideAwaited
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
