// The paced image's slot (`../framePace.ts`): the main image the loop draws goes on the canvas a
// fixed number of ticks after its frame began, and a frame drawn before the last image went on the
// canvas holds its submit till that present.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { frameTargetsAwaited } from '../prepare/targetGrant.ts'
import { abandonFrameEncoder, submitColorCopy } from '../render/encoder.ts'
import { readsAfterHeld } from '../io/displayRead.ts'
import type { CanvasOnly } from '../backend/state/gpu.ts'
import type { SizedTexture } from '../../gpu/core/sizedTexture.ts'
import { NO_IMAGE } from '../../gpu/core/canvasRecord.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { flightSent } from '../framePaceFlight.ts'
import { canvasHolds, presentHeld, presentTexture } from './present.ts'
import { followAside, keepAside, letAsideGo } from './owedAside.ts'
import { imageSent, stepPut, takeStep } from './imageDelay.ts'
import { dropForSlot, dueImage, owedForSlot, shownAtSlot } from './slotShown.ts'

/** The main image owed at its slot while a frame drawn before it went on, and that frame's submit
 *  held for it (`WebgpuRunState.owed`): one record a run, its fields written in place. */
export type OwedImage = {
  /** When the image goes on the canvas, ms on the frames' clock (`presentDue`); NaN, none owed. */
  due: number
  /** When its frame's world was stepped, ms on the CPU clock (`imageDelay.ts`). */
  step: number
  /** Its number in the world (`NO_IMAGE`: none), which its present tells
   *  (`WebgpuGpuState.displayImage`). */
  image: number
  /** What it was composed into: the canvas alone (`canvasOnly`) or the display colour; or, where
   *  the frame held behind it was sent before its slot, the texture kept while frames hold their
   *  submits, drawn into aside (`drawnAside`, `owedAside.ts`). */
  kept: CanvasOnly | undefined
  display: GPUTexture | undefined
  aside: SizedTexture | undefined
  drawnAside: boolean
  /** The loop's frames begun since the image drawn aside last went on the canvas, no door drawing
   *  into it (`owedAside.ts` `followAside`). */
  idle: number
  /** The held image: its last part, the selection riding in it, the size it was drawn at, and what
   *  follows its submit (`afterImage`). None while no frame holds its submit; its image waits for
   *  its own slot (`presented`). */
  part: GPUCommandEncoder | undefined
  selection: WebgpuPagesRuntime['timing']['frameSelection']
  width: number
  height: number
  then: ((rt: WebgpuPagesRuntime) => void) | undefined
}

/** Whether an image is owed at its slot while a frame drawn before it went on. */
const owesPresent = ({ run }: WebgpuPagesRuntime) => Number.isFinite(run.owed?.due)

/** Whether a main image waits for its slot: owed there (`owesPresent`), or drawn and due there
 *  (`presentDue`), its record made at the loop's next tick. No present outside a tick puts anything
 *  of the main view's on the canvas before it (`hold.ts`): it goes there at its slot, never earlier. */
export const awaitsSlot = (rt: WebgpuPagesRuntime) =>
  Number.isFinite(rt.run.presentDue) || owesPresent(rt)

/** Whether the frame drawn now holds its image's submit (`sendImage`): an image drawn, not sent. */
export const holdsImage = ({ run }: WebgpuPagesRuntime) => run.owed?.part !== undefined

/** The owed image of `run`, made at the first image owed (`WebgpuRunState.owed`). */
const owedOf = (run: WebgpuPagesRuntime['run']) =>
  (run.owed ??= {
    due: NaN,
    step: NaN,
    image: NO_IMAGE,
    kept: undefined,
    display: undefined,
    aside: undefined,
    drawnAside: false,
    idle: 0,
    part: undefined,
    selection: undefined,
    width: 0,
    height: 0,
    then: undefined,
  })

