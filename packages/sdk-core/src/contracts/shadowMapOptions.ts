import {
  ANY_NUMBER,
  INT32_RANGE,
  atOpen,
  countSetting as count,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  textSetting as text,
} from './settingRules.ts'

/** The most rays a light traces. */
export const SHADOW_RAY_COUNT_MAX = 16

/** The rays a trace that nothing averages takes (`vsmEffectiveRays`): a frame with no temporal accumulation (a still capture, antialiasing that is not temporal) or a
 *  translucent fragment's own trace, which no mask denoise filters, where one ray (`shadowRayCountDirectional`, `shadowRayCountLocal`) would leave binary noise or a frozen
 *  pattern. A light of no ray (0, the default) keeps its filtered read, which holds no noise. */
export const VSM_UNFILTERED_RAYS = 8

/** The clipmaps, the coarse pages, the marking of pages and the first person clipmap. */
const CLIPMAP_AND_MARKING_RULES = /* @__PURE__ */ (() =>
  [
    // 3, finer than the reference's 6: its 1.28 m level steps a millimetre part's shadow over a pixel's width near the eye (declared).
    integer('shadowClipmapFirstLevel', 3, [0, 30]),
    integer('shadowClipmapLastLevel', 22, [0, 30]),
    flag('shadowFirstPersonClipmap', true),
    integer('shadowFirstPersonClipmapFirstLevel', 8, [0, 30]),
    integer('shadowFirstPersonClipmapLastLevel', 18, [0, 30]),
    number('shadowFirstPersonPixelRequestBias', 2, [-16, 16]),
    integer('shadowFirstPersonRequestMinLevelClamp', 8, [0, 30]),
    flag('shadowFirstPersonSelfShadow', false),
    integer('shadowFirstPersonSelfShadowLightTypes', 0, [0, 2]),
    integer('shadowFirstPersonSelfShadowDownsampleCheckerboardMode', 0, [0, 2]),
    nonNegative('shadowFirstPersonSelfShadowMaxTraceDistance', 1),
    integer('shadowFirstPersonSelfShadowMaxHzbTraceIterations', 512, [1, 4096]),
    positive('shadowFirstPersonSelfShadowRelativeDepthThickness', 0.2),
    count('shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy', 0, 0),
    positive('shadowFirstPersonSelfShadowBilateralFilterDepthThreshold', 1),
    flag('shadowFirstPersonSelfShadowRawFullResolution', false),
    integer('shadowClipmapFirstCoarseLevel', 15, [0, 30]),
    integer('shadowClipmapLastCoarseLevel', 18, [0, 30]),
    integer('shadowClipmapMinCameraViewportWidth', 0, [0, 16384]),
    flag('shadowOrthoEstimateClipmapLevels', true),
    integer('shadowOrthoClipmapLodBias', 0, [-30, 30]),
    flag('shadowOrthoProjectViewOrigin', true),
    flag('shadowOrthoRayCastViewOrigin', true),
    positive('shadowClipmapZRangeScale', 1000),
    flag('shadowClipmapWpoDisableDistance', true),
    integer('shadowClipmapWpoDisableDistanceLodBias', 3, [0, 30]),
    flag('shadowClipmapWpoDisableDistanceInvalidateOnScaleChange', false),
    flag('shadowClipmapCullDynamicTightly', true),
    flag('shadowForceInvalidateDirectional', false),
    flag('shadowPrefilteredDistant', false),
    number('shadowPrefilteredDistantHistoryBlendFactor', 0.87, [0, 1]),
    flag('shadowUseReceiverMaskDirectional', true),
    flag('shadowUseReceiverMaskLocal', false),
    integer('shadowMarkCoarsePagesDirectional', 2, [0, 2]),
    integer('shadowMarkCoarsePagesLocal', 1, [0, 2]),
    nonNegative('shadowCoarsePagePixelThresholdStatic', 1),
    nonNegative('shadowCoarsePagePixelThresholdDynamicClusters', 4),
    flag('shadowCoarsePagesIncludeNonClusterCasters', true),
    integer('shadowMarkPixelPagesMipModeLocal', 0, [0, 2]),
    nonNegative('shadowPageDilationBorderSizeDirectional', 0.05),
    nonNegative('shadowPageDilationBorderSizeLocal', 0.05),
    flag('shadowMarkPixelPages', true),
    flag('shadowMarkPagesUseFroxels', false),
    flag('shadowCullBackfacingPixels', true),
    integer('shadowPageMarkingPixelStrideX', 2, [1, 128]),
    integer('shadowPageMarkingPixelStrideY', 2, [1, 128]),
  ] as const)()

/** The biases, the screen rays, the cache of the pages and the dynamic resolution. */
const BIAS_AND_CACHE_RULES = /* @__PURE__ */ (() =>
  [
    nonNegative('shadowRasterIndirectionMultiplier', 1.5),
    nonNegative('shadowNormalBias', 0.5),
    nonNegative('shadowMaxDofResolutionBias', 1),
    nonNegative('shadowScreenRayLength', 0.015),
    nonNegative('shadowSubsurfaceMinSourceAngle', 5),
    flag('shadowOnePassProjection', true),
    flag('clusteredDeferredShading', false),
    flag('shadowForcePerLightMaskClear', false),
    integer('shadowOnePassProjectionMaxLightsPerPixel', 16, [1, 32]),
    flag('shadowAllowScreenOverflowMessages', true),
    flag('shadowCache', true),
    integer('shadowAccumulateStats', 0, INT32_RANGE),
    flag('shadowCacheAllocateViaLru', true),
    flag('shadowCacheWpoPrimitives', false),
    integer('shadowForceInvalidateLocal', 0, [0, 2]),
    flag('shadowForceFullPageClears', false),
    flag('shadowCacheDebugSkipDynamicPageInvalidation', false),
    integer('shadowDynamicDeallocationMode', 0, [0, 2]),
    flag('shadowCacheInvalidateUseHzb', true),
    integer('shadowDeferredInvalidationBudget', -1, [-1, INT32_RANGE[1]]),
    flag('shadowInvalidateOnLodDelta', false),
    count('shadowCacheFramesStaticThreshold', 100, 0),
    count('shadowCacheMaxPageAgeSinceLastRequest', 1000, 0),
    count('shadowCacheMaxLightAgeSinceLastRequest', 10, 0),
    nonNegative('shadowDynamicResolutionMaxResolutionLodBias', 2),
    nonNegative('shadowDynamicResolutionMaxPagePoolLoadFactor', 0.85),
    nonNegative('shadowDynamicResolutionTimeBudgetMs', 0),
    nonNegative('shadowDynamicResolutionLoadBudget', 0),
    number('shadowDynamicResolutionPerVsmBiasHistoryWeight', 0.9, ANY_NUMBER),
    nonNegative('shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional', 99999),
    nonNegative('shadowDynamicResolutionMaxComputeResolutionLodBiasLocal', 99999),
  ] as const)()

