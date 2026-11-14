// THE OWED IMAGE DRAWN ASIDE (`slot.ts`): a frame holding its submit for the slot of the image owed
// ahead of it is sent at once where anything else would reach the device first — another image
// begins between two ticks, a wait for the device, a read of the display (`releaseHeld`) —, and its
// work rewrites what that image goes on the canvas from: the display colour, or the lit image and the
// record an image composed onto the canvas alone is composed again from. So the owed image is drawn
// aside first, into a texture of the display's own, and put on the canvas from there at its own
// slot, never before (`presentAside`): one draw a door. The texture is made at the first such door
// and drawn into by every later one while frames hold their submits; it goes once they hold them no
// more, once it is not the display's size (`followAside`), or with the session or its device
// (`letAsideGo`).
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { OwedImage } from './slot.ts'

/** What the owed image is drawn into aside: drawn into, sampled by the present, copied into. Read
 *  when a texture is made, never at the module's load: no WebGPU global is there before a device. */
const asideUsage = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST

/** Whether `aside` takes an image of `display`: its size and its format. */
const fits = (aside: GPUTexture, display: GPUTexture) =>
  aside.width === display.width &&
  aside.height === display.height &&
  aside.format === display.format

/** The texture `owed` is drawn aside into: the one kept where it fits `display`, else one made in
 *  its place, the other let go. */
function asideFor(device: GPUDevice, owed: OwedImage, display: GPUTexture) {
  if (owed.aside && fits(owed.aside, display)) return owed.aside
  owed.aside?.destroy()
  const { width, height, format } = display
  return (owed.aside = device.createTexture({
    label: 'Trillion3D owed image',
    size: { width, height },
    format,
    usage: asideUsage(),
  }))
}

/** `owed` drawn aside (`OwedImage.drawnAside`), before the frame held behind it is sent: its display
 *  colour copied, or the image it composed onto the canvas alone composed again into the texture
 *  in the grade its view drew it in, as the display colour is made fresh (`freshDisplay`). Whether
 *  it was: not where the display holds no image of it, which goes on the canvas now as ever. */
export function keepAside(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { device, displayTexture: display, deferred } = rt.gpu,
    { kept } = owed
  if (!device || !display || owed.drawnAside || owed.display !== display || (kept && !deferred))
    return false
  const aside = asideFor(device, owed, display)
  const encoder = device.createCommandEncoder({ label: 'Trillion3D owed image aside' })
  if (kept) {
    const grade = rt.views.active.toneDrawn
    if (grade) deferred!.toneLut.encode(encoder, grade.values, grade.rank)
    else deferred!.toneLut.restore()
    deferred!.recompose(encoder, aside.createView(), kept)
  } else {
    const { width, height } = display
    encoder.copyTextureToTexture({ texture: display }, { texture: aside }, { width, height })
  }
  device.queue.submit([encoder.finish()])
  owed.drawnAside = true
  owed.kept = owed.display = undefined
  return true
}

/** The owed image put on the canvas from where it was drawn aside, at its slot, as a held present
 *  puts the display colour (`present.ts` `presentHeld`): nothing while the image is withheld or the
 *  targets are awaited (`awaited`). Whether it went on. */
export function presentAside(rt: WebgpuPagesRuntime, aside: GPUTexture, awaited: boolean) {
  const { run, gpu, views } = rt,
    { presenter, device } = gpu
  if (!presenter || !device || run.imageRevision <= 0 || run.imageWithheld || awaited) return false
  const [width, height] = gpu.displaySize,
    { active, main } = views
  const encoder = device.createCommandEncoder({ label: 'Trillion3D held present' })
  const owns = active === main || active.ownsCanvas
  presenter.present(encoder, aside, width, height, active.rect, owns, active.frame)
  device.queue.submit([encoder.finish()])
  // Submitted: what it drew is what the canvas holds (`canvasRecord`).
  presenter.submitted()
  run.imageRevision++
  return true
}

/** The owed image drawn aside left unshown: an image composed onto the canvas with its frame is the
 *  newest there (`sendImage`). The texture stays for the next door. */
export function leaveAside(owed: OwedImage) {
  owed.due = NaN
  owed.drawnAside = false
}

/** At each tick (`presentAtSlot`), no owed image waiting in it: the texture let go once frames hold
 *  their submits no more (`ScaleControl.holdsSubmits`), or once it is not the display's size. */
export function followAside(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { aside } = owed,
    display = rt.gpu.displayTexture
  if (!aside || owed.drawnAside) return
  if (rt.views.main.scale.holdsSubmits && display && fits(aside, display)) return
  letAsideGo(owed)
}

/** The texture let go, and the owed image in it if any: frames hold their submits no more
 *  (`followAside`), the session goes or its device is lost (`dropOwed`). */
export function letAsideGo(owed: OwedImage) {
  owed.aside?.destroy()
  owed.aside = undefined
  owed.drawnAside = false
}
