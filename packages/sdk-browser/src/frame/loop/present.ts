// The main view's last image put on the canvas again — a held frame's, a paced image's at its
// slot (`hold.ts`, `slot.ts`) —: composed onto the canvas from what it kept, or its display colour
// copied.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { freshDisplay } from '../io/displayRead.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'

/** Whether the main view is drawn and a view is placed at a rectangle of its canvas (`world.addView({ rect })`): that view's present draws over what the
 *  main view's took that frame, and keeps nothing of it the frame after (`presentOn`), so the main view presents at each frame, held or drawn. */
export function placedOver({ active, main, persistent }: WebgpuPagesRuntime['views']) {
  if (active !== main) return false
  for (let at = 0; at < persistent.length; at++) if (!persistent[at]!.ownsCanvas) return true
  return false
}

/** Whether the held image was presented again: nothing is shown while nothing is drawn yet, targets are not granted or hold no image yet (`freshDisplay`: granted
 *  while the frames were held, the canvas keeping the one it shows), or the image is withheld — till the view has loaded, or while a load blocks on slow streaming
 *  (`firstImage.ts`); nor while its canvas still shows it as it was presented, whole or at its rectangle (`holds`) — a view placed on the main canvas holds
 *  nothing there, and no view is placed over the main one (`placedOver`). */
export function presentHeld(rt: WebgpuPagesRuntime, device: GPUDevice, awaited: boolean) {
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