/** The soft shadow rays, and the resolution biases. */
const FILTERING_AND_LOD_RULES = /* @__PURE__ */ (() =>
  [
    positive('shadowSmrtMaxRayAngleFromLight', 0.03),
    nonNegative('shadowSmrtExtrapolateMaxSlopeLocal', 0.05),
    nonNegative('shadowSmrtExtrapolateMaxSlopeDirectional', 5),
    nonNegative('shadowSmrtTexelDitherScaleLocal', 2),
    nonNegative('shadowSmrtTexelDitherScaleDirectional', 2),
    nonNegative('shadowSmrtMaxSlopeBiasLocal', 50),
    positive('shadowSmrtRayLengthScaleDirectional', 1.5),
    number('shadowResolutionLodBiasDirectional', -1.5, [-16, 16]),
    number('shadowResolutionLodBiasDirectionalMoving', -1.5, [-16, 16]),
    number('shadowResolutionLodBiasLocal', -1, [-16, 16]),
    number('shadowResolutionLodBiasLocalMoving', 1, [-16, 16]),
    count('shadowLightActiveFrameCount', 10, 1),
    flag('shadowDenoise', true),
    integer('shadowDenoiseIterations', 2, [0, 4]),
    integer('shadowDenoiseIterationsDirectional', 1, [0, 4]),
  ] as const)()

/** The rays of the soft shadows, the page pool, the distant lights, the resolutions and the translucent surfaces. */
const RAY_AND_RESOLUTION_RULES = /* @__PURE__ */ (() =>
  [
    integer('shadowRayCountDirectional', 0, [0, SHADOW_RAY_COUNT_MAX]),
    integer('shadowSamplesPerRayDirectional', 4, [0, 64]),
    integer('shadowRayCountLocal', 0, [0, SHADOW_RAY_COUNT_MAX]),
    integer('shadowSamplesPerRayLocal', 4, [0, 64]),
    count('shadowMaxPhysicalPages', 4096, 1),
    integer('shadowDistantLightMode', 1, [0, 2]),
    integer('shadowMaxDistantUpdatePerFrame', 1, [-1, INT32_RANGE[1]]),
    // Followed by the shadow maps at each image; the translucent programs read the shadows by the verdict of the open.
    atOpen(flag('shadowVirtualEnable', true), 'the translucent surfaces'),
    integer('shadowCsmMaxCascades', 10, [0, 10]),
    number('shadowCsmTransitionScale', 1, [0, 2]),
    integer('shadowMaxCsmResolution', 2048, [1, 8192]),
    nonNegative('shadowCsmDepthBias', 10),
    nonNegative('shadowCsmSlopeScaleDepthBias', 3),
    number('shadowCsmReceiverBias', 0.9, [0, 1]),
    nonNegative('shadowCsmSplitPenumbraScale', 0.5),
    nonNegative('shadowTransitionScale', 60),
    nonNegative('shadowPointLightDepthBias', 0.02),
    nonNegative('shadowPointLightSlopeScaleDepthBias', 3),
    nonNegative('shadowSpotLightDepthBias', 3),
    nonNegative('shadowSpotLightSlopeScaleDepthBias', 3),
    nonNegative('shadowMaxSlopeScaleDepthBias', 1),
    integer('shadowShowClipmapStats', -1, [-1, INT32_RANGE[1]]),
    text('shadowShowStats', ''),
    integer('shadowVisualizeLayout', 0, [0, 2]),
    flag('shadowVisualizeCachedPagesOnly', false),
    text('shadowVisualizeLightName', ''),
    number('shadowVisualizeOverdrawScale', 15, [0, 100]),
    flag('shadowCsmCaching', false),
    number('shadowCsmScrollingOverlapAreaThrottle', 0.75, [0, 1]),
    integer('shadowMaxCsmScrollingStaticSubjects', 5, [0, INT32_RANGE[1]]),
    flag('shadowCacheWholeScene', true),
    integer('shadowMaxPointCacheUpdatesPerFrame', -1, [-1, INT32_RANGE[1]]),
    integer('shadowMaxSpotCacheUpdatesPerFrame', -1, [-1, INT32_RANGE[1]]),
    count('shadowWholeSceneCacheMb', 150, 0),
    flag('shadowCachedCastFromMovable', true),
    nonNegative('shadowSpotLightTransitionScale', 60),
    number('shadowSpotLightReceiverBias', 0.5, [0, 1]),
    flag('shadowPointLightShadows', true),
    flag('shadowPointLightCubemaps', true),
    flag('shadowResolutionScaleZeroDisables', true),
    integer('shadowMaxResolution', 2048, [1, 8192]),
    count('shadowFadeResolution', 64, 0),
    count('shadowMinResolution', 32, 0),
    number('shadowFadeExponent', 0.25, ANY_NUMBER),
    flag('shadowFadeUsesResolutionScale', true),
    nonNegative('shadowTexelsPerPixelPoint', 1.27324),
    nonNegative('shadowTexelsPerPixelSpot', 2.54648),
    nonNegative('shadowTexelsPerPixelRect', 1.27324),
    integer('shadowQuality', 5, [0, 5]),
    atOpen(integer('shadowTranslucentQuality', 0, [0, 1])),
    atOpen(flag('shadowTranslucentLocalLights', false)),
    atOpen(flag('translucentRectLights', false)),
    nonNegative('lightMinScreenRadius', 0.03),
    nonNegative('lightMaxDrawDistanceScale', 1),
    flag('lightDrawRangeFollowsFieldOfView', true),
  ] as const)()

