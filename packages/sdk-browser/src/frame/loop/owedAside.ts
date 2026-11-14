// THE OWED IMAGE DRAWN ASIDE (`slot.ts`): a frame holding its submit for the slot of the image owed
// ahead of it is sent at once where anything else would reach the device first — another image
// begins between two ticks, a wait for the device, a read of the display (`releaseHeld`) —, and its
// work rewrites what that image goes on the canvas from: the display colour, or the lit image and the
// record an image composed onto the canvas alone is composed again from. So the owed image is drawn
// aside first, into a texture of the display's own made for it, and put on the canvas from there at
// its own slot, never before (`presentAside`): one draw a door, the texture destroyed once the image
// is shown or left, none while no frame holds its submit.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { OwedImage } from './slot.ts'

/** What the owed image is drawn into aside: drawn into, sampled by the present, copied into. */
const ASIDE_USAGE =
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST

/** `owed` drawn aside (`OwedImage.aside`), before the frame held behind it is sent: its display
 *  colour copied, or the image it composed onto the canvas alone composed again into the texture
 *  in the grade its view drew it in, as the display colour is made fresh (`freshDisplay`). Whether
 *  it was: not where the display holds no image of it, which goes on the canvas now as ever. */
export function keepAside(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { device, displayTexture: display, deferred } = rt.gpu,
    { kept } = owed
  if (!device || !display || owed.display !== display || (kept && !deferred)) return false
  const { width, height } = display
  const aside = device.createTexture({
    label: 'Trillion3D owed image',
    size: { width, height },
    format: display.format,
    usage: ASIDE_USAGE,
  })
  const encoder = device.createCommandEncoder({ label: 'Trillion3D owed image aside' })
  if (kept) {
    const grade = rt.views.active.toneDrawn
    if (grade) deferred!.toneLut.encode(encoder, grade.values, grade.rank)
    else deferred!.toneLut.restore()
    deferred!.recompose(encoder, aside.createView(), kept)
  } else encoder.copyTextureToTexture({ texture: display }, { texture: aside }, { width, height })
  device.queue.submit([encoder.finish()])
  owed.aside = aside
  owed.kept = owed.display = undefined
  return true
}

/** The owed image put on the canvas from where it was drawn aside, at its slot, as a held present
 *  puts the display colour (`present.ts` `presentHeld`): nothing while the image is withheld or the
 *  targets are awaited (`awaited`). The texture is destroyed after: the work submitted with it runs
 *  first. */
export function presentAside(rt: WebgpuPagesRuntime, aside: GPUTexture, awaited: boolean) {
  const { run, gpu, views } = rt,
    { presenter, device } = gpu
  if (presenter && device && run.imageRevision > 0 && !run.imageWithheld && !awaited) {
    const [width, height] = gpu.displaySize,
      { active, main } = views
    const encoder = device.createCommandEncoder({ label: 'Trillion3D held present' })
    const owns = active === main || active.ownsCanvas
    presenter.present(encoder, aside, width, height, active.rect, owns, active.frame)
    device.queue.submit([encoder.finish()])
    // Submitted: what it drew is what the canvas holds (`canvasRecord`).
    presenter.submitted()
    run.imageRevision++
  }
  aside.destroy()
}

/** The owed image drawn aside left unshown — an image composed onto the canvas with its frame is
 *  the newest there (`sendImage`), or the session goes —: off the record, its texture destroyed. */
export function leaveAside(owed: OwedImage) {
  const { aside } = owed
  owed.due = NaN
  owed.aside = undefined
  aside?.destroy()
}
