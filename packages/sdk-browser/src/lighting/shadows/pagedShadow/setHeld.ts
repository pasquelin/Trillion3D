// What the parts of a shadow maps' set hold on the device beside the set (`resources.ts`), in bytes,
// and how each is given back: the per-set stores the passes keep — the descent's, the strands'
// masks' — and the parts the set names — its raster's context, its page management, occlusion,
// invalidation, projection and throttle —, read by the memory plan, the stats and the session's
// close whatever the maps draw. Numbers, types, stores and their release: no pass.
import { madeTextureBytes } from '../../../gpu/core/textureBytes.ts'
import type {
  HairProjectionHeld,
  PagedShadowDescent,
  PagedShadowPerLightState,
  PagedShadowRenderContext,
  PagedShadowThrottleState,
  PagedShadowSunMaskState,
} from '../../../modules/shadows/engine.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_BYTES } from './projection/projectionView.ts'
import type { PagedShadowResources } from './resources.ts'
import { releasePagedShadowDescentRequests } from './traversal/requests.ts'

/** The descent of each set (`traversal/traversalPass.ts`), made at its first frame. */
export const descents = new WeakMap<PagedShadowResources, PagedShadowDescent>()

/** The bytes the descent of `res` holds on the device. */
function pagedShadowDescentBytes(res: PagedShadowResources) {
  const d = descents.get(res)
  if (!d) return 0
  return (
    d.uniform.size + d.args.size + (d.out?.size ?? 0) + (d.work?.size ?? 0) + (d.flags?.bytes ?? 0)
  )
}

/** The strands' masks of each set and the groups of their passes (`projection/hairProjectionPass.ts`). */
export const HAIR_STATES = new WeakMap<PagedShadowResources, HairProjectionHeld>()

/** The bytes the strands' masks of `res` hold. */
export const pagedShadowHairProjectionBytes = (res: PagedShadowResources) =>
  HAIR_STATES.get(res)?.masks?.bytes ?? 0

/** Bytes the raster's context of a set holds on the device — its lists, its dummy target, its
 *  zero bias and the classic maps' depth atlas with its second sort's buffers —: what freeing it
 *  gives back (`pagedShadowReleaseContext`). */
function pagedShadowContextBytes(ctx: PagedShadowRenderContext | undefined) {
  if (!ctx) return 0
  let bytes = madeTextureBytes(ctx.targetTexture) + ctx.noBias.size
  for (const buffer of Object.values(ctx.buffers)) bytes += buffer?.size ?? 0
  return bytes + (ctx.atlas ? pagedShadowAtlasBytes(ctx.atlas) : 0)
}

/** Bytes the classic maps' depth atlas holds — its texture and its second sort's buffers —: what
 *  its `destroy` gives back. */
function pagedShadowAtlasBytes(atlas: NonNullable<PagedShadowRenderContext['atlas']>) {
  const sort = atlas.sortBuffers
  return (
    (atlas.texture ? madeTextureBytes(atlas.texture.texture) : 0) +
    (sort ? sort.sorted.size + sort.counts.size + sort.draws.size : 0)
  )
}

/** Bytes the raster's context of `res` holds on the device (`pagedShadowContextBytes`) and its descent's. */
export const pagedShadowRenderContextBytes = (res: PagedShadowResources) =>
  pagedShadowContextBytes(res.render) + pagedShadowDescentBytes(res)

/** Bytes the projection of `res` holds — its view uniform and its shadowed lights' grid —, which
 *  freeing the set gives back (`releasePagedShadowProjection`; the pass draws into the engine's mask). */
export const pagedShadowProjectionHeldBytes = (res: PagedShadowResources) =>
  (res.projection?.uniform ? PAGED_SHADOW_PROJECTION_VIEW_BYTES : 0) +
  (res.projection?.lightGrid?.size ?? 0) +
  perLightHeldBytes(res.projection?.perLight) +
  sunMaskHeldBytes(res.projection?.water) +
  sunMaskHeldBytes(res.projection?.front)

