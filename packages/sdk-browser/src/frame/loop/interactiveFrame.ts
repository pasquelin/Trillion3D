import { wantsContractLighting } from '../prepare/lit.ts'
import { deviceAnswer } from './deviceAnswer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameStart } from '../scheduling.ts'
import { queueSubmits } from '../../gpu/core/sessionHandle.ts'
import { overdue, paced, unread, type FramePace } from '../framePace.ts'
import { measure, SAMPLE_MS, timeOf } from '../framePaceWindow.ts'
import { PAUSE_MS } from '../refreshClock.ts'
import { placedOver } from '../io/displayRead.ts'
import { presentAtSlot, presentWhileHeld } from './slot.ts'
import { CADENCE } from './cadenceTally.ts'
import { accountOf, drains, readDevice, saturated, type DeviceAccount } from './deviceAccount.ts'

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
  scale.tally[CADENCE.measuringTicks]++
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

/** When the image of a frame begun at `at` is due on the display, ms: its delay, the pace's
 *  `presentsAfter` and a refresh of `period` ms, as its slot dates it (`slot.ts` `dueOf`); NaN
 *  where the pace spaces no image or the refresh is not measured. */
const dueAt = (after: number, period: number | null, at: number) =>
  period === null || after === 0 ? Number.NaN : at + (after + 1) * period

/**
 * Whether the loop waits for the device to run out before it begins a frame, at the tick `at`: from
 * the tick a main image the device still runs by the loop's account of it (`device`,
 * `deviceAccount.ts`) is a refresh past the vsync it was due at (`../framePace.ts` `overdue`) — a
 * frame heavier than its schedule, a spike, its answer later than answers come —, till a frame
 * begun now would be shown at its due by the account (`drains`, `dueAt`): the late images' work
 * judged done by the GPU times read of them, never by their answers, which come 4.7 ms after the
 * work at the median and 20 past its 95th percentile — the device left idle that long behind each
 * late image, where the loop waited for the device to answer every image it held. Where the
 * account read the device behind and no reading of the image says how long it ran — a spike it
 * cannot know —, the answers alone say, every image answered (`spell`). An image the account has
 * ended, its answer on its way, is late for none. The frame begun then starts once the device ran
 * the late ones and its image is shown at the schedule's delay, the spread begun again from it
 * (`paceFrame`), where frames admitted behind the late one would each be late, their queue drained
 * by the margin for seconds. Only the late image and a frame begun before its lateness could be
 * seen are late; one begun later that comes late all the same is drained the same way, and each
 * frame the wait leaves out is a late one of the pace's window: past a tenth of them, the pace
 * takes a slower schedule (`../framePace.ts` `LATE_SHARE`). The wait ends at once on a lost
 * device, whose loop its loss stops, and a pause (`PAUSE_MS`) after it began whatever the device
 * answers — a work-done answer that never comes; a hidden page's ticks stop, and its first tick
 * back ends it the same way.
 */
function waitsForDevice(rt: WebgpuPagesRuntime, at: number, device: DeviceAccount) {
  const { run } = rt,
    { scale } = rt.views.main,
    { flight } = scale,
    period = scale.refreshMs
  if (Number.isNaN(flight.waits)) {
    if (period === null || !overdue(flight, device.running, at, period)) return false
    flight.waits = at
  }
  const due = dueAt(scale.presentsAfter, period, at)
  if (!run.lost && at - flight.waits < PAUSE_MS && drains(device, at, due)) return true
  flight.waits = Number.NaN
  return false
}

/** What leaves out the display frame that began at `at`, the first that does in the loop's order —
 *  the wait for the device to run out (`waitsForDevice`), the device saturated by the loop's
 *  account of it (`device`, `deviceAccount.ts` `saturated`), the frame cap and the pace
 *  (`ScaleControl.skips`), the pace's where its interval spans more refreshes than the cap
 *  (`spacedByPace`) —, as its running total's place (`CADENCE`); -1 for none. */
function leftOutBy(
  rt: WebgpuPagesRuntime,
  at: number,
  slotted: boolean,
  alone: boolean,
  device: DeviceAccount,
) {
  const { scale } = rt.views.main
  if (waitsForDevice(rt, at, device)) return CADENCE.drainTicks
  if (saturated(device)) return CADENCE.saturatedTicks
  if (!scale.skips(at, slotted, alone)) return -1
  return scale.spacedByPace ? CADENCE.paceTicks : CADENCE.capTicks
}

/** The reading of a loop's own ring the device account places its images on (`ownCosts`), measured
 *  in place: a tick makes no object. */
const steadyRead = unread()

/**
 * The pace's reading of the loop's own images, which the device account places them on
 * (`readDevice`), or null where it holds none: the paced costs' (`reading`) where the pace judges
 * them (`paced`); for a loop on time at every refresh, those of its own ring (`steady`, one image
 * in twelve timed) as soon as it holds one — the pace reads them only once they span the sample
 * time —, beside what the device runs each frame as the pace reads it; before that, the paced
 * costs while the newest is no older than the sample time, a loop back at every refresh timing its
 * first own image a few frames on. Where the account knew no end, two answers awaited behind one
 * that came 20 ms late read as two images on the device: a tick left out on a device that idled,
 * a frame late, the pace judging its costs again with its images spaced by nothing — 60 Hz 16.1 ms
 * behind 1.7 and 90 Hz 10 behind 2 showed an interval in eighteen of two refreshes.
 */
