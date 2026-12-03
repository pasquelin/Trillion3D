// What the diffuse grid or the reservoirs gather the pixels by, asked ahead of the image that
// wakes a session for the bounce's code: that image gathers by them, never left the sky light's.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { bounceLitOwed, indirectSourceOf } from '../../lighting/bounce/screen/cast.ts'
import { askDiffuseGrid } from './diffuseGrid/cache.ts'
import { askResampledGather } from './resampledGather/frame.ts'

/** While the session wakes for the bounce's code (`WebgpuBounceState.waking`), its images the module
 *  off's, what the image that wakes it gathers its pixels by, asked of `device` by the bounce as
 *  asked (`bounceLitOwed`), encoding nothing: the diffuse grid's own probes made
 *  (`askDiffuseGrid`), the reservoirs' kernels compiled (`askResampledGather`). Whether they
 *  answered — made or compiled, or refused —, or none is owed: what the waking waits for beside the
 *  probes' rig and the view probes' kernels (`wakeBounce`, `askViewProbes`). */
export function askGatherAhead(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!rt.bounce.waking || !bounceLitOwed(rt)) return true
  const source = indirectSourceOf(rt)
  if (source === 'field') return askDiffuseGrid(rt, device)
  return source !== 'reservoirs' || askResampledGather(rt, device)
}
