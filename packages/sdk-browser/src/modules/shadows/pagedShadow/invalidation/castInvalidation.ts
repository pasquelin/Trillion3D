/**
 * THE SHADOW CHANGES STALE THE PREVIOUS FRAME'S PAGES (`castStale.ts`), in one pass over boxes of one
 * format: those the diff of the instances' boxes appended to the list
 * (`../../../../lighting/shadows/casters/castChanges.ts`), never read by the CPU, then the CPU's boxes of what no
 * placement says (`castBoxes.ts`), in their own buffer — the list never grows for what the CPU
 * holds. The CPU sends the maps that may hold cached pages, read
 * before the plan gives this frame its ids (`pagedShadowCastMaps`), and its boxes; a one-thread kernel
 * sizes the stale's dispatch from the list's count and the boxes'. Once read, the list is emptied
 * in the same command buffer.
 */
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import {
  consumedCasts,
  type CastChanges,
} from '../../../../lighting/shadows/casters/castChanges.ts'
import { resized } from '../../../../../../math/src/sequence/resized.ts'
import type { PagedShadowCacheManager } from '../cacheManager.ts'
import type { PagedShadowCastBoxes } from './castBoxes.ts'
import { encodeCastStale } from './castStale.ts'
import type { PagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'

/** The words `pagedShadowCastMaps` writes, rewritten each plan and read by the frame that made them. */
let mapWords = new Uint32Array(16)

/** The maps that may hold cached pages, each its id, the previous frame's. None when the cache
 *  holds nothing to stale, or when nothing changed: neither the CPU's `boxes` nor a pass appended
 *  to the list `casts` since it was last read. */
export function pagedShadowCastMaps(
  cache: PagedShadowCacheManager,
  boxes: PagedShadowCastBoxes | null,
  casts: CastChanges | undefined,
): Uint32Array | null {
  if (!cache.acceptsInvalidations() || !(boxes || casts?.appended)) return null
  let count = 0
  const entries = cache.entryList
  for (let e = 0; e < entries.length; e++) {
    const entry = entries[e]
    if (!entry.mayHoldCachedPages()) continue
    mapWords = resized(mapWords, count + entry.mapCaches.length)
    for (let i = 0; i < entry.mapCaches.length; i++) mapWords[count++] = entry.mapId + i
  }
  return count ? mapWords.subarray(0, count) : null
}

/**
 * Stales the pages the shadow changes touched in the previous frame's maps, into `encoder`: the
 * list `casts`' records then the CPU's `boxes`, over the previous frame's `maps` (`pagedShadowCastMaps`) of
 * its `mapCount` maps, the list emptied once read. Nothing when neither changed; nothing
 * staled when the previous frame had no map or none may hold cached pages, the list emptied all
 * the same — no page holds what it names. Must run before the page carry, the list emptied by
 * `endCastInvalidation` after the pass. Returns the threads the
 * CPU's boxes take, the CPU's part of the dispatch the GPU sizes. `hzb`: the pages are tested
 * against the previous frame's pyramid (`shadowCacheInvalidateUseHzb`).
 */
export function encodeCastInvalidation(
  steps: ComputeRun,
  res: PagedShadowResources,
  device: GPUDevice,
  mapCount: number,
  maps: Uint32Array | null,
  boxes: PagedShadowCastBoxes | null,
  casts: CastChanges,
  hzb: boolean,
) {
  const boxCount = boxes?.count ?? 0
  if (!casts.appended && !boxCount) return 0
  let threads = 0
  if (mapCount > 0 && maps) {
    encodeCastStale(steps, res, device, maps, boxes, casts.buffer, hzb)
    threads = boxCount * maps.length
  }
  return threads
}

/** The list `casts` emptied once the stale that read it (`encodeCastInvalidation`) has run: after
 *  the pass it dispatched in, in `encoder`. */
export function endCastInvalidation(encoder: GPUCommandEncoder, casts: CastChanges) {
  if (casts.appended) consumedCasts(casts, encoder)
}
