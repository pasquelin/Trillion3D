// The paced image's slot (`../framePace.ts`): the main image the loop draws goes on the canvas a
// fixed number of ticks after its frame began, and a frame drawn before the last image went on the
// canvas holds its submit till that present.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { frameTargetsAwaited } from '../prepare/targetGrant.ts'
import { abandonFrameEncoder, submitColorCopy } from '../render/encoder.ts'
import { readsAfterHeld } from '../io/displayRead.ts'
import type { CanvasOnly } from '../backend/state/gpu.ts'
import { flightSent } from '../framePace.ts'
import { presentHeld } from './present.ts'
import { imageShown } from './imageShown.ts'
import { CADENCE } from './cadenceTally.ts'
import { timeRead } from '../../diagnostic/time/filing.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { followAside, keepAside, leaveAside, letAsideGo, presentAside } from './owedAside.ts'

/** The main image owed at its slot while a frame drawn before it went on, and that frame's submit
 *  held for it (`WebgpuRunState.owed`): one record a run, its fields written in place. */
export type OwedImage = {
  /** When the image goes on the canvas, ms on the frames' clock (`presentDue`); NaN, none owed. */
  due: number
  /** Its number in the world (`ImageClock`), told to what reads the canvas as it goes there
   *  (`imageShown`): a frame drawn since numbers its own. */
  image: number
  /** What it was composed into: the canvas alone (`canvasOnly`) or the display colour; or, where
   *  the frame held behind it was sent before its slot, the texture kept while frames hold their
   *  submits, drawn into aside (`drawnAside`, `owedAside.ts`). */
  kept: CanvasOnly | undefined
  display: GPUTexture | undefined
  aside: GPUTexture | undefined
  drawnAside: boolean
  /** The held image: its last part, the selection riding in it, the size it was drawn at, and what
   *  follows its submit (`afterImage`). None while no frame holds its submit; its image waits for
   *  its own slot (`presented`). */
  part: GPUCommandEncoder | undefined
  selection: WebgpuPagesRuntime['timing']['frameSelection']
  width: number
  height: number
  then: ((rt: WebgpuPagesRuntime) => void) | undefined
  /** When the frame held its submit, ms on the CPU clock, while a reader of the frame's time is
   *  open (`heldFor`); NaN otherwise. */
  heldAt: number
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
    image: -1,
    kept: undefined,
    display: undefined,
    aside: undefined,
    drawnAside: false,
    part: undefined,
    selection: undefined,
    width: 0,
    height: 0,
    then: undefined,
    heldAt: Number.NaN,
  })

/**
 * A PACED IMAGE IS PUT ON THE CANVAS AT ITS SLOT. At each tick the loop reads, `at`, where the
 * pace spaces the frames (`ScaleControl.presentsAfter`), the main image the loop draws goes on the
 * canvas `presentsAfter` ticks later, never with its frame (`../render/encoder.ts`
 * `waitsForSlot`): shown a refresh later whether its work ends a refresh before or within that
 * one, as the reference's pacer presents at the frame's start and its interval. The device runs
 * its work in the order submitted, and a present behind the next frame's work would wait for it:
 * a tick the loop draws puts an image still owed on the canvas first (a tick lost, a hidden page)
 * — unless the image is the only one the loop draws and goes at its slot (`alone`, `slot`), where
 * the frame drawn now holds its submit till that present (`sendImage`), the pace's images a
 * refresh later (`../framePace.ts` `late`). A tick the loop leaves out (`skips`) puts the image
 * owed on the canvas once due (`presentDue`), the frame held behind it then sent; a tick it draws
 * dates its own (`presentFrom`) where the images go at their `slot`, not under a view placed over
 * the canvas. Each image put on the canvas at its slot is told with its own number, kept with its due
 * (`presentImage`) — never the last frame begun, a page's render held between two ticks numbering
 * one —, right after its submit, in this task (`imageShown`).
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
  if (owed && Number.isFinite(owed.due) && (!skips || owed.due <= at)) release(rt, owed)
  if (Number.isFinite(run.presentDue) && (!skips || run.presentDue <= at)) {
    if (!skips && run.presentDue > at && slot && alone) {
      const owing = owedOf(run)
      owing.due = run.presentDue
      owing.image = run.presentImage
      owing.kept = gpu.canvasOnly
      owing.display = gpu.composedDisplay
    } else if (gpu.device && !run.lost && presentHeld(rt, gpu.device, frameTargetsAwaited(rt)))
      imageShown(gpu.presenter?.canvas, run.presentImage)
    run.presentDue = NaN
    run.presentImage = -1
  }
  if (!skips) run.presentFrom = slot ? at : NaN
  rt.views.main.scale.flight.begun = skips ? NaN : at
  if (owed) followAside(rt, owed)
}

/** The first main image waiting for its slot put on the canvas as a capture takes the slot, which
 *  holds the loop's frames for its length (`../io/captureAside.ts`): the one owed, the frame held
 *  behind it sent — nothing the capture draws reaches the device ahead of the held work —, that
 *  frame's image left for its own slot (`presentDue`), which a tick the capture holds reaches
 *  (`presentWhileHeld`); else the one due. One image: a second put on in the same task would leave
 *  the first never seen. */
