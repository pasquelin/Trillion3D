/**
 * The shadows' door to the renderer: what a frame reads of the shadows while their code may be absent
 * — their row of the pass slots (`SHADOWS_SLOT`), the fetch of their code as a preparation starts
 * (`shadowsAhead`), the preparation's wait for it before the maps' pipelines (`shadowsArriving`,
 * `prepareReserveShadowPipelines`) and the code once its family arrived
 * (`shadowsCode`), which the lights' encode, the pre-light step, the occlusion, the contact shadows,
 * the transparents, the frame's end and its submission call where they called it before it moved,
 * nothing while it is absent — and the types of what the lighting, the frame, the blends, the debug
 * views and the other modules hold for it: the shadow maps' state and plan, their pool's parts (the
 * page management, the occlusion, the raster, the throttle, the descent, the invalidation, the
 * projection's stores), the per-light and the strands' masks, the per-object shadows' frame, the
 * first-person shadow's window, the capsule shadows' sources, the contact shadows'
 * settings. Their code is the `shadows` family's (`./shadowsCode.ts`). What the lighting reads
 * whatever the shadows do is no part of the module (`lighting/shadows/`, `lighting/capsuleShadows/`,
 * `lighting/contactShadow/`). Tests read the rest through the kit (`./kit.fixture.ts`, and
 * `./vsm/kit.fixture.ts` for the fixtures that hold a device).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { shadowsAsked } from '../../lighting/shadows/vsm/frame/vsmGates.ts'
import { families, familiesArriving } from '../../session/host/families.ts'
import { isCancelled } from '../../session/engine/common.ts'

export type { CapsuleSources } from './capsuleShadows/frame.ts'
export type { ForwardFieldSun } from './classic/fieldShadow/fieldShadowWater.ts'
export type { BendSettings } from './contactShadow/bendPass.ts'
export type { SelfShadowRect } from './firstPerson/selfShadowWindow.ts'
export type { ObjectShadowFrame } from './perObject/objectShadowFrame.ts'
export type { ObjectShadowProjection } from './perObject/objectShadowSetup.ts'
export type { VsmCacheManager } from './vsm/cacheManager.ts'
export type { DenoiseKind } from './vsm/denoise/denoiseWgsl.ts'
export type { EngineVsm } from './vsm/frame/engineVsm.ts'
export type { VsmRefusal } from './vsm/frame/vsmGrant.ts'
export type { VsmFrameLight, VsmFramePlan, VsmLightAllocation } from './vsm/frameSetup.ts'
export type { VsmCastState } from './vsm/invalidation/castStale.ts'
export type { VsmLightCache } from './vsm/lightCache.ts'
export type { VsmMarkingFrontSamples, VsmMarkingSamples } from './vsm/markingPass.ts'
export type { VsmOcclusionContext } from './vsm/occlusion/occlusionPass.ts'
export type { VsmOverflowLog } from './vsm/overflowLog.ts'
export type { VsmPageManagementContext } from './vsm/pageManagementPass.ts'
export type { HairProjectionHeld, VsmHairMasks } from './vsm/projection/hairProjectionPass.ts'
export type { PerLightLights } from './vsm/projection/perLightPass.ts'
export type {
  VsmPerLightState,
  VsmProjectionState,
  VsmWaterProjectionState,
} from './vsm/projection/projectionStore.ts'
export type { VsmWaterSunSource } from './vsm/projection/waterSunProjection.ts'
export type { VsmRenderStats } from './vsm/render/renderPass.ts'
export type { VsmRenderContext } from './vsm/render/renderPipes.ts'
export type { VsmThrottleState } from './vsm/throttle.ts'
export type { VsmDescent } from './vsm/traversal/traversalPass.ts'

/** The shadows' code once its family arrived, none before: read by what the family holds, never by
 *  an ask — a read starts no fetch. Allocation-free. */
export const shadowsCode = () => families.shadows.held()

/** The shadows' code, once it arrived. */
export type ShadowsCode = NonNullable<ReturnType<typeof shadowsCode>>

/** The shadows' code fetched as the preparation of the session `rt` starts, where its view may draw
 *  a shadow (`shadowsAsked`: the module runs, `shadowQuality` above 0, a lit view): the code is on its way before the step that makes the maps' pipelines
 *  (`prepareShadowPipelines`), which finds it there as it found the maps before they moved. Nothing
 *  awaited. */
export function shadowsAhead(rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>) {
  if (shadowsAsked(rt)) families.shadows.get()
}

/** The shadows' code awaited by the preparation of `rt` where its view may draw a shadow
 *  (`shadowsAsked`), before the
 *  step that makes the maps' pipelines (`prepareShadowPipelines`): on its way since the preparation
 *  started (`shadowsAhead`); a code refused leaves the frames shadowless. */
export async function shadowsArriving(rt: Pick<WebgpuPagesRuntime, 'context' | 'run' | 'signal'>) {
  if (shadowsAsked(rt))
    await familiesArriving(['shadows'], { signal: rt.signal })?.catch(() => undefined)
}

/** The maps' pipelines for a scene with no casting light yet (`prepareReserveVsmPipelines`), asked
 *  among the global passes: at once where the code is held, as before it moved; else once it arrived,
 *  none while it is absent nor for a session closed meanwhile. */
export function prepareReserveShadowPipelines(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const code = shadowsCode()
  if (code) return code.prepareReserveVsmPipelines(rt, device)
  // A session closed while it waited compiles nothing more.
  return shadowsArriving(rt).then(() =>
    isCancelled(rt.signal)
      ? undefined
      : Promise.allSettled(shadowsCode()?.prepareReserveVsmPipelines(rt, device) ?? []),
  )
}

/** The shadows' row of the pass slots: at no point of the frame — their code is called by the
 *  lights' encode, the pre-light step, the occlusion, the contact shadows, the transparents and the
 *  frame's end where the renderer called it (`shadowsCode`) —, wanted where the view may draw a
 *  shadow (`shadowsAsked`: the module runs, `shadowQuality` above 0, a lit view), a SUPERSET of what
 *  the code draws — a raw view plans no map —: off, or while the session waits for the maps' programs (`shadowsOn`), the code plans no
 *  map, draws none and leaves the lights unshadowed, which a frame does without it
 *  (`shadowlessLights`). Its code's ask makes the maps' programs of a session that wants them after
 *  its first image (`PassSlotCode.ask`); a view parked or disposed gives back its share
 *  (`PassSlotCode.releaseView`); the module's stop gives back all the session holds of it
 *  (`PassSlotCode.release`). No lit resource, switch nor metric. Wanted only where the device made
 *  the shadow raster's page group the maps draw through (`WebgpuLightState.pageLayout`, the
 *  preparation's direct lights): one that refused it draws no map, so after the preparation nothing
 *  of the code is fetched nor asked for it. The preparation's fetch ahead (`shadowsAhead`) starts
 *  before that group is made, and reads the word alone. */
export const SHADOWS_SLOT: PassSlot = {
  family: 'shadows',
  points: [],
  wanted: (rt) => shadowsAsked(rt) && !!rt.lights.pageLayout,
}
