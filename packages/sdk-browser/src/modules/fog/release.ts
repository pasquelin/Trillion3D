// THE FOG'S RELEASE (`PassSlotCode.release`): what its code holds of a session given back, every
// view's, retired with the image that may still name it — the module's stop
// (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). What the renderer holds of the fog whatever the code does — the cubemap,
// the view block, the stand-ins — stays; the programs on the session's handle of the device stay
// with it, found made by the next image that asks them.
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import { releaseSunFogView } from './sunFunction/frame.ts'
import { publishLocalFog } from './localFogView.ts'

/** `read` with the stand-in volume `none` in the place of the volume given back, so that no group
 *  the next image binds before its fog is built names it; none where there was none. */
const withoutVolume = (read: FogRead | undefined, none: GPUTextureView) =>
  read && { ...read, volume: none }

/** The volume's GPU work of the view `gpu` — its passes' textures and buffers, its voxelisation and
 *  its history — given back whole, retired on `device`; what the programs read the fog through
 *  then names the stand-in volume (`none`). Whether it held it. */
function releaseVolume(device: GPUDevice | undefined, gpu: WebgpuView['gpu'], none?: FogRead) {
  const state = gpu.fogVolume
  const made = state?.gpu
  if (!state || !made) return false
  retireOrDestroy(device, { destroy: () => made.dispose() })
  state.gpu = state.revision = undefined
  if (none) {
    state.read = withoutVolume(state.read, none.volume)
    state.skyRead = withoutVolume(state.skyRead, none.volume)
  }
  return true
}

/** The local fog volumes' lists and plan of the view `gpu` given back, the lists' buffer retired on
 *  `device`: the next image that draws a volume makes them again. Whether it held them. */
function releaseLocalFog(device: GPUDevice | undefined, gpu: WebgpuView['gpu']) {
  const held = gpu.localFog
  if (!held) return false
  retireOrDestroy(device, held.tiles)
  gpu.localFog = undefined
  return true
}

/** The light buffer's local fog volumes emptied (`publishLocalFog` with no settings): the
 *  fog-laying programs walk none, as in a session the fog's code never drew in, though no image
 *  runs the code again while the module is off. Nothing where the session has no buffer. */
function emptyLocalFog(rt: WebgpuPagesRuntime, device: GPUDevice | undefined) {
  const buffer = rt.lights.buffer
  if (device && buffer) publishLocalFog(rt, device, buffer, rt.run.gate.cam)
}

/** The fog's stop: all the session `rt` holds of the fog's code given back, each view's — the drawn
 *  one, the main one and those drawn beside it (`releaseEveryView`) —: its volume, the sun's light
 *  function drawn for it and the local fog volumes' lists, each retired with the image that may
 *  still name it, and, where a view drew local volumes, the light buffer's block of them emptied
 *  (`emptyLocalFog`). Whether it held any: the image after is then drawn again. */
export function releaseFog(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  const none = rt.gpu.deferred?.placeholders.fog
  let drewLocal = false
  const held = releaseEveryView(rt, (share) => {
    const gpu = share as WebgpuView['gpu']
    const volume = releaseVolume(device, gpu, none)
    const local = releaseLocalFog(device, gpu)
    drewLocal ||= local
    return releaseSunFogView(gpu) || volume || local
  })
  if (drewLocal) emptyLocalFog(rt, device)
  return held
}
