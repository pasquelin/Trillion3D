// The paced image's slot (`../framePace.ts`): the main image the loop draws goes on the canvas a
// fixed number of ticks after its frame began, and a frame drawn before the last image went on the
// canvas holds its submit till that present.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { frameTargetsAwaited } from '../prepare/targetGrant.ts'
import { abandonFrameEncoder, submitColorCopy } from '../render/encoder.ts'
import { freshDisplay, readsAfterHeld } from '../io/displayRead.ts'
import type { CanvasOnly } from '../backend/state/gpu.ts'
import { flightSent } from '../framePace.ts'
import { presentHeld } from './present.ts'
import { imageShown } from './imageShown.ts'
import { CADENCE } from './cadenceTally.ts'
import { timeRead } from '../../diagnostic/time/filing.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'

/** The main image owed at its slot while a frame drawn before it went on, and that frame's submit
 *  held for it (`WebgpuRunState.owed`): one record a run, its fields written in place. */
export type OwedImage = {
  /** When the image goes on the canvas, ms on the frames' clock (`presentDue`); NaN, none owed. */
  due: number
  /** Its number in the world (`ImageClock`), told to what reads the canvas as it goes there
   *  (`imageShown`): a frame drawn since numbers its own. */
  image: number
  /** What it was composed into: the canvas alone (`canvasOnly`) or the display colour. */
  kept: CanvasOnly | undefined
  display: GPUTexture | undefined
  /** The texture of the run's own an owed image is set aside in, made the first time one is
   *  (`sendHeldAside`) and kept for the next; whether the owed image is there now (`aside`). */
  keep: GPUTexture | undefined
  aside: boolean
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
    keep: undefined,
    aside: false,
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
}

/** The owed image put on the canvas, then the frame held for it sent behind it, each whatever the
 *  other threw; both taken off the record first, so that a read the present makes finds nothing
 *  held. On a lost device the held frame is dropped (`dropOwed`). Under the main view's state. */
