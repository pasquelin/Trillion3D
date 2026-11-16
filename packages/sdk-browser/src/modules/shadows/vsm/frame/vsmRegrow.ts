// A held shadow set grown in place — its tables, for more maps — or made again larger once the
// budget's room holds a larger pool than pressure left it (`vsmGrant.ts`).
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { VsmFrameLight } from '../frameSetup.ts'
import {
  VSM_PRESSURE_CALM_FRAMES,
  VSM_PROJECTION_RECORD_BYTES,
} from '../../../../lighting/shadows/vsm/constants.ts'
import { constructGpuResources, ledgerRoom } from '../../../../gpu/core/deviceLedger.ts'
import type { EngineVsm } from './engineVsm.ts'
import { engineVsmSideBytes } from '../../../../lighting/shadows/vsm/bytes/passStateBytes.ts'
import { retireEngineVsm } from '../../../../lighting/shadows/vsm/frame/vsmRelease.ts'
import {
  askedOfLayout,
  engineVsmOptions,
  mapSlotsPastOf,
  sunMapsFor,
  sunMapsOf,
  vsmAsked,
} from '../../../../lighting/shadows/vsm/frame/vsmLightMaps.ts'
import { engineVsmBytes } from '../../../../lighting/shadows/vsm/frame/vsmStats.ts'
import { growVsmTables } from '../../../../lighting/shadows/vsm/resources.ts'
import { rebindVsmPageManagement } from '../pageManagementPass.ts'
import { VSM_NEXT_MAP_BYTES } from '../mapIds.ts'
import { vsmLayout, type VsmResourceOptions } from '../../../../lighting/shadows/vsm/layout.ts'
import { vsmTableBytes } from '../../../../lighting/shadows/vsm/layoutBytes.ts'
import { vsmPoolWithin } from '../poolDraw.ts'
import { bytesBeside, heldListBytes } from '../../../../lighting/shadows/vsm/frame/vsmBeside.ts'
import { grantEngineVsm, madeSet, sayPoolGrown } from './vsmGrant.ts'

/**
 * The held set's tables grown for `list` — `fullMapCapacity` full maps at least, `mapSlotsPast` map
 * slots past the blocks at least, the receiver mask of its suns — when the budget's room holds the new tables beside the old ones
 * (`vsmTableBytes`): the pool, its pages and their cache kept, in the same frame. Past the room,
 * or refused by the device, false: the caller makes the set again (`grantEngineVsm`), its cache
 * restarting.
 */
export function growEngineVsm(
  device: GPUDevice,
  list: readonly VsmFrameLight[],
  vsm: EngineVsm,
  fullMapCapacity: number,
  mapSlotsPast = 0,
) {
  const { layout } = vsm.res
  const options = engineVsmOptions(
    Math.max(fullMapCapacity, layout.fullMapCapacity),
    Math.max(vsm.sunMaps, sunMapsFor(list)),
    askedOfLayout(layout),
    Math.max(mapSlotsPast, mapSlotsPastOf(layout)),
  )
  const grown = vsmLayout(options)
  if (vsmTableBytes(grown) > ledgerRoom(device)) return false
  try {
    return growEngineVsmTables(device, vsm, options)
  } catch {
    return false
  }
}

/**
 * A pool drawn short of the one asked (`vsmAsked`, the setting's fixed size) grows back once the
 * budget's room holds a larger one: the pool the GPU budget drew short — the reference's pool is
 * never smaller than its setting, a GPU budget being no part of it. At most every `VSM_PRESSURE_CALM_FRAMES` frames — the wait
 * before it raises a resolution the budget lowered —, and only by the pages the room holds beside
 * what the frame keeps (`bytesBeside`, the held lists as large as they are): no frame
 * flips between two pools, as a live set never shrinks. The new set is made while the held one
 * lives when both fit, and replaces it; otherwise the held one is retired first (`grantEngineVsm`),
 * and if the device refuses the larger set, the held size is made again. The cache restarts — every
 * page drawn again —, in the same frame: no frame goes without shadows.
 */
export function regrowEngineVsm(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: readonly VsmFrameLight[],
  vsm: EngineVsm,
): EngineVsm | undefined {
  const { layout } = vsm.res,
    { lights } = rt
  const pages = layout.poolPages
  const asked = vsmAsked(rt).poolPages
  if (pages >= asked || rt.run.frame < vsm.regrowFrame) return vsm
  vsm.regrowFrame = rt.run.frame + VSM_PRESSURE_CALM_FRAMES
  const { fullMapCapacity } = layout
  const options = engineVsmOptions(
    fullMapCapacity,
    sunMapsFor(list),
    { ...askedOfLayout(layout), poolPages: asked },
    mapSlotsPastOf(layout),
  )
  const room = ledgerRoom(device)
  const beside = bytesBeside(rt, device, list, heldListBytes(vsm))
  const held = engineVsmBytes(vsm)
  const pool = vsmPoolWithin(room + held - beside, options)
  const grown = pool?.layout.poolPages ?? 0
  if (grown <= pages) return vsm
  if (pool!.allocatedBytes + engineVsmSideBytes(device.limits) <= room)
    try {
      const made = madeSet(rt, device, list, { ...options, poolPages: grown }, asked)
      made.regrowFrame = vsm.regrowFrame
      // The image encoded may still bind the held set: retired, destroyed after its submit.
      retireEngineVsm(device, vsm)
      sayPoolGrown(rt, grown, pages, asked)
      return (lights.vsm = made)
    } catch {
      return vsm
    }
  // Retired first: the larger set, else the held size again, neither held back by a refusal, each
  // the replacement of the held set's bytes on the budget.
  lights.vsmRefusal = undefined
  let made = grantEngineVsm(rt, device, list, fullMapCapacity, asked, pages)
  if (!made) {
    lights.vsmRefusal = undefined
    made = grantEngineVsm(rt, device, list, fullMapCapacity, pages, pages, 0, held)
  }
  return made
}

/**
 * The tables of `vsm` grown in place to `options` (`growVsmTables`): the pool, its pages, their
 * cache and the passes' state kept, the groups that bound the old tables made again. Made whole
 * or not at all (`constructGpuResources`); false when `options` asks no more than held.
 */
function growEngineVsmTables(device: GPUDevice, vsm: EngineVsm, options: VsmResourceOptions) {
  const layout = constructGpuResources(device, () => growVsmTables(device, vsm.res, options))
  if (!layout) return false
  vsm.sunMaps = Math.max(vsm.sunMaps, sunMapsOf(options))
  rebindVsmPageManagement(vsm.res)
  const { state } = vsm
  const slots = layout.mapSlots
  state.projectionImage = grownImage(state.projectionImage, slots * VSM_PROJECTION_RECORD_BYTES)
  state.nextMapsImage = grownImage(state.nextMapsImage, slots * VSM_NEXT_MAP_BYTES)
  return true
}

/** `image` copied into the prefix of `bytes` bytes. */
function grownImage(image: ArrayBuffer, bytes: number) {
  const grown = new ArrayBuffer(bytes)
  new Uint8Array(grown).set(new Uint8Array(image))
  return grown
}
