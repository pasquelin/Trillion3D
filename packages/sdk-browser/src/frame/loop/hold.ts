import { endHeldFlight, endLeftFlights } from './flightsLeft.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { sampleWebgpuFrame } from './signature.ts'
import { CPU_STEP } from '../../diagnostic/time/stage/cpuStepTable.ts'
import { beginTaaFrame, undoTaaFrame } from '../../post/taa/frame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameTargetsAwaited, madePending } from '../prepare/targetGrant.ts'
import { asidePending, swapAsideTargets } from '../prepare/targetsAside.ts'
import { displayOwed } from '../prepare/displayMoving.ts'
import { presentHeld } from './present.ts'
import { awaitsSlot } from './slot.ts'
import { deviceAnswering, targetsAwaitedOn } from './deviceAnswer.ts'
import { CAMERA_MOVE_WORK, NOISE_PHASE, unsettledMask } from './unsettled.ts'
import {
  dropDrawnFrame,
  noteDrawnFrame,
  traceDrawnFrame,
  traceHeldOnAnswer,
} from '../../diagnostic/why/holdTrace.ts'
import { beginNoiseImage } from '../render/noiseFrame.ts'
import { taaRuns } from '../backend/state/renderScale.ts'
import { drawsEveryImage } from './everyImage.ts'
import { recordDrawn, recordHeld, recordNotDrawn } from '../../diagnostic/why/image.ts'
import { drawnForSlot, mainDrawn } from './slotShown.ts'
import { noteHeldEmpty } from '../../diagnostic/why/heldCensus.ts'
import { BECAUSE, DRAWN_FORCED, VERDICT } from '../../diagnostic/why/names.ts'
import { isFinalImage } from '../render/finalImage.ts'
import { composedImageNumber, heldStill } from './imageNumber.ts'
import { lowestBit } from '../../../../math/src/scalar/bits.ts'
import { isAsked } from '../../diagnostic/time/gpu/cadence.ts'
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
  run.postDrawCalls = 0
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

/** Why a drawn view is drawn again although nothing in it is unsettled (`BECAUSE`): its hold never
 *  kept an image (`firstImage`), else a revision moved since the kept image, the first of them
 *  (asked only now) — `view` here a view setting (the depth range or the quality threshold alone,
 *  the camera's post-process, the main view's place, …) or a camera's move its last image drawn
 *  already showed but its hold never kept, the camera's own move since that image being named
 *  before (`drawnBecause`) —, else what its last keep left unarmed (`confirming` after
 *  a change, `unstable` when its last two images' work differed). */
function movedBecause({ gate }: WebgpuPagesRuntime['run']) {
  const { hold } = gate
  if (hold.unarmed === BECAUSE.firstImage) return BECAUSE.firstImage
  const moved = hold.firstMoved(gate.revisions)
  return moved >= 0 ? BECAUSE.scene + moved : hold.unarmed
}

/** The reason a drawn image is named by (`DRAWN_BECAUSE`), -1 when it is held: the term (its index), `view` when the camera moved since the view's last image drawn
 *  (`cameraMoving`) and nothing is unsettled but the work its move owes itself (`CAMERA_MOVE_WORK`: the cause, named before it), the first work unsettled, why the view
 *  does not stand (`movedBecause`), the noise's clock changed. */
function drawnBecause(
  run: WebgpuPagesRuntime['run'],
  term: number,
  unsettled: number,
  held: boolean,
) {
  if (term >= 0) return term
  if (!held && (unsettled & ~CAMERA_MOVE_WORK) === 0 && run.gate.hold.cameraMoving)
    return BECAUSE.view
  if (unsettled) return BECAUSE.lost + lowestBit(unsettled)
  if (!held) return movedBecause(run)
  // A change of the clock itself (the light began, the temporal pass turned on) draws an image although the gate stands.
  return run.gate.hold.noise.changed ? BECAUSE.noiseClock : -1
}

/**
 * Whether this image is held, and why not: the view stands (`gate.held`), nothing is unsettled, nothing draws it every image (read only then), and it is not the final
 * image of its establishment (`beginNoiseImage`), which is drawn once more, at the canonical phase of the noise, before the view is held on it. `because` is the
 * reason it is drawn by (`drawnBecause`), -1 when it is held: the hold draws an image for any reason (`holdWebgpuFrame`).
 */
