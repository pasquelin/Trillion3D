/**
 * WHAT A FRAME SET'S PLAN HOLDS FROM FRAME TO FRAME (`frameSetup.ts`): its cache, its upload
 * images and the id allocator.
 */
import {
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
  PAGED_SHADOW_UNIFORMS_BYTES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import { PAGED_SHADOW_NEXT_MAP_BYTES, PagedShadowMapIds } from './mapIds.ts'
import { PagedShadowTableBlocks } from './tableBlocks.ts'
import type { PagedShadowFrameLight } from './frameSetup.ts'
import {
  PAGED_SHADOW_DEFAULT_MAPS,
  type PagedShadowMapSettings,
} from '../../../lighting/shadows/pagedShadow/mapSettings.ts'

export interface PagedShadowFrameState {
  device: GPUDevice
  resources: PagedShadowResources
  cache: PagedShadowCacheManager
  /** The scene frame number: bumped by every plan. */
  frameStamp: number
  /** CPU images of the uploads. */
  projectionImage: ArrayBuffer
  /** Holds the records of the ids `nextMapsHeld` lists (the last frame's), zero elsewhere. */
  nextMapsImage: ArrayBuffer
  nextMapsHeld: number[]
  nextMapsHeldCount: number
  /** The words of the prefiltered distant shadow's history the plan writes, its blend then the previous
   *  id + 1 of each map id of the suns (`uploadFilterableHistory`), made at its first frame. */
  filterableHistory?: Uint32Array<ArrayBuffer>
  uniformsImage: ArrayBuffer
  /** The id allocator, emptied each frame (`PagedShadowMapIds.reset`). */
  ids: PagedShadowMapIds
  /** The tables' packing, emptied each frame (`PagedShadowTableBlocks.reset`). */
  tableBlocks: PagedShadowTableBlocks
  /** The view's shadow settings the frame's maps are set up from, and the scene frame they count
   *  mobility in: rewritten by each plan (`planPagedShadowFrame`), the defaults until then. */
  maps: PagedShadowMapSettings
}

export function createPagedShadowFrameState(
  device: GPUDevice,
  resources: PagedShadowResources,
  cache?: PagedShadowCacheManager,
): PagedShadowFrameState {
  const layout = resources.layout
  return {
    device,
    resources,
    cache:
      cache ??
      new PagedShadowCacheManager({
        poolPages: layout.poolPages,
        cacheEnabled: layout.cacheEnabled,
      }),
    frameStamp: 0,
    projectionImage: new ArrayBuffer(layout.mapSlots * PAGED_SHADOW_PROJECTION_RECORD_BYTES),
    nextMapsImage: new ArrayBuffer(layout.mapSlots * PAGED_SHADOW_NEXT_MAP_BYTES),
    nextMapsHeld: [],
    nextMapsHeldCount: 0,
    uniformsImage: new ArrayBuffer(PAGED_SHADOW_UNIFORMS_BYTES),
    ids: new PagedShadowMapIds(),
    tableBlocks: new PagedShadowTableBlocks(),
    maps: PAGED_SHADOW_DEFAULT_MAPS,
  }
}

/** The frame's light ids (`dropRemovedLights`), written again at each call: each id with the call it was last named in. */
const present = new Map<string, number>()
let presentCall = 0
/** Whether `id` is none of the frame's lights: a function of the module's, no closure made at each call. */
const absent = (id: string) => present.get(id) !== presentCall

/** Removed lights: the cache drops the entries of the lights `lights` no longer holds. A light that
 *  changed invalidates its own entry, by its cache key (`PagedShadowLightCache.updateLocal`,
 *  `updateClipmap`). */
export function dropRemovedLights(
  state: PagedShadowFrameState,
  lights: readonly PagedShadowFrameLight[],
) {
  presentCall = (presentCall + 1) | 0
  for (let k = 0; k < lights.length; k++) present.set(lights[k].light.id, presentCall)
  state.cache.dropRemovedLights(absent)
  present.forEach(forgetAbsent)
}

/** An id the last call did not name, gone from `present`. */
function forgetAbsent(call: number, id: string) {
  if (call !== presentCall) present.delete(id)
}