function release(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { gpu, run } = rt
  if (run.lost || !gpu.device) return dropOwed(rt)
  const { kept, display, part, selection, then, image } = owed,
    aside = owed.aside ? owed.keep : undefined
  owed.due = NaN
  owed.aside = false
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
  try {
    if (aside) presentAside(rt, aside, image)
    else presentOwed(rt, kept, display, image, part !== undefined)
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

/** The owed image set aside in `keep` (`sendHeldAside`) put on the canvas from there, told with its
 *  own number (`imageShown`). */
function presentAside(rt: WebgpuPagesRuntime, keep: GPUTexture, image: number) {
  if (presentHeld(rt, rt.gpu.device!, frameTargetsAwaited(rt), keep))
    imageShown(rt.gpu.presenter?.canvas, image)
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
    // An image sent now — one that takes the canvas itself — never goes before the one owed.
    if (owed && Number.isFinite(owed.due) && owed.part === undefined) release(rt, owed)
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

/** The owed image released (`release`), the run's record read with the main view drawn. */
const releaseOwed = (rt: WebgpuPagesRuntime) => release(rt, rt.run.owed!)

/**
 * THE DOOR OF THE HELD FRAME: a frame holding its submit is sent at once, the image it waits for
 * put on the canvas first, before anything follows or reads its image — another image begins, a
 * wait for the device, a capture, a read of the display colour (`../io/displayRead.ts`, every
 * reader of it) or of the image (`../io/hostApi.ts` `captureImage`) —: nothing reaches the device
 * ahead of its work, and what is read is the image drawn last. An image owed with no frame held
 * goes on the canvas first where another view's image begins, judged in the main view's state, not
 * in that view's. Under the main view's state.
 */
export function releaseHeld(rt: WebgpuPagesRuntime) {
  if (holdsImage(rt) || (owesPresent(rt) && rt.views.active !== rt.views.main))
    mainView(rt, releaseOwed)
}

readsAfterHeld(releaseHeld)

/**
 * THE DOOR OF AN IMAGE BEGUN BETWEEN TWO TICKS (`../render/render.ts`): a page's render, a wait
 * for pages, a flush's redraw. The frame holding its submit is sent before anything of that image
 * reaches the device, as at the door (`releaseHeld`); but the image owed, which that frame's work
 * overwrites in the display colour, is first copied into a texture of the run's own
 * (`OwedImage.keep`) and stays owed: it goes on the canvas from there at its own slot, or before a
 * newer image (`release`) — never at once, a refresh early, whatever the render then does (a still
 * view's hold holds it: nothing goes on the canvas). Where no display holds it to copy, it goes on
 * at once as at the door. The copy is this path's alone; the texture is made once, at the size of
 * the display, and kept for the next.
 */
export function sendHeldAside(rt: WebgpuPagesRuntime) {
  if (holdsImage(rt)) mainView(rt, setAside)
  else releaseHeld(rt)
}

/** An image begun between two ticks and drawn — its view not held — goes on the canvas in its own
 *  encode, before its submit: the image set aside for it (`sendHeldAside`) goes on first, as the
 *  door put it (`release`), never after it, over it. */
export function releaseAside(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  if (owed?.aside && Number.isFinite(owed.due)) mainView(rt, releaseOwed)
}

/** The owed image set aside (`keepAside`), else put on the canvas now; the frame held behind it
 *  sent, whatever either threw. Under the main view's state. */
function setAside(rt: WebgpuPagesRuntime) {
  const { gpu, run } = rt,
    owed = run.owed!
  if (run.lost || !gpu.device) return dropOwed(rt)
  const { kept, display, part, selection, then, image } = owed
  // Taken off the record first: the display read below opens no door (`freshDisplay`).
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
  try {
    owed.aside = keepAside(rt, owed, kept, display)
    if (!owed.aside) {
      owed.due = NaN
      presentOwed(rt, kept, display, image, true)
    }
  } finally {
    heldFor(rt, owed)
    sendPart(rt, part!, selection, owed, then)
  }
}

/** The owed image copied into the run's own texture (`keepOf`), from the display it was composed
 *  into — composed there again first where it went to the canvas alone (`freshDisplay`), read in
 *  the owed image's state. Whether a display held it. The copy rewrites the texture the last image
 *  set aside went on the canvas from, which the canvas's record would still name as the canvas's
 *  (`canvasRecord` `holds`, by identity): told, it holds no image known, and the image now set
 *  aside is put on the canvas at its slot, not taken for the one it shows. */
function keepAside(
  rt: WebgpuPagesRuntime,
  owed: OwedImage,
  kept: CanvasOnly | undefined,
  display: GPUTexture | undefined,
) {
  const { gpu } = rt,
    device = gpu.device!,
    { canvasOnly, composedDisplay } = gpu
  gpu.canvasOnly = kept
  gpu.composedDisplay = display
  try {
    const source = gpu.displayTexture
    if (!source || !freshDisplay(rt)) return false
    const keep = keepOf(device, owed, source),
      encoder = device.createCommandEncoder({ label: 'Trillion3D owed image kept' })
    encoder.copyTextureToTexture({ texture: source }, { texture: keep }, [
      source.width,
      source.height,
    ])
    device.queue.submit([encoder.finish()])
    // At an image's door: nothing of an image is encoded yet, no canvas texture taken.
    gpu.presenter?.submitted(keep)
    return true
  } finally {
    gpu.canvasOnly = canvasOnly
    gpu.composedDisplay = composedDisplay
  }
}

/** The run's own texture an owed image is set aside in, at `source`'s size and format: the one kept
 *  where it fits, else made again. */
function keepOf(device: GPUDevice, owed: OwedImage, source: GPUTexture) {
  const { keep } = owed
  if (
    keep &&
    keep.width === source.width &&
    keep.height === source.height &&
    keep.format === source.format
  )
    return keep
  keep?.destroy()
  return (owed.keep = device.createTexture({
    label: 'Trillion3D owed image',
    size: [source.width, source.height],
    format: source.format,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  }))
}

/**
 * THE SLOT AS A CAPTURE TAKES IT (`../io/captureAside.ts`), which holds the loop's frames for its
 * length: the image owed is put on the canvas and the frame held behind it sent (`release`) —
 * nothing the capture draws reaches the device ahead of the held work —; with none owed, the image
 * due at its slot is put on at once, as a tick left out past that slot puts it (`presentAtSlot`).
 * Never both in one task: the canvas shows the last image a task put on it, and the owed one, put
 * on before the held frame's, would never be seen. The held frame's image goes on at its own slot,
 * which the ticks the capture holds reach (`presentWhileHeld`).
 */
export function presentForCapture(rt: WebgpuPagesRuntime) {
  const { owed } = rt.run
  if (!owed || !Number.isFinite(owed.due)) return presentAtSlot(rt, Infinity, true, false, false)
  release(rt, owed)
  rt.views.main.scale.flight.begun = NaN
}

/** `presentAtSlot` at a tick left out at `at`, made once (`presentWhileHeld`). */
const presentLeftOut = (rt: WebgpuPagesRuntime, at: number) =>
  presentAtSlot(rt, at, true, true, true)

/** A tick the loop reads at `at` while a capture holds its frames (`interactiveFrame.ts`): the main
 *  view's image owed or due at its slot is put on the canvas once due, as at a tick left out
 *  (`presentAtSlot`), judged in the main view's state while the capture draws its own — no image
 *  drawn waits out the capture (`presentForCapture`). */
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
  owed.kept = owed.display = owed.part = owed.selection = owed.then = undefined
  owed.aside = false
  owed.keep?.destroy()
  owed.keep = undefined
  if (part === undefined) return
  rt.timing.frameEncoder = part
  rt.timing.frameSelection = selection
  abandonFrameEncoder(rt)
}