/**
 * A PACED IMAGE IS PUT ON THE CANVAS AT ITS SLOT. At each tick the loop reads, `at`, where the
 * pace spaces the frames (`ScaleControl.presentsAfter`), the main image the loop draws goes on the
 * canvas `presentsAfter` ticks later, never with its frame (`../render/encoder.ts`
 * `waitsForSlot`): shown a refresh later whether its work ends a refresh before or within that
 * one. The device runs
 * its work in the order submitted, and a present behind the next frame's work would wait for it:
 * a tick the loop draws puts an image still owed on the canvas first (a tick lost, a hidden page)
 * — unless the image is the only one the loop draws and goes at its slot (`alone`, `slot`), where
 * the frame drawn now holds its submit till that present (`sendImage`), the pace's images a
 * refresh later (`../framePace.ts` `late`). A tick the loop leaves out (`skips`) puts the image
 * owed on the canvas once due (`presentDue`), the frame held behind it then sent; a tick it draws
 * dates its own (`presentFrom`) where the images go at their `slot`, not under a view placed over
 * the canvas. Whether it put an image on the canvas.
 */
export function presentAtSlot(
  rt: WebgpuPagesRuntime,
  at: number,
  skips: boolean,
  slot: boolean,
  alone: boolean,
) {
  const { run, gpu } = rt,
    { owed } = run
  let put = false
  if (owed && Number.isFinite(owed.due) && (!skips || owed.due <= at)) put = release(rt, owed)
  if (Number.isFinite(run.presentDue) && (!skips || run.presentDue <= at)) {
    if (!skips && run.presentDue > at && slot && alone) {
      const owing = owedOf(run)
      owing.due = run.presentDue
      owing.step = run.delay.waiting
      owing.image = gpu.displayImage
      owing.kept = gpu.canvasOnly
      owing.display = gpu.composedDisplay
      owedForSlot(run)
    } else if (presentDueImage(rt)) put = true
    run.presentDue = run.delay.waiting = NaN
  }
  const { flight } = rt.views.main.scale
  if (!skips) {
    run.presentFrom = slot ? at : NaN
    // A frame begins: the wait past its cadence a missed refresh asked is spent (`behind`).
    flight.shift = 0
  }
  flight.begun = skips ? NaN : at
  if (owed) followAside(rt, owed, !skips)
  return put
}

/** The image due at its slot put on the canvas (`presentHeld`): shown there, or already shown — the
 *  canvas holds the display as it was presented, and the display holds that very image
 *  (`canvasHolds`, `displayImage`) —, its delay to the canvas taken either way; else, never put on,
 *  dropped. Whether it was put on now. */
function presentDueImage(rt: WebgpuPagesRuntime) {
  const { run, gpu } = rt
  const holds = canvasHolds(rt) && gpu.displayImage === dueImage(run)
  const put = !!gpu.device && !run.lost && presentHeld(rt, gpu.device, frameTargetsAwaited(rt))
  if (put || holds) {
    stepPut(run.delay, run.delay.waiting)
    shownAtSlot(rt, 'due')
  } else dropForSlot(rt, 'due')
  return put
}

/** The first main image waiting for its slot put on the canvas as a capture takes the slot, before
 *  the capture's own work reaches the device (`../io/captureAside.ts`): the one owed, the frame held
 *  behind it sent, that frame's image left for its own slot (`presentDue`), which the ticks the
 *  capture holds reach (`presentWhileHeld`); else the one due. One image: a second put on in the
 *  same task would leave the first never seen. */
export function presentFirstWaiting(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  if (!owed || !Number.isFinite(owed.due)) {
    presentAtSlot(rt, Infinity, true, false, false)
    return
  }
  release(rt, owed)
  rt.views.main.scale.flight.begun = NaN
}

/** `presentAtSlot` at a tick left out at `at` (`presentWhileHeld`): made once, handed what it
 *  reads, no closure a tick. */
const presentLeftOut = (rt: WebgpuPagesRuntime, at: number) =>
  presentAtSlot(rt, at, true, false, false)

/** A tick the loop reads at `at` while a capture holds its frames (`interactiveFrame.ts`
 *  `skipsWebgpuFrame`): the main image owed or due at its slot goes on the canvas once due, as at a
 *  tick left out (`presentAtSlot`), judged in the main view's state while the capture draws its
 *  own — no image drawn waits out the capture. Whether it put one. */