/**
 * THE SHADOW MAPS' OWN SETTINGS (`shadowOptions.ts` lists them with the sun's): each a setting with
 * the reference's number and the rows of its quality levels — `smooth` the first scalability level,
 * `balanced` the second, `fine` the third, `max` the fourth, which writes nothing (so `max` reads
 * every setting at its default), `cinematic` the fifth. Where the
 * reference's own default is another number than the fourth row's, the setting's default is the row's.
 *
 * | setting | default | smooth balanced fine cinematic |
 * |---|---|---|
 * | `shadowClipmapFirstLevel` | 3 | |
 * | `shadowClipmapLastLevel` | 22 | |
 * | `shadowClipmapFirstCoarseLevel` | 15 | |
 * | `shadowClipmapLastCoarseLevel` | 18 | |
 * | `shadowClipmapMinCameraViewportWidth` | 0 | |
 * | `shadowOrthoEstimateClipmapLevels` | true | |
 * | `shadowOrthoClipmapLodBias` | 0 | |
 * | `shadowOrthoProjectViewOrigin` | true | |
 * | `shadowOrthoRayCastViewOrigin` | true | |
 * | `shadowClipmapZRangeScale` | 1000 | |
 * | `shadowClipmapWpoDisableDistance` | true | |
 * | `shadowClipmapWpoDisableDistanceLodBias` | 3 | |
 * | `shadowClipmapWpoDisableDistanceInvalidateOnScaleChange` | false | |
 * | `shadowClipmapCullDynamicTightly` | true | |
 * | `shadowForceInvalidateDirectional` | false | |
 * | `shadowPrefilteredDistant` | false | |
 * | `shadowPrefilteredDistantHistoryBlendFactor` | 0.87 | |
 * | `shadowUseReceiverMaskDirectional` | true | |
 * | `shadowUseReceiverMaskLocal` | false | |
 * | `shadowFirstPersonClipmap` | true | |
 * | `shadowFirstPersonClipmapFirstLevel` | 8 | |
 * | `shadowFirstPersonClipmapLastLevel` | 18 | |
 * | `shadowFirstPersonPixelRequestBias` | 2 | |
 * | `shadowFirstPersonRequestMinLevelClamp` | 8 | |
 * | `shadowFirstPersonSelfShadow` | false | |
 * | `shadowFirstPersonSelfShadowLightTypes` | 0 | |
 * | `shadowFirstPersonSelfShadowDownsampleCheckerboardMode` | 0 | |
 * | `shadowFirstPersonSelfShadowMaxTraceDistance` | 1 | |
 * | `shadowFirstPersonSelfShadowMaxHzbTraceIterations` | 512 | |
 * | `shadowFirstPersonSelfShadowRelativeDepthThickness` | 0.2 | |
 * | `shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy` | 0 | |
 * | `shadowFirstPersonSelfShadowBilateralFilterDepthThreshold` | 1 | |
 * | `shadowFirstPersonSelfShadowRawFullResolution` | false | |
 * | `shadowMarkCoarsePagesDirectional` | 2 | |
 * | `shadowMarkCoarsePagesLocal` | 1 | 2 2 2 1 |
 * | `shadowCoarsePagePixelThresholdStatic` | 1 | |
 * | `shadowCoarsePagePixelThresholdDynamicClusters` | 4 | |
 * | `shadowCoarsePagesIncludeNonClusterCasters` | true | |
 * | `shadowMarkPixelPagesMipModeLocal` | 0 | |
 * | `shadowPageDilationBorderSizeDirectional` | 0.05 | |
 * | `shadowPageDilationBorderSizeLocal` | 0.05 | |
 * | `shadowMarkPixelPages` | true | |
 * | `shadowMarkPagesUseFroxels` | false | |
 * | `shadowCullBackfacingPixels` | true | |
 * | `shadowPageMarkingPixelStrideX` | 2 | |
 * | `shadowPageMarkingPixelStrideY` | 2 | |
 * | `shadowRasterIndirectionMultiplier` | 1.5 | |
 * | `shadowAccumulateStats` | 0 | |
 * | `shadowNormalBias` | 0.5 | |
 * | `shadowMaxDofResolutionBias` | 1 | |
 * | `shadowScreenRayLength` | 0.015 | |
 * | `shadowSubsurfaceMinSourceAngle` | 5 | |
 * | `shadowOnePassProjection` | true | |
 * | `clusteredDeferredShading` | false | |
 * | `shadowForcePerLightMaskClear` | false | |
 * | `shadowOnePassProjectionMaxLightsPerPixel` | 16 | |
 * | `shadowAllowScreenOverflowMessages` | true | |
 * | `shadowCache` | true | |
 * | `shadowCacheAllocateViaLru` | true | |
 * | `shadowCacheWpoPrimitives` | false | |
 * | `shadowForceInvalidateLocal` | 0 | |
 * | `shadowForceFullPageClears` | false | |
 * | `shadowCacheDebugSkipDynamicPageInvalidation` | false | |
 * | `shadowDynamicDeallocationMode` | 0 | |
 * | `shadowCacheInvalidateUseHzb` | true | |
 * | `shadowDeferredInvalidationBudget` | -1 | |
 * | `shadowInvalidateOnLodDelta` | false | |
 * | `shadowCacheFramesStaticThreshold` | 100 | |
 * | `shadowCacheMaxPageAgeSinceLastRequest` | 1000 | |
 * | `shadowCacheMaxLightAgeSinceLastRequest` | 10 | |
 * | `shadowDynamicResolutionMaxResolutionLodBias` | 2 | |
 * | `shadowDynamicResolutionMaxPagePoolLoadFactor` | 0.85 | |
 * | `shadowDynamicResolutionTimeBudgetMs` | 0 | |
 * | `shadowDynamicResolutionLoadBudget` | 0 | |
 * | `shadowDynamicResolutionPerVsmBiasHistoryWeight` | 0.9 | |
 * | `shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional` | 99999 | |
 * | `shadowDynamicResolutionMaxComputeResolutionLodBiasLocal` | 99999 | |
 * | `shadowSmrtMaxRayAngleFromLight` | 0.03 | |
 * | `shadowSmrtExtrapolateMaxSlopeLocal` | 0.05 | |
 * | `shadowSmrtExtrapolateMaxSlopeDirectional` | 5 | |
 * | `shadowSmrtTexelDitherScaleLocal` | 2 | |
 * | `shadowSmrtTexelDitherScaleDirectional` | 2 | |
 * | `shadowSmrtMaxSlopeBiasLocal` | 50 | |
 * | `shadowSmrtRayLengthScaleDirectional` | 1.5 | |
 * | `shadowDenoise` | true | |
 * | `shadowDenoiseIterations` | 2 | |
 * | `shadowDenoiseIterationsDirectional` | 1 | |
 * | `shadowResolutionLodBiasDirectional` | -1.5 | 0 0 -1.5 -1.5 |
 * | `shadowResolutionLodBiasDirectionalMoving` | -1.5 | 0 0 0 -1.5 |
 * | `shadowResolutionLodBiasLocal` | -1 | 1 -1 -1 -1 |
 * | `shadowResolutionLodBiasLocalMoving` | 1 | 2 2 1 0 |
 * | `shadowLightActiveFrameCount` | 10 | |
 * | `shadowRayCountDirectional` | 0 | 0 0 0 0 |
 * | `shadowSamplesPerRayDirectional` | 4 | 2 2 4 8 |
 * | `shadowRayCountLocal` | 0 | 0 0 0 0 |
 * | `shadowSamplesPerRayLocal` | 4 | 2 2 4 8 |
 * | `shadowMaxPhysicalPages` | 4096 | 512 512 2048 8192 |
 * | `shadowDistantLightMode` | 1 | |
 * | `shadowMaxDistantUpdatePerFrame` | 1 | |
 * | `shadowVirtualEnable` | true | |
 * | `shadowCsmMaxCascades` | 10 | |
 * | `shadowCsmTransitionScale` | 1 | |
 * | `shadowMaxCsmResolution` | 2048 | |
 * | `shadowCsmDepthBias` | 10 | |
 * | `shadowCsmSlopeScaleDepthBias` | 3 | |
 * | `shadowCsmReceiverBias` | 0.9 | |
 * | `shadowCsmSplitPenumbraScale` | 0.5 | |
 * | `shadowTransitionScale` | 60 | |
 * | `shadowPointLightDepthBias` | 0.02 | |
 * | `shadowPointLightSlopeScaleDepthBias` | 3 | |
 * | `shadowSpotLightDepthBias` | 3 | |
 * | `shadowSpotLightSlopeScaleDepthBias` | 3 | |
 * | `shadowMaxSlopeScaleDepthBias` | 1 | |
 * | `shadowShowClipmapStats` | -1 | |
 * | `shadowShowStats` | `''` | |
 * | `shadowVisualizeLayout` | 0 | |
 * | `shadowVisualizeCachedPagesOnly` | false | |
 * | `shadowVisualizeLightName` | `''` | |
 * | `shadowVisualizeOverdrawScale` | 15 | |
 * | `shadowCsmCaching` | false | |
 * | `shadowCsmScrollingOverlapAreaThrottle` | 0.75 | |
 * | `shadowMaxCsmScrollingStaticSubjects` | 5 | |
 * | `shadowCacheWholeScene` | true | |
 * | `shadowMaxPointCacheUpdatesPerFrame` | -1 | |
 * | `shadowMaxSpotCacheUpdatesPerFrame` | -1 | |
 * | `shadowWholeSceneCacheMb` | 150 | |
 * | `shadowCachedCastFromMovable` | true | |
 * | `shadowSpotLightTransitionScale` | 60 | |
 * | `shadowSpotLightReceiverBias` | 0.5 | |
 * | `shadowPointLightShadows` | true | |
 * | `shadowPointLightCubemaps` | true | |
 * | `shadowResolutionScaleZeroDisables` | true | |
 * | `shadowMaxResolution` | 2048 | 512 1024 1024 4096 |
 * | `shadowFadeResolution` | 64 | |
 * | `shadowMinResolution` | 32 | |
 * | `shadowFadeExponent` | 0.25 | |
 * | `shadowFadeUsesResolutionScale` | true | |
 * | `shadowTexelsPerPixelPoint` | 1.27324 | |
 * | `shadowTexelsPerPixelSpot` | 2.54648 | |
 * | `shadowTexelsPerPixelRect` | 1.27324 | |
 * | `shadowQuality` | 5 | 0 3 5 5 |
 * | `shadowTranslucentQuality` | 0 | |
 * | `shadowTranslucentLocalLights` | false | |
 * | `translucentRectLights` | false | |
 * | `lightMinScreenRadius` | 0.03 | |
 * | `lightMaxDrawDistanceScale` | 1 | |
 * | `lightDrawRangeFollowsFieldOfView` | true | |
 *
 * `shadowCoarsePagePixelThresholdStatic` and `shadowCoarsePagePixelThresholdDynamicClusters` are the pixel
 * footprints, in the map's finest level, under which an object is drawn into the fine pages alone
 * and not into the coarse ones, the object judged whole (its placement's bounds), by the layer it
 * is cached in: static (1) or dynamic (4, the reference's value for cluster geometry:
 * every caster here is cluster geometry — it reaches the maps through the candidates of the cut's clusters, the tessellated, voxel,
 * sprite, line, skinned, instanced and first-person rows too (`vsm/render/renderCandidatesWgsl.ts`) —, so the reference's
 * threshold for other geometry, 16, has no use). `shadowCoarsePagesIncludeNonClusterCasters` is the reference's switch
 * that says whether the casters that are not clusters, of which there is none here, are judged by those thresholds (true) or kept out
 * of the coarse pages (false); false puts every cluster caster, all of them, in the coarse pages whatever its footprint, the thresholds
 * then read by none.
 *
 * `shadowClipmapMinCameraViewportWidth` is the narrowest view width, in pixels, the sun's clipmap resolution is
 * judged at: 0, the default, reads the width the view is drawn at alone; raise it so that a lowered render
 * resolution does not coarsen the sun's shadows.
 *
 * `shadowOrthoEstimateClipmapLevels` sizes the first clipmap level of an orthographic view on the width of its box, so
 * a wide box does not spend its finest levels on texels smaller than the box can show; `shadowOrthoClipmapLodBias` adds
 * that many levels to the first one it finds (whole levels, never below level 0). `shadowOrthoProjectViewOrigin` centres
 * the clipmaps of an orthographic view on the camera's view target (`Camera.viewTarget`) rather than on the camera, and,
 * where the camera names none, `shadowOrthoRayCastViewOrigin` on the first body its line of sight meets in the physics.
 *
 * `shadowMarkPixelPagesMipModeLocal` limits the mips a local light's pixels mark: 0 all eight, 1 the even ones, 2 the
 * odd ones (fewer duplicated instances, a harsher fall-off between mips).
 *
 * `shadowMarkPixelPages` marks the pages the view's pixels ask; off, only the coarse pages are marked, the pixels' and
 * the froxels' marks (the translucent front layer's and the water's surface included) all skipped, for finding what the
 * marking costs or whether it is the cause of an artefact.
 *
 * `shadowMarkPagesUseFroxels` marks the pages from the froxels of the depth (screen tiles of 8 pixels by depth
 * slices as deep as they are wide, one per slice a tile holds) in place of pixel by pixel: fewer marks for the
 * same pages, no per-pixel back-face cull and no translucent front-layer marks.
 *
 * `shadowPageDilationBorderSizeDirectional` and `...Local` are the share of a page, from its border, within
 * which a marked point also marks the neighbouring page; `shadowCullBackfacingPixels` leaves the pixels that face
 * away from a light unmarked (subsurface surfaces excepted); `shadowPageMarkingPixelStrideX` and `...Y` are the
 * pixels the marking steps over on each axis; `shadowNormalBias` is the receiver's offset along its normal,
 * in thousandths of its distance to the eye; `shadowScreenRayLength` the length of the screen-space ray before
 * the map's, as a share of the view's height at the pixel's depth.
 *
 * `shadowFirstPersonClipmap` gives each sun a second clipmap that only the objects standing for a first-person one
 * (`Object3D.firstPersonWorldSpaceRepresentation`) are drawn into, from level `shadowFirstPersonClipmapFirstLevel`
 * to `shadowFirstPersonClipmapLastLevel`, redrawn every frame; a pixel of a first-person object (`Object3D.firstPerson`)
 * is not shadowed by it, every other pixel is, by the shadow of the world-space body. The pixels of first-person
 * objects ask the regular clipmap for a resolution `shadowFirstPersonPixelRequestBias` levels coarser, and never finer
 * than level `shadowFirstPersonRequestMinLevelClamp` (a negative bias asks no page for them at all).
 * `shadowOnePassProjection` projects the shadow of every shadowed local light in one pass, into the packed mask the
 * clustered light loop reads (true, the default). False takes each shadowed local light out of that loop: it is lit by a
 * draw of its own, after the batched lights, from a screen mask of its own, in this order for each light: the mask is
 * cleared to white, the light's shadow is projected over the pixels it reaches, the projection is composited into the
 * mask (the square root of the share in the blue and alpha channels, the minimum with what the mask holds), then the
 * light is drawn reading that mask as its shadow, with no cap on the lights a pixel keeps and none of the dither the
 * packed shares take. The suns are projected apart in both. `shadowForcePerLightMaskClear` clears the projection's
 * target before each light's projection (false, the default, relies on the projection writing every pixel it reaches);
 * it changes no image and only applies when `shadowOnePassProjection` is false.
 * `clusteredDeferredShading` lights every light of a pixel's cell, the shadowed local lights too, in one pass over the
 * image, reading each shadow in the packed mask (true); false (the default) takes the shadowed local lights out of that pass and lights each by a
 * draw of its own, after the batched lights, over the pixels it reaches: its shadow is its lane of the packed mask of the one-pass projection,
 * or, where `shadowOnePassProjection` is false, its layer of the per-light mask. The unshadowed lights stay in the one pass either way.
 * `shadowOnePassProjectionMaxLightsPerPixel` is the most local lights a pixel keeps the shadow of in its mask, 4 bits a
 * light, from 1 to 32 (a mask of 32 bits a pixel up to 8 lights, 64 up to 16, 128 up to 32); a light of the pixel's cell
 * past them is read from one sample of its own map by the lighting.
 * `shadowAllowScreenOverflowMessages` lets the shadow stats (`shadowVsmOverflowFlags`) report the overflows seen in the
 * last 10 seconds, for a host to show: the one-pass projection's lights past the mask, the page pool, the casters'
 * list, the raster's records list and the map slots; false reports none. Each kind is logged once either way, and an overflow can show
 * as missing shadow.
 * `shadowSubsurfaceMinSourceAngle` is the smallest angle, in degrees, a sun's disk takes on a subsurface surface, which
 * grows toward it as the surface's opacity falls (emulating the light's diffusion in the material); the light a
 * subsurface surface lets through is the share its shadow-casters' distance leaves (see `subsurfaceOpacity`).
 * `shadowMaxDofResolutionBias` lowers, by up to that many levels, the resolution the shadow maps are asked at
 * in the areas a depth of field blurs (the circle of confusion is 8 pixels wide and more: the full bias; 0 turns the
 * feature off, and with no depth of field there is none).
 * `shadowCacheInvalidateUseHzb` tests the pages a changed placement overlaps against the previous frame's depth pyramid
 * (the occlusion's, `shadowOcclusionCulling`): a page whose rect the placement is fully hidden behind is not invalidated.
 * `shadowInvalidateOnLodDelta` invalidates the pages a cluster is drawn into when it is drawn coarser than the view
 * asks because the finer level is not resident yet, so that they are drawn again once it is; the pages so marked are
 * invalidated at most `shadowDeferredInvalidationBudget` a frame (-1 unbounded, 0 none; the rest keep their mark and
 * retry the next frame). It is the one channel of streaming: with it off (the default) a cluster
 * that enters or leaves residency, or a colour tile that arrives, invalidates no page, and the pages show what they were
 * drawn with until a placement, a surface or a cell changes them (a node moved, a surface whose alpha moved, a cell that
 * switched between its placements and its HLOD actor).
 * `shadowCacheWpoPrimitives` keeps the shadows of an object whose surfaces wear a world position offset or a
 * displacement in the static layer when it arrives, as any still object; off (the default) it arrives in the dynamic
 * layer, as an often-moving object (`mobility`) does, whatever its `shadowCacheInvalidation` but `'static'`, which
 * keeps it out of the dynamic layer. Turning it makes every object arrive anew; the offset still invalidates its
 * pages while it is evaluated either way.
 * `shadowCacheFramesStaticThreshold` is the frames a placement that moved waits, without a move, to be cached as
 * static again; `shadowCacheMaxPageAgeSinceLastRequest` and `shadowCacheMaxLightAgeSinceLastRequest` the frames a
 * page, a light, unrequested is kept; `shadowDynamicResolutionMaxResolutionLodBias` the most the global resolution
 * bias rises, in levels, as the page pool fills, and `shadowDynamicResolutionMaxPagePoolLoadFactor` the share of the
 * pool it fills to before that bias starts (0 turns the rise off).
 *
 * `shadowDynamicResolutionTimeBudgetMs` and `shadowDynamicResolutionLoadBudget` throttle the maps' compute:
 * with either above 0 each map's resolution bias is raised by the share of the cost it adds, as the clusters
 * the raster counts in each map say, on the GPU (`shadowDynamicResolutionLoadBudget`: the estimate of the whole raster's
 * load past which the bias rises), or by the dynamic resolution's fit of the shadow raster's GPU time to the
 * milliseconds named (`shadowDynamicResolutionTimeBudgetMs`, which needs the render scale on `auto` and a GPU
 * timer; it wins when both are named); with both at 0 nothing is counted, made or run.
 * `shadowDynamicResolutionPerVsmBiasHistoryWeight` (any number, 0.9) is the share of a map's bias the frame before keeps
 * when it is eased, meant from 0 to 1 and taken as given beyond; `shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional` and `...Local` cap, for the
 * suns' maps and the local lights', the levels this throttle adds, beyond the pool's bias, within
 * `shadowDynamicResolutionMaxResolutionLodBias`.
 *
 * `shadowCache` keeps the pages of one frame for the next: off, every light is drawn uncached each frame, no distant
 * light is kept, and the pool holds no separate static layer (a change makes the shadows' set again, its pages
 * dropped). `shadowCacheAllocateViaLru` takes a free page by the age of its last request, frame by frame,
 * whatever its level; off, a page not wanted this frame is taken in the order of the pool alone, after the empty
 * ones. `shadowForceInvalidateLocal` draws the local lights uncached each frame: 0 none, 1 those that are not distant,
 * 2 all of them. `shadowForceFullPageClears` clears a page whose layers are stale whole, though what it holds was
 * cleared already. `shadowCacheDebugSkipDynamicPageInvalidation` applies none of the invalidations a cached page
 * carries (the moved casters' static and dynamic ones, the deferred ones, the receiver cover's): the shadows keep
 * the pages as they were drawn, so they show a moved object's old shadow; for finding whether an invalidation is
 * the cause of an artefact. It skips no more: a page cached whole under an offset the map allows is still handed
 * to the casters' cull, nothing drawn in it, as the reference leaves it. `shadowDynamicDeallocationMode` is what a frame that shadows no light
 * (`shadowQuality` 0) does with the set it holds: 1 frees its pool and tables; 0 and 2 keep them, their cache
 * dropped so that the pages are drawn again when the shadows come back (0 frees only where a many-light shading
 * mode is in use, which this engine does not have, so it keeps them as 2 does). Keeping costs the pool's memory
 * while the shadows are off; freeing costs the set made again when they come back.
 * `shadowUseReceiverMaskDirectional` and `shadowUseReceiverMaskLocal` draw a light's pages into the receivers' cover
 * alone (the pixels that ask the page): a sun's clipmap by default, a local light's when set (the cover then holds
 * every map, not the suns' alone; a change makes the shadows' set again). A light that changes it is drawn again.
 *
 * `shadowPrefilteredDistant` (off by default) gives each sun's regular clipmap a prefiltered shadow of its far levels: the
 * casters in a level's depth range from the level's own radius outward are drawn into the pages the level's receivers ask
 * and into the pages of every coarser level, the pages of the coarser levels are filtered into an 8-bit occlusion, and
 * the sun's projection reads that occlusion where the sampled pages hold it; a change makes the shadows' set again.
 * `shadowPrefilteredDistantHistoryBlendFactor` (0 to 1) is the share of the frame before that the filtered occlusion keeps
 * of itself: higher updates slower and aliases more over time, 0 turns the reprojection off.
 *
 * The `shadowSmrt...` settings shape the shadow trace of a ray: `shadowSmrtMaxRayAngleFromLight` is the widest angle, in radians, a local light's ray may span from its light,
 * `shadowSmrtExtrapolateMaxSlope...` the steepest slope the march extends an occluder with (0 turns the
 * extrapolation off), `shadowSmrtTexelDitherScale...` the dither of a ray's start in the shadow map's texels,
 * `shadowSmrtMaxSlopeBiasLocal` the largest receiver-plane bias of a local ray and
 * `shadowSmrtRayLengthScaleDirectional` the length of a directional light's ray, in units of the receiver's distance
 * to the eye.
 *
 * `shadowDenoise` (the master switch of both) and `shadowDenoiseIterations` / `shadowDenoiseIterationsDirectional` are a deliberate addition beyond the reference, which has no such pass:
 * a spatial denoise of the shadow masks, run after the projection wrote them and before the lighting reads them (the
 * suns' mask, the one-pass mask's lanes, each per-light layer), so that the soft shadows show no per-pixel grain, which
 * flickers in motion, and no blocks in a deep penumbra. It is an edge-aware
 * a-trous filter of 5x5 taps, `shadowDenoiseIterations` times over the local lights' masks (0 to 4, 2 by default; each
 * doubles the step of the taps, 0 is the same as off) and `shadowDenoiseIterationsDirectional` times over the suns' mask
 * (0 to 4, 1 by default: a sun's disk is small and its penumbrae thin, the first pass covers them, and a second
 * costs 0.77 ms more on a long district for no change of the image, where the local lights' wide sources need two), its taps weighted by their distance to the receiver's plane (depth and normal), by the
 * normal and by the shadow value itself, which keeps the hard edges; its step grows with the penumbra the local
 * variance of the mask shows, and a pixel whose 3x3 neighbourhood is wholly lit or wholly shadowed is left as it is.
 * It gives cleaner shadows without temporal flicker, at a measured cost of about 2 ms a pass on a 4112x2294 display (the
 * grain removed): it is on by default because the grain is a visible defect (measured on orbit-around-a-clockwork at max: 2 iterations about 3.9 ms, +4.4 ms on the frame; 1 iteration 2.0 ms); a penumbra tile list will bring the cost down. Off, the masks and the image are
 * exactly those of the reference's method.
 *
 * `shadowRasterIndirectionMultiplier` is the factor, never read under 1, of the cut's cap of visible clusters
 * (`cutMaxVisibleClusters`) that sizes each of the raster's record lists.
 *
 * `shadowFirstPersonSelfShadow` (off by default) gives the pixels of the first-person objects a shadow of their own, traced in
 * the screen: for each sun (`shadowFirstPersonSelfShadowLightTypes`: 0 the suns, 1 the local lights, 2 all) a ray from each
 * first-person pixel toward the light marches the depth pyramid as far as `shadowFirstPersonSelfShadowMaxTraceDistance` metres
 * (at most `shadowFirstPersonSelfShadowMaxHzbTraceIterations` steps, a hit lying less far behind a tile than
 * `shadowFirstPersonSelfShadowRelativeDepthThickness` of its depth), at half the resolution of the image, then filtered with a
 * 3 x 3 blur that hardens at the casters (`shadowFirstPersonSelfShadowBilateralFilterDepthThreshold` scales the depth
 * difference that weighs the samples) and upsampled into the sun's mask by the minimum.
 * Local lights (`shadowFirstPersonSelfShadowLightTypes` 1 or 2) are traced where they reach the first-person objects, up to their centre.
 * `shadowFirstPersonSelfShadowDownsampleCheckerboardMode` picks the depth the half-resolution pixels keep (0 the closest, 1 the
 * farthest, 2 alternately); `shadowFirstPersonSelfShadowRawFullResolution` traces every pixel, with no filter. The minimum occupancy
 * of the march's lanes is `shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy`.
 *
 * `shadowAccumulateStats` (0, none) collects the shadow maps' page counters over frames: above 0 it takes that many
 * frames that hold shadow maps, a negative value goes on until set back to 0; the rows are then reported once as a CSV
 * (the engine diagnostic `shadow-stats`).
 *
 * `shadowMaxPhysicalPages` is the most pages the pool takes, rounded up to whole rows of 128 pages
 * (the reference's rule): the rows' 512, 512, 2048, 4096 and 8192. A pool slice is one buffer bound whole, 64 KiB a
 * page, so a device whose binding (`maxStorageBufferBindingSize`, `maxBufferSize`) holds fewer pages
 * draws the largest pool that fits, 4096 pages needing a 256 MiB binding and 8192 a 512 MiB one
 * (`vsm/layoutBytes.ts:vsmPoolPagesBound`). A light traces at most `SHADOW_RAY_COUNT_MAX` (16) rays.
 *
 * The last eleven are the gates a local light's shadow passes (`vsm/localGate.ts`) and its distant
 * mode (`vsm/distantLights.ts`). A point or rectangle light takes a shadow only where
 * `shadowPointLightShadows` and `shadowPointLightCubemaps` are on; a light takes one while its
 * resolution — its radius on the screen, times its kind's texels per pixel, times its own
 * `shadowResolutionScale` (held to `shadowMaxResolution` less the map's border) — is past
 * `shadowMinResolution`, fading in up to `shadowFadeResolution` by the exponent `shadowFadeExponent`
 * (`shadowFadeUsesResolutionScale` off, the fade reads the resolution before the light's scale),
 * and a scale of 0 takes none where `shadowResolutionScaleZeroDisables` is on. A light of a pixel
 * footprint small enough that one page holds its map (`shadowDistantLightMode` 1; 2 all of them, 0
 * none) is distant: its map is the last mip alone, drawn once and kept, updated
 * `shadowMaxDistantUpdatePerFrame` lights a frame, the oldest first (-1 all of them, 0 none).
 *
 * `shadowQuality` is the one gate every light passes, the sun's included (`vsm/frame/vsmFarShadow.ts`,
 * `shadowsOn`): at 0 no light takes a shadow — no map, no page, no trace, no pool made, the lit
 * programs without their shadow code —, at 1 to 5 every light takes the same one, these maps having
 * a single method. The first quality level writes 0, the second 3, the third and the fifth 5.
 *
 * The last three are the project switches of how a translucent surface is lit, decided when the
 * world opens (`atOpen`: they change the translucent programs, as a switch compiled into a shader
 * does; a write after the open is refused by name, the value left) and written by no quality level.
 * `shadowTranslucentQuality` is 0, a single sample of the light's map at the surface's point, or 1,
 * the receiver's full trace the opaque projection runs and a dither on the share in a penumbra, and
 * the sun's pages marked as well for the nearest translucent surface the image before drew in front of
 * each pixel (the pages the opaque pixels ask do not hold a translucent surface's place); any value
 * past 1 is refused.
 * `shadowTranslucentLocalLights` says whether a point, spot or rectangle light's shadow reaches a
 * translucent surface at all: off, a shadowed local light lights it unshadowed and the programs hold
 * none of the local lights' shadow code; the sun's shadow always reaches it.
 * `translucentRectLights` says whether a rectangle light lights a translucent surface as a
 * rectangle: off, it lights it as a point light at its centre and the translucent programs hold none
 * of the rectangle shading.
 *
 * `lightMinScreenRadius`, `lightMaxDrawDistanceScale` and `lightDrawRangeFollowsFieldOfView` decide which point, spot and
 * rectangle lights a perspective view draws, their lighting and their shadow both: a light of bounding radius `W`
 * metres (0 for a light of no range) at the distance `d` is drawn while `min(0.02, lightMinScreenRadius / W) * factor * d < 1`
 * (a light of 1.5 m or less, a light of no range among them, is dropped past 50 m, a larger one past `W / 0.03`) and, if it
 * names a `maxDrawDistance` above 0, while `d < maxDrawDistance * lightMaxDrawDistanceScale`; an orthographic view and a
 * directional light always draw. The `factor` is the view's horizontal field of view, in degrees, over 90 where
 * `lightDrawRangeFollowsFieldOfView` is on (a narrower view keeps the lights nearer its eye longer than far ones),
 * else 1. 0 for `lightMinScreenRadius` drops no light by its size.
 */
