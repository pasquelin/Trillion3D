// THE DISPLACEMENT'S RELEASE (`PassSlotCode.release`): what its code holds of a session given
// back — the module's stop (`Engine.releasePassSlot`), and the session's close once its views let
// theirs go (`releaseSlotsHeld`), by which the rasters were disposed with their instance. What the
// renderer holds of the tessellation whatever the code does — the uniform's word, the displaced
// shading variants, the bindings — stays; the programs on the session's handle of the device stay
// with it, found made by the next image that tessellates.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewGroup, type WebgpuView } from '../../frame/backend/state/view.ts'
import { forgetShadowTessellation } from './shadows/shadowChain.ts'

/** The instance the raster of the view whose visibility group is `vis` holds, retired on `device`
 *  with the image that may still name it (`releaseTessellation`). Whether it held one. */
const releaseRaster = (device: GPUDevice, vis: Pick<WebgpuView['vis'], 'gpuRaster'>) =>
  !!vis.gpuRaster?.releaseTessellation(device)

/** The displacement's stop: the tessellation every view's raster holds — the drawn one's, the main
 *  one's and those drawn beside it, each by its share of the visibility group (`viewGroup`) —
 *  retired with the image that may still name it, and the shadow maps' chain let go of the
 *  instance it was bound to (`forgetShadowTessellation`). Whether a view held one: the image after
 *  is then drawn again. */
export function releaseDisplacement(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  if (!device) return false
  let held = releaseRaster(device, rt.vis)
  held = releaseRaster(device, viewGroup(rt, rt.views.main, 'vis')) || held
  for (const view of rt.views.persistent)
    held = releaseRaster(device, viewGroup(rt, view, 'vis')) || held
  forgetShadowTessellation(rt.lights.vsm?.res)
  return held
}
