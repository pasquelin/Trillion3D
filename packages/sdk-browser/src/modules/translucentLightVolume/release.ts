// THE TRANSLUCENT LIGHT VOLUME'S RELEASE (`PassSlotCode.release`): what its code holds of a
// session given back, every view's, retired with the image that may still name it — the module's
// stop (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). What the renderer holds of the volume whatever the code does — the stand-in
// volume the blends bind, the view's words on it — stays; the programs on the session's handle of
// the device stay with it, found made by the next volume that asks them.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { holdVolumeMarks } from '../../blend/radianceMark.ts'
import { disposeTranslucentLightVolume } from '../../lighting/translucency/read.ts'
import { releaseTranslucentLightVolumeSpheres } from './debugSpheres.ts'

/** The volume's stop: all the session `rt` holds of the volume's code given back — each view's
 *  volume (`releaseEveryView`: the drawn one, the main one and those drawn beside it;
 *  `disposeTranslucentLightVolume`, the blends then binding the one-cell stand-in), the spheres'
 *  buffer of its debug view —, each retired with the image that may still name it, and the marks
 *  the last image prepared for the surfaces let go (`holdVolumeMarks`). Whether it held any: the
 *  image after is then drawn again. */
export function releaseTranslucentLightVolume(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  const held = releaseEveryView(rt, (gpu) => disposeTranslucentLightVolume(gpu, device))
  const spheres = releaseTranslucentLightVolumeSpheres(rt, device)
  if (device) holdVolumeMarks(rt, device, undefined)
  return held || spheres
}
