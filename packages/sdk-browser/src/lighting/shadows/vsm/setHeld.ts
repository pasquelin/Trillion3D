// What the parts of a shadow maps' set hold on the device beside the set (`resources.ts`), in bytes:
// the per-set stores the passes keep — the descent's, the strands' masks' — and the parts the set
// names — its raster's context, its projection, its throttle —, read by the memory plan and the
// stats whatever the maps draw. Numbers, types and stores: no pass.
import { madeTextureBytes } from '../../../gpu/core/textureBytes.ts'
import type { HairProjectionHeld } from './projection/hairProjectionPass.ts'
import type { VsmPerLightState, VsmWaterProjectionState } from './projection/projectionStore.ts'
import { VSM_PROJECTION_VIEW_BYTES } from './projection/projectionView.ts'
import type { VsmRenderContext } from './render/renderPipes.ts'
import type { VsmResources } from './resources.ts'
import type { VsmThrottleState } from './throttle.ts'
import type { VsmDescent } from './traversal/traversalPass.ts'

/** The descent of each set (`traversal/traversalPass.ts`), made at its first frame. */
export const descents = new WeakMap<VsmResources, VsmDescent>()

/** The bytes the descent of `res` holds on the device. */
function vsmDescentBytes(res: VsmResources) {
  const d = descents.get(res)
  if (!d) return 0
  return (
    d.uniform.size + d.args.size + (d.out?.size ?? 0) + (d.work?.size ?? 0) + (d.flags?.bytes ?? 0)
  )
}

/** The strands' masks of each set and the groups of their passes (`projection/hairProjectionPass.ts`). */
export const HAIR_STATES = new WeakMap<VsmResources, HairProjectionHeld>()

/** The bytes the strands' masks of `res` hold. */
export const vsmHairProjectionBytes = (res: VsmResources) => HAIR_STATES.get(res)?.masks?.bytes ?? 0

/** Bytes the raster's context of a set holds on the device: its lists and its dummy target. */
function vsmContextBytes(ctx: VsmRenderContext | undefined) {
  if (!ctx) return 0
  let bytes = madeTextureBytes(ctx.targetTexture)
  for (const buffer of Object.values(ctx.buffers)) bytes += buffer?.size ?? 0
  return bytes
}

/** Bytes the raster's context of `res` holds on the device: its lists and its dummy target. */
export const vsmRenderContextBytes = (res: VsmResources) =>
  vsmContextBytes(res.render) + vsmDescentBytes(res)

/** Bytes the projection of `res` holds — its view uniform and its shadowed lights' grid —, which
 *  freeing the set gives back (`releaseVsmProjection`; the pass draws into the engine's mask). */
export const vsmProjectionHeldBytes = (res: VsmResources) =>
  (res.projection?.uniform ? VSM_PROJECTION_VIEW_BYTES : 0) +
  (res.projection?.lightGrid?.size ?? 0) +
  perLightHeldBytes(res.projection?.perLight) +
  waterHeldBytes(res.projection?.water)

/** Bytes the water's sun mask holds. */
const waterHeldBytes = (held: VsmWaterProjectionState | undefined) =>
  held?.mask ? held.mask.width * held.mask.height * held.mask.depthOrArrayLayers * 4 : 0

/** Bytes the per-light path of a projection holds: its records. */
const perLightHeldBytes = (held: VsmPerLightState | undefined) => held?.records?.size ?? 0

/** Every buffer the state holds. */
export const buffersOf = (held: VsmThrottleState) => [...held.feedback, ...held.throttle, held.params]

/** Bytes the throttle's buffers of `res` hold. */
export const vsmThrottleBytes = (res: VsmResources) =>
  res.throttle ? buffersOf(res.throttle).reduce((sum, buffer) => sum + buffer.size, 0) : 0