export const presentWhileHeld = (rt: WebgpuPagesRuntime, at: number) =>
  rt.views.active === rt.views.main
    ? presentLeftOut(rt, at)
    : onView(rt, rt.views.main, presentLeftOut, at)

/**
 * A frame the loop lives without its image (`../../session/engine/types.ts` `foreseeImage`): every
 * main image waiting for its slot goes on the canvas now — the one owed, the frame held behind it
 * sent, then that frame's own (`presentAtSlot`, every slot due) —, the texture the owed image was
 * drawn aside into is let go (`letAsideGo`), and what was retired is freed at once: no tick puts an
 * image on at its slot while the session does not draw, and no frame's submit frees what it
 * retired. Left waiting, the held frame's encoder, open, kept back every resource retired on the
 * device after it, other sessions' too (`destroyRetired`), and its image, encoded before, went on
 * the canvas once the session drew again. The canvas it does not draw on shows the newest image.
 */
export function letWaitingGo(rt: WebgpuPagesRuntime) {
  if (awaitsSlot(rt) || rt.run.owed?.aside) mainView(rt, presentAllWaiting)
}

/** Every image waiting for its slot put on the canvas, the aside let go, the retired freed
 *  (`letWaitingGo`). Under the main view's state. */
function presentAllWaiting(rt: WebgpuPagesRuntime) {
  presentAtSlot(rt, Infinity, true, false, false)
  const { owed } = rt.run,
    { device } = rt.gpu
  if (owed) letAsideGo(rt, owed)
  if (device) destroyRetired(device)
}

/** The owed image put on the canvas, then the frame held for it sent behind it, each whatever the
 *  other threw; both taken off the record first, so that a read the present makes finds nothing
 *  held. On a lost device the held frame is dropped (`dropOwed`). Under the main view's state.
 *  Whether the image went on the canvas. */
function release(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { gpu, run } = rt
  if (run.lost || !gpu.device) return (dropOwed(rt), false)
  const { kept, display, drawnAside, part, selection, then, step, image } = owed,
    shown = gpu.displayImage
  clearOwed(owed)
  gpu.displayImage = image
  try {
    // The owed image drawn aside goes on the canvas from there, as the display colour would.
    const put = drawnAside
      ? presentTexture(rt, gpu.device, owed.aside!.texture, frameTargetsAwaited(rt))
      : presentOwed(rt, kept, display, part !== undefined)
    if (put) {
      stepPut(run.delay, step)
      shownAtSlot(rt, 'owed')
    } else dropForSlot(rt, 'owed')
    return put
  } finally {
    gpu.displayImage = shown
    if (part) sendPart(rt, part, selection, owed, then)
  }
}

/** No image owed, none drawn aside, no frame held (`OwedImage`): the record as the first image owed
 *  finds it, its aside texture kept for the next door (`owedAside.ts`). */
function clearOwed(owed: OwedImage) {
  owed.due = owed.step = NaN
  owed.drawnAside = false
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
}

/** The frame held behind the owed image taken off the record and sent, its image left for its own
 *  slot (`sendPart`); the owed image stays owed. */
function sendHeld(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { part, selection, then } = owed
  owed.part = owed.selection = owed.then = undefined
  if (part) sendPart(rt, part, selection, owed, then)
}

/** The owed image put on the canvas from what it was composed into (`kept`, `display`), the frame
 *  drawn since composing its own: the canvas holds the owed image, not that one, which a frame
 *  held since composed — into the same display colour where the owed one was copied from it. */
function presentOwed(
  rt: WebgpuPagesRuntime,
  kept: CanvasOnly | undefined,
  display: GPUTexture | undefined,
  heldSince: boolean,
) {
  const { gpu } = rt,
    { canvasOnly, composedDisplay } = gpu,
    composedSince = heldSince || kept !== canvasOnly || display !== composedDisplay
  gpu.canvasOnly = kept
  gpu.composedDisplay = display
  try {
    return presentHeld(rt, gpu.device!, frameTargetsAwaited(rt))
  } finally {
    gpu.canvasOnly = canvasOnly
    gpu.composedDisplay = composedDisplay
    // A frame composed since rewrote that display: the canvas is not known to hold its image.
    if (composedSince) gpu.presenter?.submitted(gpu.displayTexture)
  }
}

