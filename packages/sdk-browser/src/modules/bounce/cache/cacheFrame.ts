import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { flushTranslucencyCache } from '../translucentBounce/cache.ts'
import { flushDiffuseGrid } from '../diffuseGrid/cache.ts'

/** The update of the probe cache the image queued and the view probes made none of — they cast nothing, or were not
 *  ready — made now, in a pass of its own, after them and before the lighting (`traceViewProbes`). */
export function flushProbeCache(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  rt.bounce.probes?.cache.flush(encoder)
  flushTranslucencyCache(rt.bounce, encoder)
  flushDiffuseGrid(rt.bounce, encoder)
}
