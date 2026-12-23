// What the paged shadow maps ask of the GPU budget before the frame makes them: their mask with
// the frame targets, the set the first lit frame draws, reserved before the pools grant themselves.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  castingCount,
  fullMapsFor,
  maskNeedsFor,
  pagedShadowSunsRayless,
  sunMapsFor,
  writeDenoiseIterations,
} from './pagedShadowLightMaps.ts'
import {
  ensureMasks,
  masksGrowth,
  sharedMaskSize,
  type PagedShadowMaskNeeds,
} from './pagedShadowMask.ts'
import { denoiseGrowth, type DenoiseKinds } from '../denoise/denoiseHeld.ts'
import type { PagedShadowFrameLight } from '../../../../modules/shadows/engine.ts'
import { pagedMapShadowed } from '../seenLights.ts'
import { onePassMaskFormat } from '../projection/maskFormat.ts'
import { planMapSettings } from './pagedShadowMapSettings.ts'
import { ledgerTentative } from '../../../../gpu/core/deviceLedger.ts'
import { deviceWaiting, refusalNow } from '../../../../gpu/core/refusal.ts'
import { pagedShadowSetBytes } from './pagedShadowBeside.ts'
import { shadowHeldBytes } from './pagedShadowStats.ts'
import { shadowRowBytes } from '../../casters/rowBuffers.ts'
import { pagedShadowCasterRoom } from '../../casters/casterRoom.ts'
import { castingLights, frameLights, sunSourceRadius } from './pagedShadowCastingLights.ts'

/** Lights the frame shadows (`castingCount`), seen from the last image (`frameLights`): what its
 *  mask is funded and made for. None while the store is unlit. */
const shadowedLights = (rt: WebgpuPagesRuntime) =>
  castingLights(rt) && castingCount(frameLights(rt, 'reserve'))

/** The masks the frame's denoise filters (`denoisedMasks`), written in place at each funding, and their passes. */
const denoised: DenoiseKinds = {
  suns: undefined,
  sunLayers: 0,
  locals: undefined,
  penumbra: false,
}
const passes = { suns: 0, locals: 0 }

/** Whether the light of `entry` is a shadowed sun with a disk (`sunSourceRadius`), whose disk is read where
 *  the suns trace no ray (`sunPenumbraOf`). */
const sunWithDisk = (entry: PagedShadowFrameLight) =>
  pagedMapShadowed(entry) && entry.light.kind === 'directional' && sunSourceRadius(entry.light) > 0

/**
 * The masks the frame's denoise filters for `lights`, their masks made for `needs`, as the image decides them
 * (`denoiseIterationsOf`, `sunPenumbraOf`): the suns' where they take passes, a layer a sun, and the tiles of their
 * penumbra where they trace no ray, are virtual maps and one has a disk; the local lights' where they take passes and one
 * casts — their packed mask on the one-pass path, each one's layer on the per-light path.
 */
function denoisedMasks(
  rt: WebgpuPagesRuntime,
  lights: readonly PagedShadowFrameLight[],
  needs: PagedShadowMaskNeeds,
) {
  const { shadows } = planMapSettings(rt)
  writeDenoiseIterations(shadows, passes)
  denoised.penumbra =
    pagedShadowSunsRayless(shadows) && shadows.shadowVirtualEnable && lights.some(sunWithDisk)
  denoised.suns = needs.suns && passes.suns ? 'sun' : undefined
  denoised.sunLayers = needs.suns
  denoised.locals =
    !passes.locals || !needs.perLightLayers
      ? undefined
      : needs.onePass
        ? onePassMaskFormat(needs.localLights)
        : 'light'
  return denoised
}

/**
 * WHAT THE PAGED SHADOW MAPS ASK OF THE GPU BUDGET beside what they hold (`shadowHeldBytes`), at
 * a frame of `width` × `height`: their mask, made at that frame's size — a frame target, sized by
 * the frame —, or its growth to it, and what the mask's denoise makes at that size beyond what it
 * holds (`denoiseGrowth`: its ring, its images and its tile lists over the mask, which every
 * view's rect lies within — its first filter's too, before any set holds it), funded with the
 * frame targets before the geometry and texture pools (`fundFrameTargets`), the shadows first as
 * the budget's split declares (`splitMemoryBudget`). The set itself is drawn within the room at
 * the first lit frame (`pagedShadowReserveBytes`) and grows back within it (`pagedShadowRegrow.ts`); the lists
 * grow within it too.
 * While no light casts, nothing.
 */
export function pagedShadowAskedBytes(rt: WebgpuPagesRuntime, width: number, height: number) {
  const { pagedShadow } = rt.lights,
    device = rt.gpu.device
  if (!device || !shadowedLights(rt)) return 0
  const mask = sharedMaskSize(rt, width, height),
    maskWidth = mask[0],
    maskHeight = mask[1]
  const lights = frameLights(rt, 'reserve'),
    needs = maskNeedsFor(rt, lights)
  const kinds = denoisedMasks(rt, lights, needs)
  return (
    masksGrowth(pagedShadow, maskWidth, maskHeight, needs) +
    denoiseGrowth(pagedShadow, device.limits, kinds, maskWidth, maskHeight)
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
    : shadowRowBytes(layout.selectionRoots.length, pagedShadowCasterRoom(rt, device))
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