/** Bytes a sun mask past the opaque one's holds: the water's, the nearest translucent layer's. */
const sunMaskHeldBytes = (held: PagedShadowSunMaskState | undefined) =>
  held?.mask ? madeTextureBytes(held.mask) : 0

/** Bytes the per-light path of a projection holds: its records. */
const perLightHeldBytes = (held: PagedShadowPerLightState | undefined) => held?.records?.size ?? 0

/** Every buffer the state holds. */
export const buffersOf = (held: PagedShadowThrottleState) => [
  ...held.feedback,
  ...held.throttle,
  held.params,
]

/** Bytes the throttle's buffers of `res` hold. */
export const pagedShadowThrottleBytes = (res: PagedShadowResources) =>
  res.throttle ? buffersOf(res.throttle).reduce((sum, buffer) => sum + buffer.size, 0) : 0

/** Releases the descent of `res`. */
export function releasePagedShadowDescent(res: PagedShadowResources) {
  const d = descents.get(res)
  if (!d) return
  for (const buffer of [d.uniform, d.args, d.out, d.work]) buffer?.destroy()
  d.flags?.texture.destroy()
  descents.delete(res)
}

/** Gives back the masks of `res`: the strands are gone from the view, or the set is. */
export function releasePagedShadowHairProjection(res: PagedShadowResources) {
  const held = HAIR_STATES.get(res)
  held?.masks?.dispose()
  HAIR_STATES.delete(res)
}

/** Frees what a context holds on the device at once — its lists, its dummy target, its zero bias
 *  and its atlas whole —: the set was retired with these bytes declared (`retireEnginePagedShadow`), and is
 *  let go once no image binds it, so nothing of it is retired a second time. */
function pagedShadowReleaseContext(ctx: PagedShadowRenderContext) {
  for (const buffer of Object.values(ctx.buffers)) buffer?.destroy()
  ctx.targetTexture.destroy()
  ctx.noBias.destroy()
  ctx.atlas?.destroy()
}

/** Frees the raster's context of `res`, with the set it was made for (`destroyEnginePagedShadow`). */
export function releasePagedShadowRender(res: PagedShadowResources) {
  if (res.render) pagedShadowReleaseContext(res.render)
  releasePagedShadowDescent(res)
  releasePagedShadowDescentRequests(res)
  res.render = undefined
}

/** Frees the page management context of `res`, with the set (`destroyEnginePagedShadow`). */
export function releasePagedShadowPageManagement(res: PagedShadowResources) {
  const ctx = res.pageManagement
  if (!ctx) return
  ctx.params.destroy()
  ctx.argsInit.destroy()
  ctx.dispatcher.destroy()
  res.pageManagement = undefined
}

/** Frees what the context of `res` holds (its groups are the device's): nothing but the hold. */
export function releasePagedShadowOcclusion(res: PagedShadowResources) {
  res.occlusionPass = undefined
}

/** Frees what the stale of `res` holds, with the set (`destroyEnginePagedShadow`). */
export function releasePagedShadowInvalidation(res: PagedShadowResources) {
  const state = res.invalidation
  for (const buffer of [state?.params, state?.maps, state?.boxes, state?.args]) buffer?.destroy()
  res.invalidation = undefined
}

/** Frees what the projection of `res` holds, with the set (`destroyEnginePagedShadow`). */
export function releasePagedShadowProjection(res: PagedShadowResources) {
  const state = res.projection
  if (!state) return
  res.projection = undefined
  state.uniform?.destroy()
  state.lightGrid?.destroy()
  releasePerLight(state.perLight)
  state.water?.mask?.destroy()
  state.water = undefined
  state.front?.mask?.destroy()
  state.front = undefined
  state.visualize?.suns?.destroy()
  state.visualize?.locals?.destroy()
  state.visualize?.params.destroy()
}

/** Frees what the per-light path holds. */
function releasePerLight(held: PagedShadowPerLightState | undefined) {
  held?.records?.destroy()
}

/** Frees the throttle's buffers of `res`, with the set. */
export function releasePagedShadowThrottle(res: PagedShadowResources) {
  const held = res.throttle
  if (!held) return
  for (const buffer of buffersOf(held)) buffer.destroy()
  res.throttle = undefined
}
