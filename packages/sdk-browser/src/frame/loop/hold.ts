import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { sampleWebgpuFrame } from './signature.ts'
import { CPU_STEP } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { beginTaaFrame } from '../../post/taa/frame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameTargetsAwaited, madePending } from '../prepare/targetGrant.ts'
import { asidePending, swapAsideTargets } from '../prepare/targetsAside.ts'
import { displayOwed } from '../prepare/displayMoving.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { deviceAnswering, targetsAwaitedOn } from './deviceAnswer.ts'
import { NOISE_PHASE, unsettledMask } from './unsettled.ts'
import { traceDrawnFrame, traceHeldOnAnswer } from '../../diagnostic/why/holdTrace.ts'
import { beginNoiseImage } from '../render/noiseFrame.ts'
import { taaRuns } from '../backend/state/renderScale.ts'
import { drawsEveryImage } from './everyImage.ts'
import { recordDrawn, recordHeld } from '../../diagnostic/why/image.ts'
import { noteHeldEmpty } from '../../diagnostic/why/heldCensus.ts'
import { BECAUSE, DRAWN_BECAUSE, VERDICT } from '../../diagnostic/why/names.ts'
import { isFinalImage } from '../render/finalImage.ts'
import { lowestBit } from '../../../../math/src/scalar/bits.ts'
import { isAsked } from '../../diagnostic/time/gpu/cadence.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'
/**
 * What a held frame actually did, published as such.
 *
 * It encoded only a present: no cluster was drawn, no pass ran, no CPU step was executed.
 * Republishing the draw counters and the step durations of the last full render would describe
 * work this frame did not do. CUT metrics — held pages, selected triangles, frustum rejection,
 * resident pages — stay intact: it is the same cut, redisplayed, and it still describes what the
 * frame shows.
 */
function recordHeldFrameWork(rt: WebgpuPagesRuntime, presented: boolean, submitMs: number) {
  const { run, timing } = rt
  run.gpuDrawCalls = presented ? 1 : 0
  run.gpuComputeDispatches = 0
  run.blendDrawCalls = 0
  run.submittedTriangles = 0
  run.blendSubmittedTriangles = 0
  // No pass was timed on the device: “unmeasured”, never the duration of another one.
  timing.lastGpuPassMs = null
  timing.lastGpuFrameMs = null
  timing.lastGpuHostGapMs = null
  timing.lastGpuIdleMs = null
  timing.lastSubmitMs = submitMs
  const steps = timing.profiler.row
  steps.fill(0)
  // No tile was pumped: the textures stage stays unmeasured, as on an image with nothing to serve.
  steps[CPU_STEP.tilesPumpMs] = NaN
  steps[CPU_STEP.queueSubmitMs] = submitMs
  steps[CPU_STEP.encodeSubmitMs] = submitMs
  steps[CPU_STEP.submitMs] = submitMs
  steps[CPU_STEP.totalMs] = submitMs
  timing.rowFilled = true
  // The detailed sample describes an encoded frame; this one is not, and does not republish one.
  timing.cpuSample = undefined
}

/** Whether the main view is drawn and a view is placed at a rectangle of its canvas (`world.addView({ rect })`): that view's present draws over what the
 *  main view's took that frame, and keeps nothing of it the frame after (`presentOn`), so the main view presents at each frame, held or drawn. */
function placedOver({ active, main, persistent }: WebgpuPagesRuntime['views']) {
  if (active !== main) return false
  for (let at = 0; at < persistent.length; at++) if (!persistent[at]!.ownsCanvas) return true
  return false
}

/** Whether the held image was presented again: nothing is shown while nothing is drawn yet, targets are not granted or hold no image yet (`freshDisplay`: granted
 *  while the frames were held, the canvas keeping the one it shows), or the image is withheld — till the view has loaded, or while a load blocks on slow streaming
 *  (`firstImage.ts`); nor while its canvas still shows it as it was presented, whole or at its rectangle (`holds`) — a view placed on the main canvas holds
 *  nothing there, and no view is placed over the main one (`placedOver`). */