export function presentFirstWaiting(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  if (!owed || !Number.isFinite(owed.due)) return presentAtSlot(rt, Infinity, true, false, false)
  release(rt, owed)
  rt.views.main.scale.flight.begun = NaN
}

/** The owed image put on the canvas, then the frame held for it sent behind it, each whatever the
 *  other threw; both taken off the record first, so that a read the present makes finds nothing
 *  held. On a lost device the held frame is dropped (`dropOwed`). Under the main view's state. */
function release(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { gpu, run } = rt
  if (run.lost || !gpu.device) return dropOwed(rt)
  const { kept, display, drawnAside, part, selection, then, image } = owed
  owed.due = NaN
  owed.drawnAside = false
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
  try {
    if (!drawnAside) presentOwed(rt, kept, display, image, part !== undefined)
    else if (presentAside(rt, owed.aside!, frameTargetsAwaited(rt)))
      imageShown(gpu.presenter?.canvas, image)
  } finally {
    if (part) {
      heldFor(rt, owed)
      sendPart(rt, part, selection, owed, then)
    }
  }
}

/** The time a held frame waited for its send, counted where it was timed (`OwedImage.heldAt`):
 *  from where its frame would have sent it to now (`ScaleControl.tally`). */
function heldFor({ views }: WebgpuPagesRuntime, owed: OwedImage) {
  const { tally } = views.main.scale
  if (owed.heldAt === owed.heldAt) {
    tally[CADENCE.heldSubmitMs] += cpuNow() - owed.heldAt
    tally[CADENCE.heldSubmitsTimed]++
  }
  owed.heldAt = Number.NaN
}

/** The owed image put on the canvas from what it was composed into (`kept`, `display`), the frame
 *  drawn since composing its own: the canvas holds the owed image, not that one, which a frame
 *  held since composed — into the same display colour where the owed one was copied from it. Put
 *  there, it is told with its own number (`image`, `imageShown`). */
function presentOwed(
  rt: WebgpuPagesRuntime,
  kept: CanvasOnly | undefined,
  display: GPUTexture | undefined,
  image: number,
  heldSince: boolean,
) {
  const { gpu } = rt,
    { canvasOnly, composedDisplay } = gpu,
    composedSince = heldSince || kept !== canvasOnly || display !== composedDisplay
  gpu.canvasOnly = kept
  gpu.composedDisplay = display
  try {
    if (presentHeld(rt, gpu.device!, frameTargetsAwaited(rt)))
      imageShown(gpu.presenter?.canvas, image)
  } finally {
    gpu.canvasOnly = canvasOnly
    gpu.composedDisplay = composedDisplay
    // A frame composed since rewrote that display: the canvas is not known to hold its image.
    if (composedSince) gpu.presenter?.submitted(gpu.displayTexture)
  }
}

