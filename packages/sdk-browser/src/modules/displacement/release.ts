// THE DISPLACEMENT'S RELEASE (`PassSlotCode.release`): what its code holds of a session given
// back — the module's stop (`Engine.releasePassSlot`), and the session's close once its views let
// theirs go (`releaseSlotsHeld`), by which the rasters were disposed with their instance. What the
// renderer holds of the tessellation whatever the code does — the uniform's word, the displaced
// shading variants, the bindings — stays; the programs on the session's handle of the device stay
// with it, found made by the next image that tessellates.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { forgetShadowTessellation } from './shadows/shadowChain.ts'

/** The displacement's stop: the tessellation every view's raster holds — the drawn one's, the main
 *  one's and those drawn beside it, each by its share of the visibility group
 *  (`releaseEveryView`) — retired with the image that may still name it, and the shadow maps'
 *  chain let go of the instance it was bound to (`forgetShadowTessellation`). Whether a view held
 *  one: the image after is then drawn again. */
export function releaseDisplacement(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  if (!device) return false
  const held = releaseEveryView(rt, (vis) => !!vis.gpuRaster?.releaseTessellation(device), 'vis')
  forgetShadowTessellation(rt.lights.pagedShadow?.res)
  return held
}