function holdDecision(rt: WebgpuPagesRuntime) {
  const { run } = rt
  // The work the hold asks: every reason, or none owed to a clock while the world's clock stands.
  let unsettled = unsettledMask(rt, run.frame) & run.gate.hold.asks.reasons
  const held = run.gate.held(),
    established = held && unsettled === 0
  const term = established ? drawsEveryImage(rt) : -1
  if (beginNoiseImage(rt, established && term < 0, taaRuns(rt))) unsettled |= NOISE_PHASE
  return { unsettled, established, because: drawnBecause(run, term, unsettled, held) }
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
  const flying = rt.views.active === rt.views.main && endLeftFlights(rt)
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
  // A flight that ended, or may yet be left, has the next frame asked: a view may be held on it (`flightsLeft.ts`).
  run.frameHeld = answered && isStillFrame(rt) && !flying && !endHeldFlight(rt)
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
  // An image waiting for its slot goes on the canvas there, never earlier (`slot.ts`).
  const start = cpuNow()
  const presented = !awaitsSlot(rt) && presentHeld(rt, device, awaited)
  recordHeldFrameWork(rt, presented, msSince(start))
  return true
}

/** An image asked, `because` the reason it is drawn by (`BECAUSE`): it enters the accumulation, its
 *  verdict noted (`run.imageAsked`) — published and traced once it is submitted (`imageDrawn`), or
 *  as not drawn (`imageNotDrawn`), never here. */
function drawImage(rt: WebgpuPagesRuntime, verdict: number, because: number, unsettled: number) {
  const { run } = rt,
    asked = run.imageAsked
  // The decision as the hold took it, traced once the image is submitted (`imageDrawn`).
  if (rt.diag.traceEnabled) noteDrawnFrame(rt, verdict, because, unsettled)
  // Only an image that is drawn enters the accumulation: a held one leaves it as is (#26), and one
  // not drawn puts it back (`undoTaaFrame`).
  beginTaaFrame(rt, run.gate.cam)
  run.frameHeld = false
  run.heldEmpty = false
  asked.verdict = verdict
  asked.because = because
  asked.unsettled = unsettled
  asked.forSlot = false
  return false
}

/** The image asked of the drawn view was drawn at the frame's pose and submitted: recorded
 *  (`recordDrawn`), and its poses the ones the next frame keeps (`posesDrawn`). One the frame pace
 *  puts on the canvas at its slot, a refresh or more on (`forSlot`), is not on it yet: recorded
 *  `drawnOwed`, shown at its present (`slotShown.ts`). Once an image. */
export function imageDrawn(rt: WebgpuPagesRuntime) {
  const { run } = rt,
    asked = run.imageAsked
  if (asked.verdict < 0) return
  traceDrawnFrame(rt)
  if (asked.forSlot)
    drawnForSlot(
      rt,
      asked.verdict,
      asked.because,
      recordDrawn(rt, VERDICT.drawnOwed, asked.because, asked.unsettled),
    )
  else {
    recordDrawn(rt, asked.verdict, asked.because, asked.unsettled)
    if (rt.views.active === rt.views.main) mainDrawn(run, composedImageNumber(rt))
  }
  asked.verdict = -1
  run.gate.hold.drawn()
  run.gpuSelection?.posesDrawn()
}

/** The image asked of the drawn view was not drawn, for `reason` (`NOT_DRAWN`): recorded so
 *  (`recordNotDrawn`), never as drawn; its temporal clocks put back (`undoTaaFrame`) and its poses
 *  not kept (`posesDrawn` not called), so that it advances neither; the next frame asks again
 *  (`notDrawn`, `unsettled.ts`). The first reason said stands: once an image. */
export function imageNotDrawn(rt: WebgpuPagesRuntime, reason: number) {
  const asked = rt.run.imageAsked
  if (asked.verdict < 0) return
  undoTaaFrame(rt)
  dropDrawnFrame(rt)
  recordNotDrawn(rt, asked.because, asked.unsettled, reason)
  asked.verdict = -1
}

/** Whether the session's draws are forced (`WebgpuTimingState.forced`): the one integer test of
 *  the hold where it would hold still (`holdWebgpuFrame`). */
const drawsForced = (rt: WebgpuPagesRuntime) => isAsked(rt.timing.forced)

/** Whether the view's last frame showed the image its hold holds: held still — an image of the view's number (`heldStill`) —, or drawn
 *  again only because a measurement forces the session's draws (`drawsForced`), as a reference's stand does. */
export const heldImage = (
  run: Pick<WebgpuPagesRuntime['run'], 'frameHeld' | 'heldEmpty' | 'drawnBecause'>,
) => heldStill(run) || run.drawnBecause === DRAWN_FORCED

/** Stores the frame that has just been fully encoded and submitted: it alone allows a hold. The
 *  witness does not see a settle frame: two identical ordinary frames remain two consecutive frames
 *  in its eyes. An image a measurement forces (`drawsForced`, this frame's `drawnBecause`) is kept
 *  by none: the hold stands on the frame kept before; one the hold draws for its own reason
 *  meanwhile is kept as ever. */
export function keepWebgpuFrame(rt: WebgpuPagesRuntime) {
  const { gate, textureConverging, drawnBecause } = rt.run
  if (textureConverging || drawnBecause === DRAWN_FORCED) return
  sampleWebgpuFrame(rt, gate.hold.sample)
  // The causes since are the next image's (`world.diagnostic.why`).
  gate.keep()
}
