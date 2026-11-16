// What the paged shadow maps ask of the GPU budget before the frame makes them: their mask with
// the frame targets, the set the first lit frame draws, reserved before the pools grant themselves.
import { shadowCasterCount } from '../../../../geometry/clusters/clusterState.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { castingCount, fullMapsFor, maskNeedsFor, sunMapsFor } from './pagedShadowLightMaps.ts'
import { ensureMasks, masksGrowth, sharedMaskSize } from './pagedShadowMask.ts'
import { ledgerTentative } from '../../../../gpu/core/deviceLedger.ts'
import { deviceWaiting, refusalNow } from '../../../../gpu/core/refusal.ts'
import { pagedShadowSetBytes } from './pagedShadowBeside.ts'
import { shadowHeldBytes } from './pagedShadowStats.ts'
import { shadowRowBytes } from '../../casters/rowBuffers.ts'
import { castingLights, frameLights } from './pagedShadowCastingLights.ts'

/** Lights the frame shadows (`castingCount`), seen from the last image (`frameLights`): what its
 *  mask is funded and made for. None while the store is unlit. */
const shadowedLights = (rt: WebgpuPagesRuntime) =>
  castingLights(rt) && castingCount(frameLights(rt, 'reserve'))

/**
 * WHAT THE PAGED SHADOW MAPS ASK OF THE GPU BUDGET beside what they hold (`shadowHeldBytes`), at
 * a frame of `width` × `height`: their mask, made at that frame's size — a frame target, sized by
 * the frame —, or its growth to it, funded with the frame targets before the geometry and texture
 * pools (`fundFrameTargets`), the shadows first as the budget's split declares
 * (`splitMemoryBudget`). The set itself is drawn within the room at the first lit frame
 * (`pagedShadowReserveBytes`) and grows back within it (`pagedShadowRegrow.ts`); the lists
 * grow within it too. While no light casts, nothing.
 */
export function pagedShadowAskedBytes(rt: WebgpuPagesRuntime, width: number, height: number) {
  const { pagedShadow } = rt.lights,
    casting = shadowedLights(rt)
  if (!casting) return 0
  return masksGrowth(
    pagedShadow,
    ...sharedMaskSize(rt, width, height),
    maskNeedsFor(rt, frameLights(rt, 'reserve')),
  )
}

/** While a light casts and no set holds its maps yet — none made, or one the next lit frame
 *  replaces by a larger one (`planPagedShadowFrame`) —, what the set it draws (`pagedShadowSetBytes`) takes beyond
 *  the one held, and the casters' shadow data while none was made (`shadowRowBytes`, made by
 *  the first frame a light casts, before its set): reserved before the pools grant themselves, so
 *  a pool never takes the room of shadows still to come — out of the pools' room only, never under
 *  their floors (`ActiveGpuMemory.shadowReserve`). None while the device's refusal of that set for
 *  these lights waits (`../../../../gpu/core/refusal.ts`). */
export function pagedShadowReserveBytes(rt: WebgpuPagesRuntime) {
  const { pagedShadow, pagedShadowRefusal } = rt.lights,
    device = rt.gpu.device
  if (!device || !castingLights(rt)) return 0
  const list = frameLights(rt, 'reserve'),
    wanted = fullMapsFor(list)
  if (pagedShadow && pagedShadow.res.layout.fullMapCapacity >= wanted) return 0
  const refused =
    pagedShadowRefusal &&
    deviceWaiting(pagedShadowRefusal, refusalNow()) &&
    pagedShadowRefusal.wanted === wanted &&
    pagedShadowRefusal.sunMaps === sunMapsFor(list)
  if (refused) return 0
  const { layout } = rt
  const casters = rt.lights.rootWords
    ? 0
    : shadowRowBytes(layout.selectionRoots.length, shadowCasterCount(layout.clusters))
  return Math.max(0, pagedShadowSetBytes(rt, device, list) - shadowHeldBytes(rt)) + casters
}

/** The masks a frame of the targets in place projects into (`ensureMasks`), made once they are (`grantTargets`): at
 *  their size, a layer a sun and a texel a pixel for the local lights, in the room their funding kept for it
 *  (`pagedShadowAskedBytes`) — never left to a later allocation of the frame that could take it. Funded and
 *  made by the same lights. Tentative: refused, the plan asks it again (`reserveProjection`). */
export function makePagedShadowMask(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { pagedShadow } = rt.lights,
    casting = shadowedLights(rt)
  if (!pagedShadow || !casting) return
  const [width, height] = sharedMaskSize(rt, ...rt.gpu.allocatedSize)
  try {
    ledgerTentative(device, () =>
      ensureMasks(device, pagedShadow, width, height, maskNeedsFor(rt, frameLights(rt, 'reserve'))),
    )
  } catch {
    // The room went elsewhere since the funding: the plan's own check says so, once.
  }
}
