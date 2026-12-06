// The forward sun's shadow on the thin water (`projection/waterSunProjection.ts`), asked by the water pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { shiningSunSlot } from '../../../../frame/backend/state/lights.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  encodeWaterSunProjection,
  waterSunProjectionReady,
  type PagedShadowWaterSunSource,
} from '../projection/waterSunProjection.ts'

/** The layer of the suns' mask that holds the forward directional light (the one the water's separated sun is,
 *  `shiningSunSlot`), or −1 where this frame does not project it: no projection, no
 *  forward light, the lights off, a light that casts no shadow, or the program over the water still compiling — swapped in, no frame held for it
 *  past the session's first image (`waterSunProjectionReady`). */
export function waterSunLayer(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const pagedShadow = rt.lights.pagedShadow,
    plan = pagedShadow?.plan,
    scratch = pagedShadow?.frameScratch
  if (!pagedShadow || !plan || !scratch?.projecting) return -1
  const { store } = rt.lights
  const slot = shiningSunSlot(rt.lights)
  const held = pagedShadow.res.projection
  // The projection needs its uniform and the blue noise, else nothing is encoded and the sun would go unshadowed.
  if (
    slot < 0 ||
    !held?.uniform ||
    !held.blueNoiseView ||
    !waterSunProjectionReady(device, pagedShadow.res, rt.run.gate)
  )
    return -1
  const suns = sunCount(scratch.context.lights)
  for (let k = 0; k < suns; k++) if (store.slotOf(plan.projected[k].id) === slot) return k
  return -1
}

/** Projects this frame's suns onto the water (`source`) and returns the mask, a layer a sun (`waterSunLayer`),
 *  or none where nothing was encoded. */
export function encodeWaterSun(
  rt: WebgpuPagesRuntime,
  steps: ComputeRun,
  source: PagedShadowWaterSunSource,
) {
  const pagedShadow = rt.lights.pagedShadow,
    scratch = pagedShadow?.frameScratch
  return pagedShadow && scratch?.projecting
    ? encodeWaterSunProjection(steps, pagedShadow.res, scratch.context, source)
    : undefined
}
