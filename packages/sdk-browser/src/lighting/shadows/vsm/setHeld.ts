// What the parts of a shadow maps' set hold on the device beside the set (`resources.ts`), in bytes,
// and how each is given back: the per-set stores the passes keep — the descent's, the strands'
// masks' — and the parts the set names — its raster's context, its page management, occlusion,
// invalidation, projection and throttle —, read by the memory plan, the stats and the session's
// close whatever the maps draw. Numbers, types, stores and their release: no pass.
import { madeTextureBytes } from '../../../gpu/core/textureBytes.ts'
import type {
  HairProjectionHeld,
  VsmDescent,
  VsmPerLightState,
  VsmRenderContext,
  VsmThrottleState,
  VsmWaterProjectionState,
} from '../../../modules/shadows/engine.ts'
import { VSM_PROJECTION_VIEW_BYTES } from './projection/projectionView.ts'
import type { VsmResources } from './resources.ts'
import { releaseVsmDescentRequests } from './traversal/requests.ts'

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

/** Bytes the raster's context of a set holds on the device — its lists, its dummy target, its
 *  zero bias and the classic maps' depth atlas with its second sort's buffers —: what freeing it
 *  gives back (`vsmReleaseContext`). */
function vsmContextBytes(ctx: VsmRenderContext | undefined) {
  if (!ctx) return 0
  let bytes = madeTextureBytes(ctx.targetTexture) + ctx.noBias.size
  for (const buffer of Object.values(ctx.buffers)) bytes += buffer?.size ?? 0
  return bytes + (ctx.atlas ? vsmAtlasBytes(ctx.atlas) : 0)
}

/** Bytes the classic maps' depth atlas holds — its texture and its second sort's buffers —: what
 *  its `destroy` gives back. */
export function vsmAtlasBytes(atlas: NonNullable<VsmRenderContext['atlas']>) {
  const sort = atlas.sortBuffers
  return (
    (atlas.texture ? madeTextureBytes(atlas.texture.texture) : 0) +
    (sort ? sort.sorted.size + sort.counts.size + sort.draws.size : 0)
  )
}

/** Bytes the raster's context of `res` holds on the device (`vsmContextBytes`) and its descent's. */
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
  held?.mask ? madeTextureBytes(held.mask) : 0

/** Bytes the per-light path of a projection holds: its records. */
const perLightHeldBytes = (held: VsmPerLightState | undefined) => held?.records?.size ?? 0

/** Every buffer the state holds. */
export const buffersOf = (held: VsmThrottleState) => [
  ...held.feedback,
  ...held.throttle,
  held.params,
]

/** Bytes the throttle's buffers of `res` hold. */
export const vsmThrottleBytes = (res: VsmResources) =>
  res.throttle ? buffersOf(res.throttle).reduce((sum, buffer) => sum + buffer.size, 0) : 0

/** Releases the descent of `res`. */
export function releaseVsmDescent(res: VsmResources) {
  const d = descents.get(res)
  if (!d) return
  for (const buffer of [d.uniform, d.args, d.out, d.work]) buffer?.destroy()
  d.flags?.texture.destroy()
  descents.delete(res)
}

/** Gives back the masks of `res`: the strands are gone from the view, or the set is. */
export function releaseVsmHairProjection(res: VsmResources) {
  const held = HAIR_STATES.get(res)
  held?.masks?.dispose()
  HAIR_STATES.delete(res)
}

/** Frees what a context holds on the device at once — its lists, its dummy target, its zero bias
 *  and its atlas whole —: the set was retired with these bytes declared (`retireEngineVsm`), and is
 *  let go once no image binds it, so nothing of it is retired a second time. */
function vsmReleaseContext(ctx: VsmRenderContext) {
  for (const buffer of Object.values(ctx.buffers)) buffer?.destroy()
  ctx.targetTexture.destroy()
  ctx.noBias.destroy()
  ctx.atlas?.destroy()
}

/** Frees the raster's context of `res`, with the set it was made for (`destroyEngineVsm`). */
export function releaseVsmRender(res: VsmResources) {
  if (res.render) vsmReleaseContext(res.render)
  releaseVsmDescent(res)
  releaseVsmDescentRequests(res)
  res.render = undefined
}

/** Frees the page management context of `res`, with the set (`destroyEngineVsm`). */
export function releaseVsmPageManagement(res: VsmResources) {
  const ctx = res.pageManagement
  if (!ctx) return
  ctx.params.destroy()
  ctx.argsInit.destroy()
  ctx.dispatcher.destroy()
  res.pageManagement = undefined
}

/** Frees what the context of `res` holds (its groups are the device's): nothing but the hold. */
export function releaseVsmOcclusion(res: VsmResources) {
  res.occlusionPass = undefined
}

/** Frees what the stale of `res` holds, with the set (`destroyEngineVsm`). */
export function releaseVsmInvalidation(res: VsmResources) {
  const state = res.invalidation
  for (const buffer of [state?.params, state?.maps, state?.boxes, state?.args]) buffer?.destroy()
  res.invalidation = undefined
}

/** Frees what the projection of `res` holds, with the set (`destroyEngineVsm`). */
export function releaseVsmProjection(res: VsmResources) {
  const state = res.projection
  if (!state) return
  res.projection = undefined
  state.uniform?.destroy()
  state.lightGrid?.destroy()
  releasePerLight(state.perLight)
  state.water?.mask?.destroy()
  state.water = undefined
  state.visualize?.suns?.destroy()
  state.visualize?.locals?.destroy()
  state.visualize?.params.destroy()
}

/** Frees what the per-light path holds. */
function releasePerLight(held: VsmPerLightState | undefined) {
  held?.records?.destroy()
}

/** Frees the throttle's buffers of `res`, with the set. */
export function releaseVsmThrottle(res: VsmResources) {
  const held = res.throttle
  if (!held) return
  for (const buffer of buffersOf(held)) buffer.destroy()
  res.throttle = undefined
}