export const SHADOW_MAP_RULES = /* @__PURE__ */ (() =>
  [
    ...CLIPMAP_AND_MARKING_RULES,
    ...BIAS_AND_CACHE_RULES,
    ...FILTERING_AND_LOD_RULES,
    ...RAY_AND_RESOLUTION_RULES,
  ] as const)()

/** The fields `SHADOW_MAP_RULES` names. */
export type ShadowMapField = (typeof SHADOW_MAP_RULES)[number]['field']

/** What the smooth level writes of the shadow settings. */
const SMOOTH_SHADOWS = {
  shadowMarkCoarsePagesLocal: 2,
  shadowResolutionLodBiasDirectional: 0,
  shadowResolutionLodBiasDirectionalMoving: 0,
  shadowResolutionLodBiasLocal: 1,
  shadowResolutionLodBiasLocalMoving: 2,
  shadowRayCountDirectional: 0,
  shadowSamplesPerRayDirectional: 2,
  shadowRayCountLocal: 0,
  shadowSamplesPerRayLocal: 2,
  shadowMaxPhysicalPages: 512,
  shadowMaxResolution: 512,
  shadowQuality: 0,
} as const

/** What the balanced level writes of the shadow settings. */
const BALANCED_SHADOWS = {
  shadowMarkCoarsePagesLocal: 2,
  shadowResolutionLodBiasDirectional: 0,
  shadowResolutionLodBiasDirectionalMoving: 0,
  // -1 from this level up, finer than the reference's rows (1, 0, 0): their spot shadows step in texels (declared, 2026-10-30).
  shadowResolutionLodBiasLocal: -1,
  shadowResolutionLodBiasLocalMoving: 2,
  shadowRayCountDirectional: 0,
  shadowSamplesPerRayDirectional: 2,
  shadowRayCountLocal: 0,
  shadowSamplesPerRayLocal: 2,
  shadowMaxPhysicalPages: 512,
  shadowMaxResolution: 1024,
  shadowQuality: 3,
} as const