function presentHeld(rt: WebgpuPagesRuntime, device: GPUDevice, awaited: boolean) {
  const { run, gpu } = rt
  const { presenter, displayTexture } = gpu,
    [width, height] = gpu.displaySize,
    at = rt.views.active.rect
  if (
    !presenter ||
    !displayTexture ||
    run.imageRevision <= 0 ||
    run.imageWithheld ||
    awaited ||
    (presenter.holds(displayTexture, width, height, at) && !placedOver(rt.views))
  )
    return false
  // An image for the canvas alone (`canvasOnly`) is composed onto it whole again, in one pass; else
  // the display colour is made fresh (`freshDisplay`, none while the targets hold no image), copied.
  const kept =
    !at && !run.lost && gpu.composedDisplay === displayTexture ? gpu.canvasOnly : undefined
  if (!kept && !freshDisplay(rt)) return false
  // No image's: work outside the images, timed under its own label while the frame's time is read.
  const encoder = device.createCommandEncoder({ label: 'Trillion3D held present' })
  const { active, main } = rt.views
  const presented = kept
    ? composeKept(rt, encoder, kept)
    : presenter.present(
        encoder,
        displayTexture,
        width,
        height,
        at,
        active === main || active.ownsCanvas,
        active.frame,
      )
  device.queue.submit([encoder.finish()])
  run.imageRevision++
  return presented
}

/** The image `kept` composed onto the whole canvas, the tone table baked again first in the grade
 *  its view drew it in (`WebgpuView.toneDrawn`, as `freshDisplay` does): the canvas holds it. */
function composeKept(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder, kept: KeptComposition) {
  const { gpu } = rt,
    [width, height] = gpu.displaySize,
    grade = rt.views.active.toneDrawn
  if (grade) gpu.deferred!.toneLut.encode(encoder, grade.values, grade.rank)
  gpu.deferred!.recompose(encoder, gpu.displayView!, kept, gpu.presenter!.targetView(width, height))
  gpu.presenter!.composed(gpu.displayTexture!, width, height)
  return true
}

/**
 * A PACED IMAGE IS PUT ON THE CANVAS AT ITS SLOT. At each tick the loop reads, `at`, where the pace
 * spaces the frames (`ScaleControl.presentsAfter`), the main image the loop draws goes on the canvas
 * at its slot's last tick, never with its frame (`../render/encoder.ts` `waitsForSlot`, asked where
 * the composition chooses its target): shown as its slot ends whether its work ends a refresh
 * before or within it, as the reference's pacer presents at the frame's start and its interval;
 * the queue waits for the work, which past the slot is shown as it ends. A tick the loop leaves out
 * (`skips`) puts the image owed on the canvas once due (`presentDue`); a tick it draws puts one
 * still owed on it first (a tick lost, a hidden page), then dates its own (`presentFrom`) — none
 * under a view placed over the main canvas (`placedOver`). The present is the held frame's
 * (`presentHeld`): an image for the canvas alone composed onto it then, its frame having composed
 * nothing (`KeptComposition`), else the display colour copied.
 */
export function presentAtSlot(rt: WebgpuPagesRuntime, at: number, skips: boolean) {
  const { run, gpu } = rt
  if (Number.isFinite(run.presentDue) && (!skips || run.presentDue <= at)) {
    run.presentDue = NaN
    if (gpu.device && !run.lost) presentHeld(rt, gpu.device, frameTargetsAwaited(rt))
  }
  if (!skips) run.presentFrom = placedOver(rt.views) ? NaN : at
}

/** Why a drawn view is drawn again although nothing in it is unsettled (`BECAUSE`): its hold never
 *  kept an image (`firstImage`), else a revision moved since the kept image, the first of them
 *  (asked only now), else what its last keep left unarmed (`confirming` after a change, `unstable`
 *  when its last two images' work differed). */
function movedBecause({ gate }: WebgpuPagesRuntime['run']) {
  const { hold } = gate
  if (hold.unarmed === BECAUSE.firstImage) return BECAUSE.firstImage
  const moved = hold.firstMoved(gate.revisions)
  return moved >= 0 ? BECAUSE.scene + moved : hold.unarmed
}

