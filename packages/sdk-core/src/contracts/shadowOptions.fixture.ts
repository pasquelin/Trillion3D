// The sun's shadow settings a quality preset resolves to and the shadow settings at their defaults,
// which the tests of `shadowOptions.ts`, `shadowMapRows.test.ts` and `sunShadowOptions.ts` read; a
// shadow setting's refusal and the shadow settings' meanings, which the shadows' tests check.
import assert from 'node:assert/strict'
import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { resolveSetting, resolveSettings } from './settingRules.ts'
import { SHADOW_RULES } from './shadowOptions.ts'

/** The sun's shadow settings a quality preset resolves to: the shadows group's level over the
 *  defaults. */
export const presetShadows = (level: 'smooth' | 'balanced' | 'fine' | 'max') =>
  resolveSettings(SHADOW_RULES, QUALITY_LEVELS.shadows[level] as never)

/** The shadow maps' own settings at their defaults, the fourth row. */
export const SHADOW_MAP_DEFAULTS = {
  ...{ shadowClipmapFirstLevel: 3, shadowClipmapLastLevel: 22 },
  ...{ shadowClipmapFirstCoarseLevel: 15, shadowClipmapLastCoarseLevel: 18 },
  ...{ shadowClipmapZRangeScale: 1000, shadowMarkCoarsePagesDirectional: 2 },
  shadowClipmapMinCameraViewportWidth: 0,
  ...{ shadowOrthoEstimateClipmapLevels: true, shadowOrthoClipmapLodBias: 0 },
  ...{ shadowOrthoProjectViewOrigin: true, shadowOrthoRayCastViewOrigin: true },
  ...{ shadowClipmapWpoDisableDistance: true, shadowClipmapWpoDisableDistanceLodBias: 3 },
  ...{ shadowClipmapWpoDisableDistanceInvalidateOnScaleChange: false },
  ...{ shadowClipmapCullDynamicTightly: true, shadowForceInvalidateDirectional: false },
  ...{ shadowPrefilteredDistant: false, shadowPrefilteredDistantHistoryBlendFactor: 0.87 },
  ...{ shadowMarkCoarsePagesLocal: 1, shadowResolutionLodBiasDirectional: -1.5 },
  ...{ shadowResolutionLodBiasDirectionalMoving: -1.5, shadowResolutionLodBiasLocal: -1 },
  ...{ shadowResolutionLodBiasLocalMoving: 1, shadowLightActiveFrameCount: 10 },
  ...{ shadowRayCountDirectional: 0, shadowSamplesPerRayDirectional: 4 },
  ...{ shadowRayCountLocal: 0, shadowSamplesPerRayLocal: 4, shadowMaxPoolPages: 4096 },
  ...{ shadowDistantLightMode: 1, shadowMaxDistantUpdatePerFrame: 1 },
  ...{ shadowVirtualEnable: true },
  ...{ shadowCascadeLimit: 10 },
  ...{ shadowCascadeBlendScale: 1 },
  ...{ shadowCascadeMaxResolution: 2048 },
  ...{ shadowCascadeDepthBias: 10 },
  ...{ shadowCascadeSlopeBias: 3 },
  ...{ shadowCascadeReceiverBias: 0.9 },
  ...{ shadowCascadeSplitSoftness: 0.5 },
  ...{ shadowBlendScale: 60 },
  ...{ shadowPointDepthOffset: 0.02 },
  ...{ shadowPointSlopeOffset: 3 },
  ...{ shadowSpotDepthOffset: 3 },
  ...{ shadowSpotLightSlopeScaleDepthBias: 3 },
  ...{ shadowSpotBlendScale: 60 },
  ...{ shadowSlopeBiasCap: 1 },
  ...{ shadowCacheWholeScene: true, shadowMaxPointCacheUpdatesPerFrame: -1 },
  ...{ shadowMaxSpotCacheUpdatesPerFrame: -1, shadowWholeSceneCacheMb: 150 },
  ...{
    shadowCachedCastFromMovable: true,
    shadowCascadeCaching: false,
    shadowShowClipmapStats: -1,
    shadowShowStats: '',
  },
  ...{
    shadowVisualizeLayout: 0,
    shadowVisualizeCachedPagesOnly: false,
    shadowVisualizeLightName: '',
    shadowVisualizeOverdrawScale: 15,
  },
  ...{ shadowCascadeScrollOverlapLimit: 0.75, shadowMaxCsmScrollingStaticSubjects: 5 },
  ...{ shadowSpotReceiverOffset: 0.5 },
  ...{ shadowPointLightShadows: true, shadowPointLightCubemaps: true },
  ...{ shadowResolutionScaleZeroDisables: true, shadowMaxResolution: 2048 },
  ...{ shadowFadeStartSize: 64, shadowMinResolution: 32, shadowFadeCurve: 0.25 },
  ...{ shadowFadeUsesResolutionScale: true, shadowTexelsPerPixelPoint: 1.27324 },
  ...{ shadowTexelsPerPixelSpot: 2.54648, shadowTexelsPerPixelRect: 1.27324 },
  ...{ shadowQuality: 5, shadowTranslucentQuality: 0, shadowTranslucentLocalLights: false },
  ...{ shadowCoarsePagePixelThresholdStatic: 1, shadowCoarsePagePixelThresholdDynamicClusters: 4 },
  shadowCoarsePagesIncludeNonClusterCasters: true,
  ...{ shadowPageDilationBorderSizeDirectional: 0.05, shadowPageDilationBorderSizeLocal: 0.05 },
  ...{
    shadowCullBackfacingPixels: true,
    shadowMarkPagesUseFroxels: false,
    shadowMarkPixelPages: true,
    shadowPageMarkingPixelStrideX: 2,
    shadowMarkPixelPagesMipModeLocal: 0,
  },
  ...{ shadowPageMarkingPixelStrideY: 2, shadowNormalBias: 0.5, shadowScreenRayLength: 0.015 },
  shadowRasterIndirectionMultiplier: 1.5,
  shadowAccumulateStats: 0,
  shadowFirstPersonSelfShadow: false,
  shadowFirstPersonSelfShadowLightTypes: 0,
  shadowFirstPersonSelfShadowDownsampleCheckerboardMode: 0,
  shadowFirstPersonSelfShadowMaxTraceDistance: 1,
  shadowFirstPersonSelfShadowMaxHzbTraceIterations: 512,
  shadowFirstPersonSelfShadowRelativeDepthThickness: 0.2,
  shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy: 0,
  shadowFirstPersonSelfShadowBilateralFilterDepthThreshold: 1,
  shadowFirstPersonSelfShadowRawFullResolution: false,
  ...{ shadowCacheInvalidateUseHzb: true, shadowDeferredInvalidationBudget: -1 },
  ...{
    shadowCache: true,
    shadowCacheAllocateViaLru: true,
    shadowCacheMovedVertexPrimitives: false,
  },
  shadowForceInvalidateLocal: 0,
  ...{ shadowForceFullPageClears: false, shadowUseReceiverMaskDirectional: true },
  ...{ shadowCacheDebugSkipDynamicPageInvalidation: false, shadowDynamicDeallocationMode: 0 },
  shadowUseReceiverMaskLocal: false,
  shadowFirstPersonClipmap: true,
  shadowFirstPersonClipmapFirstLevel: 8,
  shadowFirstPersonClipmapLastLevel: 18,
  shadowFirstPersonPixelRequestBias: 2,
  shadowFirstPersonRequestMinLevelClamp: 8,
  shadowSubsurfaceMinSourceAngle: 5,
  shadowOnePassProjection: true,
  clusteredDeferredShading: false,
  shadowForcePerLightMaskClear: false,
  shadowOnePassProjectionMaxLightsPerPixel: 16,
  shadowAllowScreenOverflowMessages: true,
  shadowMaxDofResolutionBias: 1,
  shadowInvalidateOnLodDelta: false,
  ...{ shadowCacheFramesStaticThreshold: 100, shadowCacheMaxPageAgeSinceLastRequest: 1000 },
  ...{ shadowCacheMaxLightAgeSinceLastRequest: 10, shadowDynamicResolutionMaxResolutionLodBias: 2 },
  ...{ shadowDynamicResolutionMaxPagePoolLoadFactor: 0.85 },
  ...{ shadowDynamicResolutionTimeBudgetMs: 0, shadowDynamicResolutionLoadBudget: 0 },
  shadowDynamicResolutionPerPagedShadowBiasHistoryWeight: 0.9,
  ...{ shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional: 99999 },
  ...{ shadowDynamicResolutionMaxComputeResolutionLodBiasLocal: 99999 },
  ...{ shadowMarchMaxRayAngleFromLight: 0.03, shadowMarchExtrapolateMaxSlopeLocal: 0.05 },
  ...{ shadowMarchExtrapolateMaxSlopeDirectional: 5, shadowMarchTexelDitherScaleLocal: 2 },
  ...{ shadowMarchTexelDitherScaleDirectional: 2, shadowMarchMaxSlopeBiasLocal: 50 },
  shadowMarchRayLengthScaleDirectional: 1.5,
  shadowDenoise: true,
  shadowDenoiseIterations: 2,
  shadowDenoiseIterationsDirectional: 1,
  translucentRectLights: false,
  ...{ lightMinScreenRadius: 0.03, lightCutoffDistanceScale: 1 },
  lightDrawRangeFollowsFieldOfView: true,
}

