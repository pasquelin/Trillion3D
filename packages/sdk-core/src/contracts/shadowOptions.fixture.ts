// The sun's shadow settings a quality preset resolves to and the shadow settings at their defaults,
// which the tests of `shadowOptions.ts`, `shadowMapRows.test.ts` and `sunShadowOptions.ts` read.
import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { resolveSettings } from './settingRules.ts'
import { SHADOW_RULES } from './shadowOptions.ts'

/** The sun's shadow settings a quality preset resolves to: the shadows group's level over the
 *  defaults. */
export const presetShadows = (level: 'smooth' | 'balanced' | 'fine' | 'max') =>
  resolveSettings(SHADOW_RULES, QUALITY_LEVELS.shadows[level] as never)

/** The shadow maps' own settings at their defaults, the reference's fourth row. */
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
  ...{ shadowRayCountLocal: 0, shadowSamplesPerRayLocal: 4, shadowMaxPhysicalPages: 4096 },
  ...{ shadowDistantLightMode: 1, shadowMaxDistantUpdatePerFrame: 1 },
  ...{ shadowVirtualEnable: true },
  ...{ shadowCsmMaxCascades: 10 },
  ...{ shadowCsmTransitionScale: 1 },
  ...{ shadowMaxCsmResolution: 2048 },
  ...{ shadowCsmDepthBias: 10 },
  ...{ shadowCsmSlopeScaleDepthBias: 3 },
  ...{ shadowCsmReceiverBias: 0.9 },
  ...{ shadowCsmSplitPenumbraScale: 0.5 },
  ...{ shadowTransitionScale: 60 },
  ...{ shadowPointLightDepthBias: 0.02 },
  ...{ shadowPointLightSlopeScaleDepthBias: 3 },
  ...{ shadowSpotLightDepthBias: 3 },
  ...{ shadowSpotLightSlopeScaleDepthBias: 3 },
  ...{ shadowSpotLightTransitionScale: 60 },
  ...{ shadowMaxSlopeScaleDepthBias: 1 },
  ...{ shadowCacheWholeScene: true, shadowMaxPointCacheUpdatesPerFrame: -1 },
  ...{ shadowMaxSpotCacheUpdatesPerFrame: -1, shadowWholeSceneCacheMb: 150 },
  ...{
    shadowCachedCastFromMovable: true,
    shadowCsmCaching: false,
    shadowShowClipmapStats: -1,
    shadowShowStats: '',
  },
  ...{
    shadowVisualizeLayout: 0,
    shadowVisualizeCachedPagesOnly: false,
    shadowVisualizeLightName: '',
    shadowVisualizeOverdrawScale: 15,
  },
  ...{ shadowCsmScrollingOverlapAreaThrottle: 0.75, shadowMaxCsmScrollingStaticSubjects: 5 },
  ...{ shadowSpotLightReceiverBias: 0.5 },
  ...{ shadowPointLightShadows: true, shadowPointLightCubemaps: true },
  ...{ shadowResolutionScaleZeroDisables: true, shadowMaxResolution: 2048 },
  ...{ shadowFadeResolution: 64, shadowMinResolution: 32, shadowFadeExponent: 0.25 },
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
  ...{ shadowCache: true, shadowCacheAllocateViaLru: true, shadowCacheWpoPrimitives: false },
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
  shadowDynamicResolutionPerVsmBiasHistoryWeight: 0.9,
  ...{ shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional: 99999 },
  ...{ shadowDynamicResolutionMaxComputeResolutionLodBiasLocal: 99999 },
  ...{ shadowSmrtMaxRayAngleFromLight: 0.03, shadowSmrtExtrapolateMaxSlopeLocal: 0.05 },
  ...{ shadowSmrtExtrapolateMaxSlopeDirectional: 5, shadowSmrtTexelDitherScaleLocal: 2 },
  ...{ shadowSmrtTexelDitherScaleDirectional: 2, shadowSmrtMaxSlopeBiasLocal: 50 },
  shadowSmrtRayLengthScaleDirectional: 1.5,
  shadowDenoise: true,
  shadowDenoiseIterations: 2,
  shadowDenoiseIterationsDirectional: 1,
  translucentRectLights: false,
  ...{ lightMinScreenRadius: 0.03, lightMaxDrawDistanceScale: 1 },
  lightDrawRangeFollowsFieldOfView: true,
}

/** The view's far-shadow settings at their defaults. */
export const SUN_SHADOW_DEFAULTS = {
  ...{ shadowMaxFarCascades: 10, shadowFarDistanceOverride: 0, distanceFieldDistanceScale: 1 },
  ...{ distanceFieldShadowQuality: 3, distanceFieldShadowing: true },
  ...{ distanceFieldShadowTileSize: 2, distanceFieldShadowTwoSidedBias: 1 },
  ...{ distanceFieldShadowObjectsPerTile: 128, distanceFieldShadowCompactTiles: true },
  distanceFieldShadowSnapResolution: 2048,
  ...{ distanceFieldShadowFullResolution: false, distanceFieldFarTransitionScale: 1 },
}

/** The view's contact shadow settings at their defaults: on, no override of the lights' own. */
export const CONTACT_SHADOW_DEFAULTS = {
  ...{ contactShadows: true, contactShadowOverrideLength: -1 },
  ...{ contactShadowOverrideLengthInWorldSpace: false, contactShadowOverrideCastingIntensity: -1 },
  contactShadowOverrideNonCastingIntensity: -1,
  ...{
    contactShadowMethod: 0,
    contactShadowBendSurfaceThickness: 0.005,
    contactShadowBendMaxLights: 8,
    contactShadowIntensityMode: 0,
  },
  ...{ contactShadowIntensityFadeStart: 1600, contactShadowIntensityFadeLength: 800 },
}

/** The view's capsule shadow settings at their defaults. */
export const CAPSULE_SHADOW_DEFAULTS = {
  ...{ capsuleShadows: true, capsuleDirectShadows: true, capsuleIndirectShadows: true },
  ...{ capsuleShadowsFullResolution: false, capsuleMaxDirectOcclusionDistance: 4 },
  ...{ capsuleMaxIndirectOcclusionDistance: 2, capsuleShadowFadeAngleFromVertical: Math.PI / 3 },
  ...{ capsuleIndirectConeAngle: Math.PI / 8, capsuleSkyAngleScale: 0.6, capsuleMinSkyAngle: 15 },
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