/**
 * Whether this image is held, and why not: the view stands (`gate.held`), nothing is unsettled, nothing draws it every image (read only then), and it is not the final
 * image of its establishment (`beginNoiseImage`), which is drawn once more, at the canonical phase of the noise, before the view is held on it. `because` is the reason
 * it is drawn by (`DRAWN_BECAUSE`), -1 when it is held: the term (its index), the first work unsettled, why the view does not stand (`movedBecause`), the noise's clock
 * changed.
 */
function holdDecision(rt: WebgpuPagesRuntime) {
  const { run } = rt
  // The work the hold asks: every reason, or none owed to a clock while the world's clock stands.
  let unsettled = unsettledMask(rt, run.frame) & run.gate.hold.asks.reasons
  const held = run.gate.held(),
    established = held && unsettled === 0
  const term = established ? drawsEveryImage(rt) : -1
  if (beginNoiseImage(rt, established && term < 0, taaRuns(rt))) unsettled |= NOISE_PHASE
  // A change of the clock itself (the light began, the temporal pass turned on) draws an image although the gate stands.
  const because =
    term >= 0
      ? term
      : unsettled
        ? BECAUSE.lost + lowestBit(unsettled)
        : !held
          ? movedBecause(run)
          : run.gate.hold.noise.changed
            ? BECAUSE.noiseClock
            : -1
  return { unsettled, established, because }
}

/** The verdict of a drawn image (`VERDICT`), the hold's or one a measurement forces (`drawsForced`): withheld from the screen, drawn into targets swapped in, the noise's
 *  final image (`isFinalImage`), or drawn. */
const drawnVerdict = ({ run }: WebgpuPagesRuntime, swapped: boolean) =>
  run.imageWithheld
    ? VERDICT.withheld
    : swapped
      ? VERDICT.swapped
      : isFinalImage(run)
        ? VERDICT.noiseFinal
        : VERDICT.drawn

/** Whether a frame held here, on no answer, is the still frame the page waits for (`frameHeld`). A
 *  frame held on an answer still in flight is not: that answer asks the next frame, and nothing it
 *  holds is this frame. Nor is one held while targets are made aside: the frame that swaps them in
 *  is drawn; nor while the device's verdict on targets made at once is in flight: refused, the next
 *  is drawn at another size; nor while the targets are kept for a display that moves: its exact size
 *  is drawn once it rests. */
const isStillFrame = (rt: WebgpuPagesRuntime) =>
  !asidePending(rt) && !madePending(rt.gpu) && !displayOwed(rt)

/**
 * A frame whose targets the device has not granted (`targetGrant.ts`) would be drawn without
 * them, an incomplete image (#483): it is held instead, showing the previous image or nothing yet,
 * and `pendingWebgpuFrame` asks the next frame once the device answered. So is a lit frame whose
 * lit program still compiles (#1362): never the unlit stand-in. A capture is never held: it waited
 * for those answers before it began (`deviceAnswering`).
 *
 * The held frame. No CPU step is executed and nothing is re-encoded: the previous frame's colour
 * target IS this frame, to the bit, since nothing it depends on has moved: it is redisplayed.
 *
 * Replaying render bundles alone omits the frame's compute passes and copies.
 * Redisplaying the intact target yields it exactly, and that is the only command encoded — none
 * when the canvas still holds it whole (`holds`): a canvas keeps the image last presented into it.
 * A view placed at a rectangle presents as before: the canvas around it is the main view's.
 *
 * While a measurement forces the session's draws (`drawsForced`), a frame the hold would hold
 * still is drawn instead, for `forced`, after the hold's own decision: an image it draws keeps its
 * reason, the noise's clock runs as ever (each forced image a new sample), and targets made aside
 * are swapped in.
 */