/** The view's far-shadow settings at their defaults. */
export const SUN_SHADOW_DEFAULTS = {
  ...{ distanceFieldDistanceScale: 1 },
  ...{ fieldShadowQuality: 3, fieldShadowing: true },
  ...{ fieldShadowTileSize: 2, fieldShadowTwoSidedBias: 1 },
  ...{ fieldShadowObjectsPerTile: 128, fieldShadowCompactTiles: true },
  fieldShadowSnapResolution: 2048,
  ...{ fieldShadowFullResolution: false, distanceFieldFarTransitionScale: 1 },
}

/** The view's contact shadow settings at their defaults: on, no override of the lights' own. */
export const CONTACT_SHADOW_DEFAULTS = {
  ...{ contactShadows: true, contactShadowOverrideLength: -1 },
  ...{ contactShadowOverrideLengthInWorldSpace: false, contactShadowOverrideCastingIntensity: -1 },
  contactShadowOverrideNonCastingIntensity: -1,
  ...{
    contactShadowMethod: 0,
    contactShadowSurfaceThickness: 0.005,
    contactShadowMaxLights: 8,
    contactShadowIntensityMode: 0,
  },
  ...{ contactShadowIntensityFadeStart: 1600, contactShadowIntensityFadeLength: 800 },
}

