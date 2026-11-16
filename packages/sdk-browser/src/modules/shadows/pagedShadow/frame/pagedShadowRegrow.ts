// A held shadow set grown in place — its tables, for more maps — or made again larger once the
// budget's room holds a larger pool than pressure left it (`pagedShadowGrant.ts`).
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { PagedShadowFrameLight } from '../frameSetup.ts'
import {
  PAGED_SHADOW_PRESSURE_CALM_FRAMES,
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { constructGpuResources, ledgerRoom } from '../../../../gpu/core/deviceLedger.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { enginePagedShadowSideBytes } from '../../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import { retireEnginePagedShadow } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowRelease.ts'
import {
  askedOfLayout,
  enginePagedShadowOptions,
  mapSlotsPastOf,
  sunMapsFor,
  sunMapsOf,
  pagedShadowAsked,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { enginePagedShadowBytes } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'
import { growPagedShadowTables } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { rebindPagedShadowPageManagement } from '../pageManagementPass.ts'
import { PAGED_SHADOW_NEXT_MAP_BYTES } from '../mapIds.ts'
import { pagedShadowLayout, type PagedShadowResourceOptions } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowTableBytes } from '../../../../lighting/shadows/pagedShadow/layoutBytes.ts'
import { pagedShadowPoolWithin } from '../poolDraw.ts'
import { bytesBeside, heldListBytes } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowBeside.ts'
import { grantEnginePagedShadow, madeSet, sayPoolGrown } from './pagedShadowGrant.ts'

/**
 * The held set's tables grown for `list` — `fullMapCapacity` full maps at least, `mapSlotsPast` map
 * slots past the blocks at least, the receiver mask of its suns — when the budget's room holds the new tables beside the old ones
 * (`pagedShadowTableBytes`): the pool, its pages and their cache kept, in the same frame. Past the room,
 * or refused by the device, false: the caller makes the set again (`grantEnginePagedShadow`), its cache
 * restarting.
 */
export function growEnginePagedShadow(
  device: GPUDevice,
  list: readonly PagedShadowFrameLight[],
  pagedShadow: EnginePagedShadow,
  fullMapCapacity: number,
  mapSlotsPast = 0,
) {
  const { layout } = pagedShadow.res
  const options = enginePagedShadowOptions(
    Math.max(fullMapCapacity, layout.fullMapCapacity),
    Math.max(pagedShadow.sunMaps, sunMapsFor(list)),
    askedOfLayout(layout),
    Math.max(mapSlotsPast, mapSlotsPastOf(layout)),
  )
  const grown = pagedShadowLayout(options)
  if (pagedShadowTableBytes(grown) > ledgerRoom(device)) return false
  try {
    return growEnginePagedShadowTables(device, pagedShadow, options)
  } catch {
    return false
  }
}

/**
 * A pool drawn short of the one asked (`pagedShadowAsked`, the setting's fixed size) grows back once the
 * budget's room holds a larger one: the pool the GPU budget drew short — the reference's pool is
 * never smaller than its setting, a GPU budget being no part of it. At most every `PAGED_SHADOW_PRESSURE_CALM_FRAMES` frames — the wait
 * before it raises a resolution the budget lowered —, and only by the pages the room holds beside
 * what the frame keeps (`bytesBeside`, the held lists as large as they are): no frame
 * flips between two pools, as a live set never shrinks. The new set is made while the held one
 * lives when both fit, and replaces it; otherwise the held one is retired first (`grantEnginePagedShadow`),
 * and if the device refuses the larger set, the held size is made again. The cache restarts — every
 * page drawn again —, in the same frame: no frame goes without shadows.
 */
export function regrowEnginePagedShadow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: readonly PagedShadowFrameLight[],
  pagedShadow: EnginePagedShadow,
): EnginePagedShadow | undefined {
  const { layout } = pagedShadow.res,
    { lights } = rt
  const pages = layout.poolPages
  const asked = pagedShadowAsked(rt).poolPages
  if (pages >= asked || rt.run.frame < pagedShadow.regrowFrame) return pagedShadow
  pagedShadow.regrowFrame = rt.run.frame + PAGED_SHADOW_PRESSURE_CALM_FRAMES
  const { fullMapCapacity } = layout
  const options = enginePagedShadowOptions(
    fullMapCapacity,
    sunMapsFor(list),
    { ...askedOfLayout(layout), poolPages: asked },
    mapSlotsPastOf(layout),
  )
  const room = ledgerRoom(device)
  const beside = bytesBeside(rt, device, list, heldListBytes(pagedShadow))
  const pool = pagedShadowPoolWithin(room + enginePagedShadowBytes(pagedShadow) - beside, options)
  const grown = pool?.layout.poolPages ?? 0
  if (grown <= pages) return pagedShadow
  if (pool!.allocatedBytes + enginePagedShadowSideBytes(device.limits) <= room)
    try {
      const made = madeSet(rt, device, list, { ...options, poolPages: grown }, asked)
      made.regrowFrame = pagedShadow.regrowFrame
      // The image encoded may still bind the held set: retired, destroyed after its submit.
      retireEnginePagedShadow(device, pagedShadow)
      sayPoolGrown(rt, grown, pages, asked)
      return (lights.pagedShadow = made)
    } catch {
      return pagedShadow
    }
  // Retired first, its bytes given back to the budget: the larger set, else the held size again,
  // neither held back by a refusal.
  lights.pagedShadowRefusal = undefined
  let made = grantEnginePagedShadow(rt, device, list, fullMapCapacity, asked, pages)
  if (!made) {
    lights.pagedShadowRefusal = undefined
    made = grantEnginePagedShadow(rt, device, list, fullMapCapacity, pages, pages)
  }
  return made
}

/**
 * The tables of `pagedShadow` grown in place to `options` (`growPagedShadowTables`): the pool, its pages, their
 * cache and the passes' state kept, the groups that bound the old tables made again. Made whole
 * or not at all (`constructGpuResources`); false when `options` asks no more than held.
 */
function growEnginePagedShadowTables(device: GPUDevice, pagedShadow: EnginePagedShadow, options: PagedShadowResourceOptions) {
  const layout = constructGpuResources(device, () => growPagedShadowTables(device, pagedShadow.res, options))
  if (!layout) return false
  pagedShadow.sunMaps = Math.max(pagedShadow.sunMaps, sunMapsOf(options))
  rebindPagedShadowPageManagement(pagedShadow.res)
  const { state } = pagedShadow
  const slots = layout.mapSlots
  state.projectionImage = grownImage(state.projectionImage, slots * PAGED_SHADOW_PROJECTION_RECORD_BYTES)
  state.nextMapsImage = grownImage(state.nextMapsImage, slots * PAGED_SHADOW_NEXT_MAP_BYTES)
  return true
}

/** `image` copied into the prefix of `bytes` bytes. */
function grownImage(image: ArrayBuffer, bytes: number) {
  const grown = new ArrayBuffer(bytes)
  new Uint8Array(grown).set(new Uint8Array(image))
  return grown
}