function ownCosts(p: FramePace, at: number) {
  const { steady, costs, reading } = p
  if (paced(p) && costs.count > 0) return reading
  if (steady.count > 0) {
    measure(steady, 0, steadyRead)
    steadyRead.untimed = reading.untimed
    steadyRead.between = reading.between
    return steadyRead
  }
  return costs.count > 0 && at - timeOf(costs, costs.count - 1) <= SAMPLE_MS ? reading : null
}

/**
 * Whether the interactive loop leaves out the display frame that began: while it waits for the
 * device to run out (`waitsForDevice`) or the device is saturated (`deviceAccount.ts` `saturated`),
 * both on the loop's account of the device read at this tick (`readDevice`: the device's answers so
 * far, the pace's costs of the loop's own images, `ownCosts`); and under the frame cap and the pace
 * (`ScaleControl.skips`, `../cadence.ts`), told whether its images wait for their slot — none under
 * a view placed over the main canvas (`placedOver`) — and whether the main view's is the only image
 * it draws — no view drawn beside it. Only the main view's loop frames: an explicit render, a
 * capture or another view always draws. Each such tick puts a paced image on the canvas at its
 * slot, and sends a frame held behind it (`presentAtSlot`). Each tick read is counted, and each
 * left out by what left it out (`ScaleControl.tally`, `leftOutBy`). A tick a capture holds
 * (`holdsWebgpuFrame`) still puts the main view's image on the canvas at its slot
 * (`presentWhileHeld`).
 */
export function skipsWebgpuFrame(rt: WebgpuPagesRuntime) {
  if (rt.capture.capturing) {
    presentWhileHeld(rt, frameStart())
    return false
  }
  if (rt.views.active !== rt.views.main) return false
  const at = frameStart(),
    { scale } = rt.views.main,
    device = accountOf(rt.run),
    own = ownCosts(scale.pace, at)
  readDevice(
    device,
    rt.run.gpuFramesInFlight,
    at,
    scale.refreshMs ?? Number.NaN,
    own !== null,
    own ?? scale.pace.reading,
  )
  // Every display frame the browser gives, drawn or not: one it did not give makes no frame late.
  scale.ticked(at)
  const slotted = !placedOver(rt.views),
    alone = rt.views.persistent.length === 0,
    left = leftOutBy(rt, at, slotted, alone, device),
    skips = left >= 0
  if (skips) scale.tally[left]++
  presentAtSlot(rt, at, skips, slotted, alone)
  return skips
}

/**
 * Whether the loop's frame of the tick that began — one it draws (`skipsWebgpuFrame`) — puts no
 * image on the canvas itself: its image dated at the tick for a later tick's slot
 * (`presentAtSlot`'s `presentFrom`, read by `../render/encoder.ts` `waitsForSlot`), the pace
 * spacing its images on a refresh it measured. Then it is drawn in a task after the browser's
 * rendering update (`../schedule/frameScheduler.ts`), so the image this tick put on the canvas is
 * handed to the display before the frame's script: the dating set aside meanwhile
 * (`frameAfterUpdate`), so that an image another render begins first — a page's own animation
 * frame callback, an explicit render, a capture — shows at once as one between two ticks does, and
 * dated again where the frame begins (`beginsAfterUpdate`). Only a frame of the main view's loop;
 * an image composed onto the canvas whatever the pace (the frame difference, the surface cache's
 * atlas) goes on at the next update — what the task puts on the canvas is handed by the next
 * tick's update, never sooner.
 *
 * And only where that gives the image earlier: where the frame's lead, read high from its tick
 * (`../schedule/render.ts`), passes the refresh. Its tick's callbacks then end past the next vsync,
 * the update after them with them, the slot's image handed a refresh late; drawn after the update,
 * it is handed first. A lead within the refresh keeps the frame in its tick: there the task would
 * only begin its work past the page's callbacks and the update, its image no earlier. Drawn after
 * the update, its lead holds that update, as the tick's would hold the script before it.
 */
export function drawsAfterUpdate(rt: WebgpuPagesRuntime) {
  const { run, views } = rt,
    { scale } = views.main,
    from = run.presentFrom,
    period = scale.refreshMs
  if (
    views.active !== views.main ||
    !Number.isFinite(from) ||
    !(scale.presentsAfter > 0) ||
    period === null ||
    !(scale.pace.reading.cpu > period)
  )
    return false
  run.frameAfterUpdate = from
  run.presentFrom = scale.flight.begun = Number.NaN
  return true
}

/** The loop's frame drawn after its tick's rendering update begins (`drawsAfterUpdate`): its image
 *  dated at that tick for its slot again, and its due with it (`flight.begun`). */
export function beginsAfterUpdate(rt: WebgpuPagesRuntime) {
  const { run } = rt,
    at = run.frameAfterUpdate ?? Number.NaN
  run.frameAfterUpdate = Number.NaN
  run.presentFrom = rt.views.main.scale.flight.begun = at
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