/** The view's body shadow settings at their defaults. */
export const BODY_SHADOW_DEFAULTS = {
  ...{ bodyShadows: true, bodyDirectShadows: true, bodyIndirectShadows: true },
  ...{ bodyShadowsFullResolution: false, bodyMaxDirectOcclusionDistance: 4 },
  ...{ bodyMaxIndirectOcclusionDistance: 2, bodyShadowFadeAngleFromVertical: Math.PI / 3 },
  ...{ bodyIndirectConeAngle: Math.PI / 8, bodySkyAngleScale: 0.6, bodyMinSkyAngle: 15 },
  capsuleIndirectSelfShadowingIntensity: 0.8,
  translucentObjectShadows: false,
}

/** The view's ray-traced shadow settings at their defaults. */
export const RAY_TRACED_SHADOW_DEFAULTS = {
  ...{ rayTracedShadows: false, rayTracedShadowsDirectionalLights: true },
  ...{ rayTracedShadowsPointLights: true, rayTracedShadowsSpotLights: true },
  ...{ rayTracedShadowsRectLights: true, rayTracedShadowsSamplesPerPixel: -1 },
  ...{ rayTracedShadowsNormalBias: 0.1, rayTracedShadowsAvoidSelfIntersectionTraceDistance: 1 },
  ...{ rayTracedShadowsTwoSidedGeometry: true, rayTracedShadowsAcceptFirstHit: true },
  ...{ rayTracedShadowsLODTransitionStart: 4000, rayTracedShadowsLODTransitionEnd: 5000 },
  ...{ rayTracedShadowsDirectionalLightTraceDistance: 10000, rayTracedShadowsDenoiser: true },
  ...{
    rayTracedShadowsDenoiserReconstructionSamples: 8,
    rayTracedShadowsDenoiserPreConvolution: 1,
  },
  ...{ rayTracedShadowsDenoiserTemporalAccumulation: true },
  rayTracedShadowsDenoiserHistoryConvolutionSamples: 1,
}

/** The view's ray-traced sky light settings at their defaults. */
export const RAY_TRACED_SKY_LIGHT_DEFAULTS = {
  ...{ rayTracedSkyLight: false, rayTracedSkyLightAllowed: true },
  ...{ rayTracedSkyLightSamplesPerPixel: -1, rayTracedSkyLightMaxRayDistance: 1.0e7 },
  ...{ rayTracedSkyLightMaxShadowThickness: 1.0e3, rayTracedSkyLightDenoiser: true },
  ...{
    rayTracedSkyLightDenoiserReconstructionSamples: 16,
    rayTracedSkyLightDenoiserPreConvolution: 1,
  },
  ...{
    rayTracedSkyLightDenoiserHistoryConvolutionSamples: 1,
    rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor: 3,
  },
  ...{
    rayTracedSkyLightDenoiserTemporalAccumulation: true,
    rayTracedSkyLightTwoSidedGeometry: true,
  },
  ...{ rayTracedSkyLightMaterials: true, rayTracedSkyLightDecoupleSampleGeneration: true },
  ...{ rayTracedSkyLightHairVoxel: true, rayTracedSkyLightHairOcclusionThreshold: 1 },
  ...{ rayTracedSkyLightScreenPercentage: 100 },
}

/** Asserts that the shadow setting `field` refuses `value`, saying so in `words`. */
export const refuses = (field: keyof typeof SHADOW_RULES, value: unknown, words: RegExp) =>
  assert.throws(() => resolveSetting(SHADOW_RULES[field], value as never), words, field)

/** Asserts that each of `fields` says what it means in `meanings`, in more than twenty letters,
 *  citing no source. */
export function assertMeanings(
  meanings: Readonly<Record<string, string>>,
  fields: Iterable<string>,
) {
  for (const field of fields) {
    assert.ok(meanings[field].length > 20, field)
    assert.doesNotMatch(meanings[field], /reference/i, field)
  }
}
