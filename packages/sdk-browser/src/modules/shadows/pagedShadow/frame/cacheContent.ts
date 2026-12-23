import type {
  ShadowField,
  ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  tessellationAsked,
  tessellationWanted,
} from '../../../../visibility/tessellation/wanted.ts'
import { shadowLodScale } from './shadowLodScale.ts'
import { spliceAll } from '../../../../../../math/src/sequence/lists.ts'

/**
 * The shadow settings that change what a page of the maps holds: the level of detail of the casters, the clipmap levels and their bias, the resolution and the
 * maps' own filtering. The distance scale, the occlusion culling, the multipass switch and the contact shadows move no page (`shadowOptions.ts`); the pool's size
 * makes the set again, which empties its cache.
 */
const PAGE_CONTENT: readonly ShadowField[] = [
  'shadowGeometryLodBias',
  'shadowNearLevels',
  'shadowClipmapFirstLevel',
  'shadowClipmapLastLevel',
  'shadowOrthoClipmapLodBias',
  'shadowResolutionLodBiasDirectional',
  'shadowResolutionLodBiasDirectionalMoving',
  'shadowResolutionLodBiasLocal',
  'shadowResolutionLodBiasLocalMoving',
  'shadowMaxResolution',
  'shadowPrefilteredDistant',
  // Whether a page keeps the mark of a level it lacks: one drawn without it can not say.
  'shadowInvalidateOnLodDelta',
]

/** The key of what the cached pages hold, rewritten into `into`: the settings of `PAGE_CONTENT` as the
 *  plan reads them (`planned`: those a set held for a move keeps, `planMapSettings`), the tessellation's capacity (a page drawn by a smaller one
 *  lost patches the larger keeps), the scale of the level of detail (`shadowLodScale`) and the host's pixel error, which the casters' cut divides by it
 *  (`shadowSelectionPixelError`). */
function contentKey(rt: WebgpuPagesRuntime, planned: ShadowValues, into: number[]) {
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  let n = 0
  for (let k = 0; k < PAGE_CONTENT.length; k++) into[n++] = Number(planned[PAGE_CONTENT[k]])
  const capacity = tessellationWanted(rt) ? tessellationAsked(rt) : undefined
  into[n++] = capacity?.candidate ?? 0
  into[n++] = capacity?.visible ?? 0
  into[n++] = capacity?.records ?? 0
  into[n++] = shadowLodScale(rt, planned)
  into[n++] = rt.run.gate.pixelError
  if (into.length !== n) into.length = n
  return into
}

/** The key each cache was last drawn under, and the scratch the next is worked out in. */
const kept = new WeakMap<object, number[]>()
const scratch: number[] = []

/**
 * The maps' cache, empty of what was drawn under another content key: at the entry of the shadow plan, before any page of the frame is marked or kept, the key of the
 * pages (`contentKey`) is compared to the one the cache was last drawn under, and a change empties it, as the key of a light's cache entry does (`lightCache.ts`). The first
 * reading keeps the key and drops nothing.
 */
export function followCacheContent(rt: WebgpuPagesRuntime, planned: ShadowValues) {
  const cache = rt.lights.pagedShadow?.state.cache
  if (!cache) return
  const key = contentKey(rt, planned, scratch)
  const was = kept.get(cache)
  if (!was) return void kept.set(cache, [...key])
  if (key.every((value, at) => Object.is(value, was[at]))) return
  spliceAll(was, 0, was.length, key)
  cache.invalidate()
}
