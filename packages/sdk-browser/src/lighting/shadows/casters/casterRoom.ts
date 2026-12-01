/**
 * THE ROOM OF THE SHADOW RASTER'S CASTERS: the candidates one frame's casters kernel writes at most
 * (`../../../modules/shadows/pagedShadow/render/renderCandidatesWgsl.ts`, `casterCap`), past which it
 * counts them, writes none and raises the casters' overflow (`PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES`).
 *
 * The room FOLLOWS WHAT THE FRAMES FOUND, as the cut's list of visible clusters does
 * (`../../../geometry/dag/visible/visibleGrowth.ts`): the casters kernel keeps the most it found, counted
 * past the room (`PAGED_SHADOW_CASTERS_FOUND`), read back with the overflow flags
 * (`../pagedShadow/feedbackReadback.ts`); the room is a quarter past that mark, a power of two, at least
 * the first room (`visibleCapFor`), and only grows. Its limit is the clusters that may cast, within
 * the cut's cap of candidate clusters and within what one binding of the device holds of every list
 * the room sizes — the raster's candidates, 256 bytes each, the casters' list, their decoded clusters,
 * the decode's work, each a storage buffer bound whole (`storageBufferCap`, as `limitedCaps` holds the
 * cut's) —, and the room grows only where the device's ledger admits its growth: it asks no buffer the
 * device refuses nor bytes the memory plan did not grant. The plan funds the room the frame holds —
 * never shrunk: a limit fallen under it keeps it — and ahead of it the room the frames' mark aims at
 * within the limit, which the ledger may have refused (`pagedShadowCasterRoom`,
 * `pagedShadowRenderFloorBytes`, `shadowRowBytes`). A frame found past the room it was drawn with
 * dropped casters from the pages it drew: they are drawn again once the room holds them
 * (`followCasterRoom`). Past the limit the overflow is said (`landPoolFeedback`); a room that grows
 * to what was found is no overflow.
 */
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { shadowCasterCount } from '../../../geometry/cluster/clusterState.ts'
import { cutListCaps, type CutListCaps } from '../../../geometry/dag/lists/cutListCaps.ts'
import { visibleBytes, visibleCapFor } from '../../../geometry/dag/visible/layout.ts'
import { ledgerRoom } from '../../../gpu/core/deviceLedger.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'
import { pagedShadowCandidateBytes } from '../pagedShadow/bytes/renderBytes.ts'
import { casterFeedBytes, workBytes } from './rowBuffers.ts'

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

/** The most casters a frame found, and the room and limit the last frame was drawn with: one a
 *  session (`WebgpuLightState.casterPeak`), kept whatever shadow set draws. */
export interface PagedShadowCasterPeak {
  /** The most casters one view pass found, counted past the room: a high-water mark. */
  found: number
  /** The room the last frame was drawn with (`followCasterRoom`). */
  room: number
  /** The most it could grow to then: past it, a count found is an overflow. */
  limit: number
}

export const createCasterPeak = (): PagedShadowCasterPeak => ({ found: 0, room: 0, limit: 0 })

/** A frame's count of casters `found` raises the mark of `peak`: true where the room grows to hold
 *  it — no overflow said —, false where it is past the limit. */
export function noteCastersFound(peak: PagedShadowCasterPeak, found: number) {
  peak.found = Math.max(peak.found, found)
  return found <= peak.limit
}

/** Bytes the buffers the room sizes take at `room` casters: the raster's candidates and the casters'
 *  feed, as it is made (`casterFeedBytes`). */
const roomBytes = (room: number) => pagedShadowCandidateBytes(room) + casterFeedBytes(room)

/** The room a frame whose casters may grow to `limit` asks of `peak`: a quarter past its mark, a
 *  power of two, the first room at least (`visibleCapFor`), never under the room drawn before; none
 *  where nothing casts. */
const askedRoom = ({ found, room }: PagedShadowCasterPeak, limit: number) =>
  limit <= 0 ? 0 : Math.max(room, visibleCapFor(found, limit))

/**
 * The room of a frame whose casters may grow to `limit` (`pagedShadowCasterLimit`), on a ledger
 * that admits `admits` bytes more: a quarter past the mark of `peak`, a power of two, the first
 * room at least (`visibleCapFor`); never under the room drawn before, never past it where the
 * ledger does not admit the growth — the room drawn before is then its limit; the first room is the
 * plan's own (`pagedShadowCasterRoom`). Written into `peak`.
 * True where the frames drawn before found casters past their room and this one holds more: the
 * pages they drew miss casters, to be drawn again.
 * @internal Read by casterRoom.test.ts.
 */
export function followCasterRoom(peak: PagedShadowCasterPeak, limit: number, admits: number) {
  const before = peak.room
  let room = askedRoom(peak, limit)
  if (before > 0 && room > before && roomBytes(room) - roomBytes(before) > admits) {
    room = before
    limit = before
  }
  peak.room = room
  peak.limit = limit
  return before > 0 && peak.found > before && room > before
}

/** The casters' limit of `rt`'s frame on `device` (`pagedShadowCasterLimit`).
 *  @internal Read by casterRoom.test.ts. */
export const pagedShadowCasterLimitOf = (
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'context'>,
  device: Pick<GPUDevice, 'limits'>,
) =>
  pagedShadowCasterLimit(
    shadowCasterCount(rt.layout.clusters),
    cutListCaps(rt.context),
    device.limits,
  )

/** The casters' room `rt`'s frame on `device` asks (`followCasterRoom`), noted on its session's
 *  mark: true where the pages drawn before miss casters. */
export const followPagedShadowCasterRoom = (
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'context' | 'lights'>,
  device: GPUDevice,
) =>
  followCasterRoom(rt.lights.casterPeak, pagedShadowCasterLimitOf(rt, device), ledgerRoom(device))

/** The casters' room the memory plan funds beside a shadow set: never under the room the last frame
 *  was drawn with — its buffers, which never shrink, hold that much, whatever the limit fell to since
 *  —, and ahead of it the room the frames' mark aims at within the limit, the first room before any
 *  (`visibleCapFor`): reserved where the ledger refused that growth, so the next frame may take it. */
export function pagedShadowCasterRoom(
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'context' | 'lights'>,
  device: Pick<GPUDevice, 'limits'>,
) {
  const peak = rt.lights.casterPeak
  const limit = pagedShadowCasterLimitOf(rt, device)
  return Math.max(peak.room, limit <= 0 ? 0 : Math.min(limit, askedRoom(peak, limit)))
}
