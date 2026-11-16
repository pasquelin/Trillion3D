// What a shadow set takes beside its pool: the maps' own buffers, the passes' state, the mask and
// the raster's lists, which the grant sets aside before it draws the pool
// (`vsmGrant.ts`); the projection's reserve each frame makes before any other shadow bytes is the
// plan's (`vsmPlanSteps.ts`).
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { VsmFrameLight } from '../frameSetup.ts'
import { vsmPmContextBytes } from '../pageManagementPass.ts'
import { vsmProjectionBytesToMake } from '../projection/projectionStore.ts'
import { VSM_CAST_PARAMS_BYTES } from '../invalidation/castInvalidationWgsl.ts'
import {
  maskNeedsFor,
  sunMapsFor,
  engineVsmOptions,
  fullMapsFor,
  renderViewBound,
  reserveSetOptions,
  vsmAsked,
} from './vsmLightMaps.ts'
import { engineVsmSideBytes, type EngineVsm } from './engineVsm.ts'
import { masksGrowth, sharedMaskSize } from './vsmMask.ts'
import { vsmRenderContextBytes } from '../setHeld.ts'
import { vsmRenderFloorBytes } from '../render/renderLists.ts'
import { vsmRenderParamSlots } from '../render/renderParams.ts'
import { vsmViewsLaid } from '../render/renderParamsWgsl.ts'
import { shadowCasterCount } from '../../../../geometry/clusters/clusterState.ts'
import { INITIAL_VISIBLE } from '../../../../geometry/dag/visible/layout.ts'
import { vsmViewsPerPass } from '../render/renderViewPasses.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { vsmLayout } from '../layout.ts'
import { vsmResourceBytes } from '../layoutBytes.ts'

/** The bytes of raster lists the replaced set held, which a frame grows — measured before it is
 *  freed. */
export const heldListBytes = (vsm: EngineVsm | undefined) =>
  vsm ? vsmRenderContextBytes(vsm.res) : 0

/**
 * Bytes the frame makes beside a set: the maps' own buffers beside the set
 * (`engineVsmSideBytes`) and the passes' own state; the projection's masks at the targets' size, a
 * layer a sun and a texel a pixel for the local lights; the raster's draw context as large as the replaced set's, and
 * never under its lists for every caster and the records' first room (`vsmRenderFloorBytes`,
 * `INITIAL_VISIBLE`). The lists grow past these only within the room (`encodeVsmRender`).
 * Without `mask`, all but the masks, which a frame's own size sets (`vsmAskedBytes`).
 */
export function bytesBeside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  lights: readonly VsmFrameLight[],
  heldLists: number,
  mask = true,
) {
  const [width, height] = sharedMaskSize(rt, ...rt.gpu.allocatedSize)
  const limit = vsmViewsPerPass(device.limits, readShadowSetting(rt, 'shadowMultipassViews'))
  const { lights: lightCount, raster: views } = renderViewBound(lights, limit)
  const raster = vsmRenderFloorBytes(
    vsmRenderParamSlots(device.limits),
    views.passes,
    views.mostMaps,
    views.mostMips,
    lightCount,
    shadowCasterCount(rt.layout.clusters),
    INITIAL_VISIBLE,
    vsmViewsLaid(device),
  )
  // The passes' own state a new set makes: its page management, its projection's views and blue
  // noise, the invalidation's first parameters.
  const passes =
    vsmPmContextBytes(device.limits, readShadowSetting(rt, 'shadowPrefilteredDistant')) +
    vsmProjectionBytesToMake(undefined) +
    VSM_CAST_PARAMS_BYTES
  return (
    engineVsmSideBytes(device.limits) +
    passes +
    (mask ? masksGrowth(undefined, width, height, maskNeedsFor(rt, lights)) : 0) +
    Math.max(heldLists, raster)
  )
}

/** The layout of the first set of `lights` (`grantEngineVsm`, from `planVsmFrame`): the maps they
 *  want at every physical page the view asks (`vsmAsked`). */
export const vsmFirstSetLayout = (rt: WebgpuPagesRuntime, lights: readonly VsmFrameLight[]) =>
  vsmLayout(engineVsmOptions(fullMapsFor(lights), sunMapsFor(lights), vsmAsked(rt)))

/** The layout of the first set of a scene with no casting light yet, laid out for the one sun its page adds (`reserveSetOptions`): the shadow maps' pipelines are compiled for it at the
 *  opening. */
export const vsmReserveSetLayout = (rt: WebgpuPagesRuntime, sunLevels: number) =>
  vsmLayout(reserveSetOptions(vsmAsked(rt), sunLevels))

/** Bytes the first set of `lights` takes as the first lit frame asks it (`grantEngineVsm`, from
 *  `planVsmFrame`) — the maps they want at every physical page — with what the frame makes beside
 *  it but the mask (`bytesBeside`): what the budget reserves for it before the pools. */
export function vsmSetBytes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  lights: readonly VsmFrameLight[],
) {
  const layout = vsmFirstSetLayout(rt, lights)
  return vsmResourceBytes(layout) + bytesBeside(rt, device, lights, 0, false)
}