/** The held image's `part` sent with the selection riding in it at the size it was drawn at, its
 *  image put on the canvas at its own slot (`presented`) and due when its frame's was (`held`),
 *  then what follows its submit. */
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
  // Sent now, at the tick that releases it: its script ran when its frame was drawn.
  rt.run.sendingHeld = true
  try {
    submitMain(rt, gpu.device!, part, height, width, true, flight.held)
  } finally {
    rt.run.sendingHeld = false
  }
  then?.(rt)
}

/** The image submitted (`submitColorCopy`), and where the device took it as a main image of the
 *  ones it runs (`gpuFramesInFlight`), when it is `due` on the display (`flightSent`). */
function submitMain(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: GPUCommandEncoder,
  height: number,
  width: number,
  presented: boolean,
  due: number,
) {
  const { run } = rt,
    before = run.gpuFramesInFlight
  submitColorCopy(rt, device, part, height, width, presented)
  if (run.gpuFramesInFlight > before) flightSent(rt.views.main.scale.flight, due)
}

/** When the main image sent now is due on the display: the tick its frame began at and its delay,
 *  the pace's `presentsAfter` and a refresh (`createFlight`); NaN for another view's image, an
 *  image no tick began, a refresh not measured, or an image the pace does not space — shown as its
 *  work ends, the device's queue bounded by the admission alone (`deviceAccount.ts` `saturated`),
 *  a loop with no GPU timer among them. The tick is read once, by its frame's
 *  image. */
function dueOf(rt: WebgpuPagesRuntime) {
  const { views } = rt
  if (views.active !== views.main) return NaN
  const { scale } = views.main,
    period = scale.refreshMs,
    after = scale.presentsAfter,
    due = period === null || after === 0 ? NaN : scale.flight.begun + (after + 1) * period
  scale.flight.begun = NaN
  return due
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
    due = dueOf(rt)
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
      if (presented && owed.drawnAside && !Number.isFinite(run.presentDue)) leaveAside(owed)
      else release(rt, owed)
    }
    return submitMain(rt, device, part, height, width, presented, due)
  }
  owed.part = part
  owed.selection = timing.frameSelection
  owed.width = width
  owed.height = height
  const { scale } = rt.views.main
  scale.flight.held = due
  scale.tally[CADENCE.heldSubmits]++
  owed.heldAt = timeRead(rt.context.time) ? cpuNow() : Number.NaN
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
  const owed = rt.run.owed!,
    { part, selection, then } = owed
  if (!part || rt.run.lost || !keepAside(rt, owed)) return release(rt, owed)
  owed.part = owed.selection = owed.then = undefined
  heldFor(rt, owed)
  sendPart(rt, part, selection, owed, then)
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

/** `presentAtSlot` at a tick left out at `at`, made once (`presentWhileHeld`). */
const presentLeftOut = (rt: WebgpuPagesRuntime, at: number) =>
  presentAtSlot(rt, at, true, true, true)

/** A tick the loop reads at `at` while a capture holds its frames (`interactiveFrame.ts`): the main
 *  view's image owed or due at its slot is put on the canvas once due, as at a tick left out
 *  (`presentAtSlot`), judged in the main view's state while the capture draws its own — no image
 *  drawn waits out the capture (`presentFirstWaiting`). */
export function presentWhileHeld(rt: WebgpuPagesRuntime, at: number) {
  if (rt.views.active === rt.views.main) presentLeftOut(rt, at)
  else onView(rt, rt.views.main, presentLeftOut, at)
}

/** The session goes: a held frame is dropped unsent (`abandonFrameEncoder`), nothing owed. */
export function dropOwed(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  if (!owed) return
  const { part, selection } = owed
  owed.due = owed.heldAt = NaN
  letAsideGo(owed)
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
  if (part === undefined) return
  rt.timing.frameEncoder = part
  rt.timing.frameSelection = selection
  abandonFrameEncoder(rt)
}
