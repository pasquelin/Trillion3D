// What a shadow set takes beside its pool: the maps' own buffers, the passes' state, the mask and
// the raster's lists, which the grant sets aside before it draws the pool
// (`../../../../modules/shadows/pagedShadow/frame/pagedShadowGrant.ts`); the projection's reserve each frame makes
// before any other shadow bytes is the plan's (`../../../../modules/shadows/pagedShadow/frame/pagedShadowPlanSteps.ts`).
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type {
  EnginePagedShadow,
  PagedShadowFrameLight,
} from '../../../../modules/shadows/engine.ts'
import {
  enginePagedShadowSideBytes,
  PAGED_SHADOW_CAST_PARAMS_BYTES,
  pagedShadowPmContextBytes,
  pagedShadowProjectionBytesToMake,
} from '../bytes/passStateBytes.ts'
import {
  maskNeedsFor,
  sunMapsFor,
  enginePagedShadowOptions,
  fullMapsFor,
  renderViewBound,
  reserveSetOptions,
  pagedShadowAsked,
} from './pagedShadowLightMaps.ts'
import { masksGrowth, sharedMaskSize } from './pagedShadowMask.ts'
import { pagedShadowRenderContextBytes } from '../setHeld.ts'
import {
  pagedShadowRenderFloorBytes,
  pagedShadowRenderParamSlots,
  pagedShadowViewsLaid,
} from '../bytes/renderBytes.ts'
import { pagedShadowCasterRoom } from '../../casters/casterRoom.ts'
import { INITIAL_VISIBLE } from '../../../../geometry/dag/visible/layout.ts'
import { pagedShadowViewsPerPass } from '../render/renderViewPasses.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { pagedShadowLayout } from '../layout.ts'
import { pagedShadowResourceBytes } from '../layoutBytes.ts'

/** The bytes of raster lists the replaced set held, which a frame grows — measured before it is
 *  freed. */
export const heldListBytes = (pagedShadow: EnginePagedShadow | undefined) =>
  pagedShadow ? pagedShadowRenderContextBytes(pagedShadow.res) : 0

/**
 * Bytes the frame makes beside a set: the maps' own buffers beside the set
 * (`enginePagedShadowSideBytes`) and the passes' own state; the projection's masks at the targets' size, a
 * layer a sun and a texel a pixel for the local lights; the raster's draw context as large as the replaced set's, and
 * never under its lists for the casters' room (`pagedShadowCasterRoom`) and the records' first room
 * (`pagedShadowRenderFloorBytes`, `INITIAL_VISIBLE`). The lists grow past these only within the room (`encodePagedShadowRender`).
 * Without `mask`, all but the masks, which a frame's own size sets (`pagedShadowAskedBytes`).
 */
export function bytesBeside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  lights: readonly PagedShadowFrameLight[],
  heldLists: number,
  mask = true,
) {
  const [width, height] = sharedMaskSize(rt, ...rt.gpu.allocatedSize)
  const limit = pagedShadowViewsPerPass(
    device.limits,
    readShadowSetting(rt, 'shadowMultipassViews'),
  )
  const { lights: lightCount, raster: views } = renderViewBound(lights, limit)
  const raster = pagedShadowRenderFloorBytes(
    pagedShadowRenderParamSlots(device.limits),
    views.passes,
    views.mostMaps,
    views.mostMips,
    lightCount,
    pagedShadowCasterRoom(rt, device),
    INITIAL_VISIBLE,
    pagedShadowViewsLaid(device),
  )
  // The passes' own state a new set makes: its page management, its projection's views and blue
  // noise, the invalidation's first parameters.
  const passes =
    pagedShadowPmContextBytes(device.limits, readShadowSetting(rt, 'shadowPrefilteredDistant')) +
    pagedShadowProjectionBytesToMake(undefined) +
    PAGED_SHADOW_CAST_PARAMS_BYTES
  return (
    enginePagedShadowSideBytes(device.limits) +
    passes +
    (mask ? masksGrowth(undefined, width, height, maskNeedsFor(rt, lights)) : 0) +
    Math.max(heldLists, raster)
  )
}

/** The layout of the first set of `lights` (`grantEnginePagedShadow`, from `planPagedShadowFrame`): the maps they
 *  want at every pool page the view asks (`pagedShadowAsked`). */
export const pagedShadowFirstSetLayout = (
  rt: WebgpuPagesRuntime,
  lights: readonly PagedShadowFrameLight[],
) =>
  pagedShadowLayout(
    enginePagedShadowOptions(fullMapsFor(lights), sunMapsFor(lights), pagedShadowAsked(rt)),
  )

/** The layout of the first set of a scene with no casting light yet, laid out for the one sun its page adds (`reserveSetOptions`): the shadow maps' pipelines are compiled for it at the
 *  opening. */
export const pagedShadowReserveSetLayout = (rt: WebgpuPagesRuntime, sunLevels: number) =>
  pagedShadowLayout(reserveSetOptions(pagedShadowAsked(rt), sunLevels))

/** Bytes the first set of `lights` takes as the first lit frame asks it (`grantEnginePagedShadow`, from
 *  `planPagedShadowFrame`) — the maps they want at every pool page — with what the frame makes beside
 *  it but the mask (`bytesBeside`): what the budget reserves for it before the pools. */
export function pagedShadowSetBytes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  lights: readonly PagedShadowFrameLight[],
) {
  const layout = pagedShadowFirstSetLayout(rt, lights)
  return pagedShadowResourceBytes(layout) + bytesBeside(rt, device, lights, 0, false)
}
