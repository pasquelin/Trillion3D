// THE OWED IMAGE DRAWN ASIDE (`slot.ts`): a frame holding its submit for the slot of the image owed
// ahead of it is sent at once where anything else would reach the device first — another image
// begins between two ticks, a wait for the device, a read of the display (`releaseHeld`) —, and its
// work rewrites what that image goes on the canvas from: the display colour, or the lit image and the
// record an image composed onto the canvas alone is composed again from. So the owed image is drawn
// aside first, into a texture of the display's own, and put on the canvas from there at its own
// slot, never before (`present.ts` `presentTexture`): one draw a door. The texture, of the display's size and
// format (`DISPLAY_FORMAT`), is made at the first such door and drawn into by every later one while
// frames hold their submits; it is retired — an encoder not yet submitted may still name it — once
// no door drew into it for `ASIDE_FRAMES` of the loop's frames, once frames hold their submits no
// more, once it is not the display's size (`followAside`), at a frame lived without its image
// (`letWaitingGo`), or with the session or its device (`letAsideGo`).
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  releaseSized,
  sizedFor,
  sizedTexture,
  type SizedTextureSpec,
} from '../../gpu/core/sizedTexture.ts'
import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { recomposeGraded } from '../io/displayRead.ts'
import type { OwedImage } from './slot.ts'

/** What the owed image is drawn into aside: drawn into, sampled by the present, copied into. Made
 *  at the first texture, never at the module's load: no WebGPU global is there before a device. */
let spec: SizedTextureSpec | undefined
const asideSpec = () =>
  (spec ??= {
    label: 'Trillion3D owed image',
    format: DISPLAY_FORMAT,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST,
  })

/** The loop's frames a texture is kept past the image last drawn into it went on the canvas, the
 *  ticks the pace leaves out uncounted: doors a frame or two apart draw into one texture whatever
 *  the refreshes between the frames, and one display read or capture of a session whose pace holds
 *  its submits leaves none held for as long as it does — 8 MB at 1080p, 33 at 4K. */
const ASIDE_FRAMES = 2

/** The display's size, written in place for `sizedTexture`, which copies what it keeps. */
const sized: [number, number] = [0, 0]

/** A door's commands, and its copy of the display colour: textures written at the door and let go
 *  once encoded, the module naming none between two doors; the size, the display's. */
const ASIDE_COMMANDS: GPUCommandEncoderDescriptor = { label: 'Trillion3D owed image aside' }
const from: { texture: GPUTexture | undefined } = { texture: undefined },
  to: { texture: GPUTexture | undefined } = { texture: undefined },
  extent = { width: 0, height: 0 }

/** The display colour `display` copied into `aside` by `encoder`. */
function copyDisplay(encoder: GPUCommandEncoder, display: GPUTexture, aside: GPUTexture) {
  from.texture = display
  to.texture = aside
  extent.width = display.width
  extent.height = display.height
  encoder.copyTextureToTexture(
    from as GPUTexelCopyTextureInfo,
    to as GPUTexelCopyTextureInfo,
    extent,
  )
  from.texture = to.texture = undefined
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
  sized[0] = display.width
  sized[1] = display.height
  const aside = (owed.aside = sizedTexture(device, owed.aside, sized, asideSpec()))
  // Past the device's texture edge: none, the owed image put on the canvas now as ever.
  if (!aside) return false
  const encoder = device.createCommandEncoder(ASIDE_COMMANDS)
  if (kept) recomposeGraded(deferred!, encoder, aside.view, kept, rt.views.active.toneDrawn)
  else copyDisplay(encoder, display, aside.texture)
  device.queue.submit([encoder.finish()])
  owed.drawnAside = true
  owed.idle = 0
  owed.kept = owed.display = undefined
  return true
}

/** At each tick (`presentAtSlot`), no owed image waiting in it: the texture let go once no door drew
 *  into it for `ASIDE_FRAMES` frames — a tick that `begins` one counts —, once frames hold their
 *  submits no more (`ScaleControl.holdsSubmits`), or once it is not the display's size. */
export function followAside(rt: WebgpuPagesRuntime, owed: OwedImage, begins: boolean) {
  const { aside } = owed,
    display = rt.gpu.displayTexture
  if (!aside || owed.drawnAside) return
  const held =
    rt.views.main.scale.holdsSubmits && display && sizedFor(aside, display.width, display.height)
  if (held && (!begins || ++owed.idle <= ASIDE_FRAMES)) return
  letAsideGo(rt, owed)
}

/** The texture let go, retired, and the owed image in it if any: frames hold their submits no more
 *  (`followAside`), a frame is lived without its image (`letWaitingGo`), the session goes or its
 *  device is lost (`dropOwed`). With no device, nothing can name it any more: it is dropped. */
export function letAsideGo(rt: WebgpuPagesRuntime, owed: OwedImage) {
  const { device } = rt.gpu
  owed.aside = device ? releaseSized(device, owed.aside) : undefined
  owed.drawnAside = false
}