/** The held image's `part` sent with the selection riding in it at the size it was drawn at, its
 *  image put on the canvas at its own slot (`presented`), due when its frame's was and begun at its
 *  frame's tick (`held`, `heldBegun`), then what follows its submit. */
function sendPart(
  rt: WebgpuPagesRuntime,
  part: GPUCommandEncoder,
  selection: OwedImage['selection'],
  { width, height }: OwedImage,
  then: OwedImage['then'],
) {
  const { timing, gpu } = rt,
    { flight } = rt.views.main.scale
  timing.frameEncoder = part
  timing.frameSelection = selection
  const { held, heldBegun } = flight
  // A pyramid stands for the next image once the part that built it is sent (`notePyramidBuilt`):
  // this one, or a part its image's cut held before it, sent ahead of it in the same `takeImage`
  // (`../render/encoder.ts`).
  submitMain(rt, gpu.device!, part, height, width, true, held, heldBegun, rt.run.delay.held, true)
  then?.(rt)
}

/** The image submitted (`submitColorCopy`), and where the device took it as a main image of the
 *  ones it runs (`gpuFramesInFlight`), when it is `due` on the display and the tick its frame
 *  `begun` at, when it was sent and whether its frame `held` it for a slot (`flightSent`), and when
 *  its world was stepped (`step`, `imageSent`) — filed whatever
 *  the closing of the submit threw after the queue took it: each answer of the device reads the
 *  image it answers for. */
function submitMain(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: GPUCommandEncoder,
  height: number,
  width: number,
  presented: boolean,
  due: number,
  begun: number,
  step: number,
  held: boolean,
) {
  const { run } = rt,
    before = run.gpuFramesInFlight
  try {
    submitColorCopy(rt, device, part, height, width, presented)
  } finally {
    const took = run.gpuFramesInFlight > before
    if (took) flightSent(rt.views.main.scale.flight, due, begun, run.delay.sentAt, held)
    imageSent(run.delay, step, took)
  }
}

/** The step of the frame drawn now, taken by its main image (`takeStep`); NaN for another view's. */
const stepOf = ({ views, run }: WebgpuPagesRuntime) =>
  views.active === views.main ? takeStep(run.delay) : NaN

/** The tick the main frame drawn now began at (`Flight.begun`), read once, by its frame's main
 *  image; NaN for another view's image or an image no tick began (an explicit render). */
function begunOf({ views }: WebgpuPagesRuntime) {
  if (views.active !== views.main) return NaN
  const { flight } = views.main.scale,
    { begun } = flight
  flight.begun = NaN
  return begun
}

/** When the main image of a frame `begun` at a tick is due on the display: that tick and its delay,
 *  the pace's `presentsAfter` and a refresh (`createFlight`); NaN for an image no tick began, a
 *  refresh not measured, or an image the pace does not space — shown as its work ends, the
 *  device's queue bounded by the admission alone (`interactiveFrame.ts` `deviceSaturated`), a loop
 *  with no GPU timer among them. */
function dueOf({ views }: WebgpuPagesRuntime, begun: number) {
  const { scale } = views.main,
    period = scale.refreshMs,
    after = scale.presentsAfter
  return period === null || after === 0 ? NaN : begun + (after + 1) * period
}

/** The main image's submit (`submitColorCopy`): held where an image is owed at its slot, `part` is
 *  the frame's own last part — a frame drawn before the slot (`presentAtSlot`) — and its image
 *  waits for its own slot, taking no canvas texture now (`presentDue`); the frame's encoder and
 *  the selection riding in it set aside till then. Sent now otherwise, the image owed put on the
 *  canvas first. */
