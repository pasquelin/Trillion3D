// What the irradiance field or the reservoirs gather the pixels by, asked ahead of the image that
// wakes a session for the bounce's code: that image gathers by them, never left the sky light's.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { bounceLitOwed, indirectSourceOf } from '../../lighting/bounce/screen/cast.ts'
import { askIrradianceField } from './irradianceField/cache.ts'
import { askReservoirGather } from './reservoirGather/frame.ts'

/** While the session wakes for the bounce's code (`WebgpuBounceState.waking`), its images the module
 *  off's, what the image that wakes it gathers its pixels by, asked of `device` by the bounce as
 *  asked (`bounceLitOwed`), encoding nothing: the irradiance field's own probes made
 *  (`askIrradianceField`), the reservoirs' kernels compiled (`askReservoirGather`). Whether they
 *  answered — made or compiled, or refused —, or none is owed: what the waking waits for beside the
 *  probes' rig and the screen probes' kernels (`wakeBounce`, `askScreenProbes`). */
export function askGatherAhead(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!rt.bounce.waking || !bounceLitOwed(rt)) return true
  const source = indirectSourceOf(rt)
  if (source === 'field') return askIrradianceField(rt, device)
  return source !== 'reservoirs' || askReservoirGather(rt, device)
}