/** What the fine level writes of the shadow settings. */
const FINE_SHADOWS = {
  shadowMarkCoarsePagesLocal: 2,
  // -1.5, finer than the reference's row (0): a low sun's shadow of a ledge or a crease steps in texels at 0 (declared, 2026-11-01).
  shadowResolutionLodBiasDirectional: -1.5,
  shadowResolutionLodBiasDirectionalMoving: 0,
  shadowResolutionLodBiasLocal: -1,
  shadowResolutionLodBiasLocalMoving: 1,
  shadowRayCountDirectional: 0,
  shadowSamplesPerRayDirectional: 4,
  shadowRayCountLocal: 0,
  shadowSamplesPerRayLocal: 4,
  shadowMaxPhysicalPages: 2048,
  shadowMaxResolution: 1024,
  shadowQuality: 5,
} as const

/** What the cinematic level writes of the shadow settings. */
const CINEMATIC_SHADOWS = {
  shadowMarkCoarsePagesLocal: 1,
  shadowResolutionLodBiasDirectional: -1.5,
  shadowResolutionLodBiasDirectionalMoving: -1.5,
  shadowResolutionLodBiasLocal: -1,
  shadowResolutionLodBiasLocalMoving: 0,
  shadowRayCountDirectional: 0,
  shadowSamplesPerRayDirectional: 8,
  shadowRayCountLocal: 0,
  shadowSamplesPerRayLocal: 8,
  shadowMaxPhysicalPages: 8192,
  shadowMaxResolution: 4096,
  shadowQuality: 5,
} as const

/** What the quality levels below the top one write of those settings: the rows of the reference's
 *  first three scalability levels; `max` writes nothing (`runtime/qualityLevels.ts`); `cinematic`
 *  writes its fifth row. */
export const SHADOW_MAP_PRESET_LEVELS = /* @__PURE__ */ (() =>
  ({
    smooth: SMOOTH_SHADOWS,
    balanced: BALANCED_SHADOWS,
    fine: FINE_SHADOWS,
    cinematic: CINEMATIC_SHADOWS,
  }) as const)()