export function sendImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: GPUCommandEncoder,
  height: number,
  width: number,
  presented: boolean,
) {
  const { timing, run } = rt,
    { owed } = run,
    begun = begunOf(rt),
    due = dueOf(rt, begun),
    step = stepOf(rt)
  if (
    !owed ||
    !Number.isFinite(owed.due) ||
    owed.part !== undefined ||
    part !== timing.frameEncoder ||
    !Number.isFinite(run.presentDue)
  ) {
    // An image sent now — one that takes the canvas itself — never goes before the one owed; one
    // composed onto it with its frame (`presented`, no slot) is the canvas's whatever is put on
    // before it: the owed image drawn aside is left unshown, never put on to be drawn over.
    if (owed && Number.isFinite(owed.due) && owed.part === undefined) {
      if (presented && owed.drawnAside && !Number.isFinite(run.presentDue)) {
        clearOwed(owed)
        dropForSlot(rt, 'owed')
      } else release(rt, owed)
    }
    return submitMain(rt, device, part, height, width, presented, due, begun, step, false)
  }
  owed.part = part
  owed.selection = timing.frameSelection
  owed.width = width
  owed.height = height
  rt.views.main.scale.flight.held = due
  rt.views.main.scale.flight.heldBegun = begun
  run.delay.held = step
  timing.frameEncoder = timing.frameSelection = undefined
}

/** What follows the main image's submit, `then`: once the image is sent — at once, or behind the
 *  present its frame holds its submit for. */
export function afterImage(rt: WebgpuPagesRuntime, then: (rt: WebgpuPagesRuntime) => void) {
  const { owed } = rt.run
  if (owed && owed.part !== undefined) owed.then = then
  else then(rt)
}

/** `work` with the main view drawn: an owed image and a held frame are judged in its state. */
const mainView = (rt: WebgpuPagesRuntime, work: (rt: WebgpuPagesRuntime) => void) =>
  rt.views.active === rt.views.main ? work(rt) : onView(rt, rt.views.main, work)

/** The door's release (`releaseHeld`), the run's record read with the main view drawn: a frame
 *  holding its submit is sent now, the image owed ahead of it drawn aside to go on the canvas at its
 *  own slot, never before (`keepAside`) — put on now where the display holds no image of it. */
function releaseOwed(rt: WebgpuPagesRuntime) {
  const owed = rt.run.owed!
  if (!owed.part || rt.run.lost || !keepAside(rt, owed)) return release(rt, owed)
  sendHeld(rt, owed)
}

/**
 * THE DOOR OF THE HELD FRAME: a frame holding its submit is sent at once, the image it waits for
 * drawn aside first, before anything follows or reads its image — another image begins, a wait for
 * the device, a capture, a read of the display colour (`../io/displayRead.ts`, every reader of it)
 * or of the image (`../io/hostApi.ts` `captureImage`) —: nothing reaches the device ahead of its
 * work, what is read is the image drawn last, and the image it waited for goes on the canvas at its
 * own slot, never before (`releaseOwed`, `owedAside.ts`). An image owed with no frame held
 * goes on the canvas first where another view's image begins, judged in the main view's state, not
 * in that view's. Under the main view's state.
 */
export function releaseHeld(rt: WebgpuPagesRuntime) {
  if (holdsImage(rt) || (owesPresent(rt) && rt.views.active !== rt.views.main))
    mainView(rt, releaseOwed)
}

readsAfterHeld(releaseHeld)

/** The session goes: a held frame is dropped unsent (`abandonFrameEncoder`), nothing owed — the
 *  image owed, and the held frame's, said never shown (`owedDropped`). */
export function dropOwed(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  // The image due at its slot goes with the session too, its frame held or sent, owed or not.
  dropForSlot(rt, 'due')
  if (!owed) return
  const { part, selection } = owed
  clearOwed(owed)
  letAsideGo(rt, owed)
  dropForSlot(rt, 'owed')
  if (part === undefined) return
  rt.timing.frameEncoder = part
  rt.timing.frameSelection = selection
  abandonFrameEncoder(rt)
}
