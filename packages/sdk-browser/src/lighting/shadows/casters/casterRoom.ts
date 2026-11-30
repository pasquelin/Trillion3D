/**
 * THE ROOM OF THE SHADOW RASTER'S CASTERS: the candidates one frame's casters kernel writes at most
 * (`../../../modules/shadows/pagedShadow/render/renderCandidatesWgsl.ts`, `casterCap`), past which it
 * counts them, writes none and raises the casters' overflow (`PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES`).
 * Every list sized by it — the raster's candidates, the casters' list, their decoded clusters, the
 * decode's work — is a storage buffer bound whole, so the room is held to what the widest of them
 * holds within one binding of the device (`storageBufferCap`), as the cut's own lists are
 * (`limitedCaps`): the room asks no buffer the device refuses, and the memory plan funds the same
 * number the frame asks (`pagedShadowRenderFloorBytes`, `shadowRowBytes`).
 */
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { shadowCasterCount } from '../../../geometry/cluster/clusterState.ts'
import { cutListCaps, type CutListCaps } from '../../../geometry/dag/lists/cutListCaps.ts'
import { visibleBytes } from '../../../geometry/dag/visible/layout.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'
import { pagedShadowCandidateBytes } from '../pagedShadow/bytes/renderBytes.ts'
import { workBytes } from './rowBuffers.ts'

/** The bytes of each buffer the room sizes, at `room` casters: the raster's candidates, the casters'
 *  list, their decoded clusters (a page-table row each) and the decode's work. Each is affine in the room. */
const SIZED_BY_ROOM: readonly ((room: number) => number)[] = [
  pagedShadowCandidateBytes,
  visibleBytes,
  (room) => room * PAGE_INFO_STRIDE,
  workBytes,
]

/** The most casters a buffer sized by `sized` holds within `bytes`. */
const mostWithin = (bytes: number, sized: (room: number) => number) => {
  const fixed = sized(0)
  return Math.floor((bytes - fixed) / (sized(1) - fixed))
}

/**
 * @internal The most casters a frame holds room for: the clusters that may cast (`resident`), within
 * the cut's cap of candidate clusters (`cutMaxCandidateClusters`) and within what one binding of a
 * device of `limits` holds of every list the room sizes.
 */
export function pagedShadowCasterLimit(
  resident: number,
  caps: Pick<CutListCaps, 'candidates'>,
  limits: Parameters<typeof storageBufferCap>[0],
) {
  const binding = storageBufferCap(limits)
  let limit = Math.min(resident, caps.candidates)
  for (let k = 0; k < SIZED_BY_ROOM.length; k++)
    limit = Math.min(limit, mostWithin(binding, SIZED_BY_ROOM[k]!))
  return limit
}

/** The casters' room of `rt`'s frame on `device` (`pagedShadowCasterLimit`): what the frame's lists
 *  are sized for, and what the memory plan funds beside a shadow set. */
export const pagedShadowCasterRoom = (
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'context'>,
  device: Pick<GPUDevice, 'limits'>,
) =>
  pagedShadowCasterLimit(
    shadowCasterCount(rt.layout.clusters),
    cutListCaps(rt.context),
    device.limits,
  )
