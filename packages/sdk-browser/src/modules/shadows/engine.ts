/**
 * The shadows' door to the renderer: what the rest of the engine reads of the shadows' module — the
 * types of what the lighting, the frame, the blends, the debug views and the other modules hold for
 * it: the shadow maps' state and plan, their pool's parts (the page management, the occlusion, the
 * raster, the throttle, the descent, the invalidation, the projection's stores), the per-light and
 * the strands' masks, the per-object shadows' frame and casters, the first-person shadow's window,
 * the capsule shadows' sources. What the lighting reads whatever the shadows do is no part of the
 * module (`lighting/shadows/`, `lighting/capsuleShadows/`, `lighting/contactShadow/`). Tests read
 * the rest through the kit (`./kit.fixture.ts`, and `./vsm/kit.fixture.ts` for the fixtures that
 * hold a device).
 */
export type { CapsuleSources } from './capsuleShadows/frame.ts'
export type { SelfShadowRect } from './firstPerson/selfShadowWindow.ts'
export type { TranslucentCaster } from './perObject/objectShadowFeed.ts'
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
