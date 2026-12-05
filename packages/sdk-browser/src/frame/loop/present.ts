// The main view's last image put on the canvas again — a held frame's, a paced image's at its
// slot (`hold.ts`, `slot.ts`) —: composed onto the canvas from what it kept, or its display colour
// copied.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { freshDisplay, placedOver, recomposeGraded } from '../io/displayRead.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'

/** A held present's commands: no image's, work outside the images, timed under its own label. */
const HELD_PRESENT: GPUCommandEncoderDescriptor = { label: 'Trillion3D held present' }

/** Whether the held image was presented again: nothing is shown while nothing is drawn yet, targets are not granted or hold no image yet (`freshDisplay`: granted
 *  while the frames were held, the canvas keeping the one it shows), or the image is withheld — till the view has loaded, or while a load blocks on slow streaming
 *  (`firstImage.ts`); nor while its canvas still shows it as it was presented, whole or at its rectangle (`holds`) — a view placed on the main canvas holds
 *  nothing there, and no view is placed over the main one (`placedOver`). */
export function presentHeld(rt: WebgpuPagesRuntime, device: GPUDevice, awaited: boolean) {
  const { run, gpu } = rt
  const { displayTexture } = gpu,
    at = rt.views.active.rect
  if (!displayTexture || !shows(rt, awaited) || canvasHolds(rt)) return false
  // An image for the canvas alone (`canvasOnly`) is composed onto it whole again, in one pass; else
  // the display colour is made fresh (`freshDisplay`, none while the targets hold no image), copied.
  const kept =
    !at && !run.lost && gpu.composedDisplay === displayTexture ? gpu.canvasOnly : undefined
  if (!kept) return freshDisplay(rt) && presentTexture(rt, device, displayTexture, awaited)
  const encoder = device.createCommandEncoder(HELD_PRESENT)
  composeKept(rt, encoder, kept)
  submitPresent(rt, device, encoder)
  return true
}

/** Whether the canvas still shows the display colour as it was presented, whole or at its
 *  rectangle (`presenter.holds`): presenting it again puts nothing new on it — unless a view is
 *  placed over the main one (`placedOver`). */
export function canvasHolds(rt: WebgpuPagesRuntime) {
  const { presenter, displayTexture, displaySize } = rt.gpu
  if (!presenter || !displayTexture) return false
  const [width, height] = displaySize
  return (
    presenter.holds(displayTexture, width, height, rt.views.active.rect) && !placedOver(rt.views)
  )
}

/** Whether an image of the main view may go on the canvas again: something drawn, not withheld —
 *  till the view has loaded, or while a load blocks on slow streaming —, the targets not awaited. */
const shows = ({ run, gpu }: WebgpuPagesRuntime, awaited: boolean) =>
  !!gpu.presenter && run.imageRevision > 0 && !run.imageWithheld && !awaited

/** A present's commands submitted: what it drew is what the canvas holds (`canvasRecord`). */
function submitPresent(rt: WebgpuPagesRuntime, device: GPUDevice, encoder: GPUCommandEncoder) {
  device.queue.submit([encoder.finish()])
  rt.gpu.presenter!.submitted(undefined, rt.gpu.displayImage)
  rt.run.imageRevision++
}

/** `texture`, an image of the display's size, put on the canvas again as the drawn view puts its
 *  display colour, in commands of their own — no image's: work outside the images, timed under its
 *  own label while the frame's time is read —: the display colour made fresh (`presentHeld`), or
 *  the owed image drawn aside (`owedAside.ts`). Nothing where no image may go on (`shows`). Whether
 *  it went on. */
export function presentTexture(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  texture: GPUTexture,
  awaited: boolean,
) {
  if (!shows(rt, awaited)) return false
  const { gpu } = rt,
    [width, height] = gpu.displaySize,
    { active, main } = rt.views
  const encoder = device.createCommandEncoder(HELD_PRESENT)
  const owns = active === main || active.ownsCanvas
  const presented = gpu.presenter!.present(
    encoder,
    texture,
    width,
    height,
    active.rect,
    owns,
    active.frame,
  )
  submitPresent(rt, device, encoder)
  return presented
}

/** The image `kept` composed onto the whole canvas in the grade its view drew it in
 *  (`recomposeGraded`, as `freshDisplay` does): the canvas holds it. */
function composeKept(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder, kept: KeptComposition) {
  const { gpu } = rt,
    [width, height] = gpu.displaySize,
    canvas = gpu.presenter!.targetView(width, height)
  recomposeGraded(gpu.deferred!, encoder, gpu.displayView!, kept, rt.views.active.toneDrawn, canvas)
  gpu.presenter!.composed(gpu.displayTexture!, width, height)
}