export function holdWebgpuFrame(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { run } = rt,
    awaited = frameTargetsAwaited(rt),
    answered = !deviceAnswering(rt)
  run.stillImage = false
  if ((answered && !awaited) || rt.capture.capturing) {
    const { unsettled, established, because } = holdDecision(rt)
    // Targets the device granted aside enter here, before anything is drawn: this frame is drawn
    // into them, never held on a display colour they never had. Its stillness is the scene's.
    const swapped = !awaited && answered && swapAsideTargets(rt, device)
    if (swapped || because >= 0) {
      run.stillImage = established && !swapped
      return drawImage(
        rt,
        drawnVerdict(rt, swapped),
        because >= 0 ? because : BECAUSE.swapped,
        unsettled,
      )
    }
  }
  // A measurement draws again the image the view would hold still (`drawsForced`). A capture is
  // never forced: the hold draws it for its term (`capturing`), as with no measurement.
  if (drawsForced(rt) && answered && !awaited)
    return drawImage(rt, drawnVerdict(rt, false), BECAUSE.forced, 0)
  run.frameHeld = answered && isStillFrame(rt)
  run.presentFrom = NaN // no image of this tick waits for a slot: a later render presents its own
  const verdict = !answered
    ? VERDICT.heldOnAnswer
    : awaited
      ? VERDICT.targetsAwaited
      : VERDICT.still
  // Held on an answer, or on targets the device has not granted, a frame drew nothing: no image of the view's number, whatever `frameHeld` says.
  run.heldEmpty = verdict !== VERDICT.still
  // Held on targets, the frame names the grant it waits for: in flight, or refused and waiting to ask again.
  if (verdict === VERDICT.targetsAwaited) run.heldOn = targetsAwaitedOn(rt)
  // A frame held on an answer, or on targets not granted, drew no image, so none was there to time: said among the frames the GPU timer left out.
  if (run.heldEmpty) {
    noteHeldEmpty(rt)
    rt.timing.gpuTiming?.skippedAnswering()
    if (rt.diag.traceEnabled) traceHeldOnAnswer(rt, verdict)
  }
  recordHeld(rt, verdict)
  // Whether this held frame is an image of the view's number is `advanceImageNumber`'s rule (`imageNumber.ts`), applied by the frame entry.
  const start = cpuNow()
  const presented = presentHeld(rt, device, awaited)
  recordHeldFrameWork(rt, presented, msSince(start))
  return true
}

/** A drawn image, `because` the reason it is drawn by (`BECAUSE`): it enters the accumulation and
 *  is recorded (`recordDrawn`). */
function drawImage(rt: WebgpuPagesRuntime, verdict: number, because: number, unsettled: number) {
  const { run } = rt
  if (rt.diag.traceEnabled) traceDrawnFrame(rt, verdict, because, unsettled)
  // Only an image that is drawn enters the accumulation: a held one leaves it as is (#26).
  beginTaaFrame(rt, run.gate.cam)
  run.frameHeld = false
  run.heldEmpty = false
  recordDrawn(rt, verdict, because, unsettled)
  return false
}

/** Whether the session's draws are forced (`WebgpuTimingState.forced`): the one integer test of
 *  the hold where it would hold still (`holdWebgpuFrame`). */
const drawsForced = (rt: WebgpuPagesRuntime) => isAsked(rt.timing.forced)

/** The reason of an image a measurement forces (`run.drawnBecause`). */
const FORCED = DRAWN_BECAUSE[BECAUSE.forced]

/** Stores the frame that has just been fully encoded and submitted: it alone allows a hold. The
 *  witness does not see a settle frame: two identical ordinary frames remain two consecutive frames
 *  in its eyes. An image a measurement forces (`drawsForced`, this frame's `drawnBecause`) is kept
 *  by none: the hold stands on the frame kept before; one the hold draws for its own reason
 *  meanwhile is kept as ever. */
export function keepWebgpuFrame(rt: WebgpuPagesRuntime) {
  const { gate, textureConverging, drawnBecause } = rt.run
  if (textureConverging || drawnBecause === FORCED) return
  sampleWebgpuFrame(rt, gate.hold.sample)
  // The causes since are the next image's (`world.diagnostic.why`).
  gate.keep()
}
