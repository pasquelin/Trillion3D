import {
  ANY_NUMBER as ANY,
  contextReader,
  countSetting as count,
  INT32_RANGE,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/** The most lights a tile keeps: a tile's lights are counted in arrays of this size, and the setting is held to it
 *  (`surfaceCacheDirectLightingMaxLightsPerTile`). Here beside the rule, so that the settings a world resolves read no
 *  more of the lighting than this number (`../lighting/surfaceCache/lightingMath.ts`). */
export const MAX_LIGHTS_PER_TILE = 32

/** The cards the atlas keeps and the resolutions they are kept at. */
const ATLAS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheAtlasSize: count('surfaceCacheAtlasSize', 4096, 1),
    surfaceCacheResolution: number('surfaceCacheResolution', 1, [0.5, 1]),
    surfaceCacheSceneDetail: number('surfaceCacheSceneDetail', 1, [0.125, 8]),
    surfaceCacheCardTexelDensityScale: nonNegative('surfaceCacheCardTexelDensityScale', 100),
    surfaceCacheCardMinResolution: count('surfaceCacheCardMinResolution', 2, 0),
    surfaceCacheOrthographicCardMinResolution: count(
      'surfaceCacheOrthographicCardMinResolution',
      1,
      0,
    ),
    surfaceCacheCardMaxResolution: integer('surfaceCacheCardMaxResolution', 512, [1, 2048]),
    surfaceCacheCardMaxTexelDensity: nonNegative('surfaceCacheCardMaxTexelDensity', 0.2),
    surfaceCacheCardFixedDebugResolution: number('surfaceCacheCardFixedDebugResolution', -1, ANY),
    surfaceCacheMeshCardsMinSize: nonNegative('surfaceCacheMeshCardsMinSize', 10),
    surfaceCacheMeshCardsCullFaces: flag('surfaceCacheMeshCardsCullFaces', true),
    runtimeMeshCards: flag('runtimeMeshCards', true),
  }))()

/** How the cards' surface is captured into the atlas, kept and given up. */
const CAPTURE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheCardCaptureMargin: number('surfaceCacheCardCaptureMargin', 0, ANY),
    surfaceCacheCaptureLodScaleFactor: positive('surfaceCacheCaptureLodScaleFactor', 1),
    surfaceCacheNumFramesToKeepUnusedPages: count('surfaceCacheNumFramesToKeepUnusedPages', 256, 0),
    surfaceCacheCompress: integer('surfaceCacheCompress', 1, [0, 2]),
    surfaceCacheCardCapturesPerFrame: count('surfaceCacheCardCapturesPerFrame', 300, 0),
    surfaceCacheCardCaptureFactor: integer('surfaceCacheCardCaptureFactor', 64, [1, 1024]),
    surfaceCacheRemovesPerFrame: count('surfaceCacheRemovesPerFrame', 512, 0),
    surfaceCacheGpuDrivenUpdate: flag('surfaceCacheGpuDrivenUpdate', false),
    surfaceCacheViewOriginDistanceThreshold: count(
      'surfaceCacheViewOriginDistanceThreshold',
      100,
      0,
    ),
    surfaceCacheUpdateViewOrigin: flag('surfaceCacheUpdateViewOrigin', true),
    surfaceCacheCardCaptureRefreshFraction: number(
      'surfaceCacheCardCaptureRefreshFraction',
      0.125,
      [0, 1],
    ),
    surfaceCacheCardCaptureEnableInvalidation: flag(
      'surfaceCacheCardCaptureEnableInvalidation',
      true,
    ),
    surfaceCacheAllowCardSharing: flag('surfaceCacheAllowCardSharing', true),
    surfaceCacheAllowCardDownsampleFromSelf: flag('surfaceCacheAllowCardDownsampleFromSelf', true),
    surfaceCacheResampleLighting: flag('surfaceCacheResampleLighting', true),
    surfaceCacheDilationMode: integer('surfaceCacheDilationMode', 0, [0, 2]),
    surfaceCacheDiffuseColorBoost: number('surfaceCacheDiffuseColorBoost', 1, [1, 4]),
    surfaceCacheFastCameraMode: flag('surfaceCacheFastCameraMode', false),
    surfaceCacheRecaptureEveryFrame: flag('surfaceCacheRecaptureEveryFrame', false),
    surfaceCacheReset: flag('surfaceCacheReset', false),
    surfaceCacheResetEveryNthFrame: count('surfaceCacheResetEveryNthFrame', 0, 0),
    surfaceCacheForceEvictHiResPages: flag('surfaceCacheForceEvictHiResPages', false),
  }))()

/** The feedback with which the rays that read the cards ask for finer pages. */
const FEEDBACK_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheFeedback: flag('surfaceCacheFeedback', true),
    surfaceCacheFeedbackTileSize: integer('surfaceCacheFeedbackTileSize', 16, [1, 256]),
    surfaceCacheFeedbackMinPageHits: nonNegative('surfaceCacheFeedbackMinPageHits', 1),
    surfaceCacheFeedbackUniqueElements: integer(
      'surfaceCacheFeedbackUniqueElements',
      1024,
      [1, 16384],
    ),
    surfaceCacheFeedbackResLevelBias: number('surfaceCacheFeedbackResLevelBias', -0.5, ANY),
    surfaceCacheFeedbackHiResLevelBias: number('surfaceCacheFeedbackHiResLevelBias', 1, ANY),
  }))()

/** How much of the cache's light an image updates, and which part of it first. */
const UPDATE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheDirectLightingUpdateFactor: integer(
      'surfaceCacheDirectLightingUpdateFactor',
      32,
      [1, 1024],
    ),
    surfaceCacheRadiosityUpdateFactor: integer('surfaceCacheRadiosityUpdateFactor', 64, [1, 1024]),
    surfaceCacheLightingUpdateSpeed: number('surfaceCacheLightingUpdateSpeed', 1, [0.5, 16]),
    surfaceCacheLightingQuality: number('surfaceCacheLightingQuality', 1, [0.5, 6]),
    surfaceCacheLightingForceFullUpdate: flag('surfaceCacheLightingForceFullUpdate', false),
    surfaceCacheFreeze: flag('surfaceCacheFreeze', false),
    surfaceCacheFreezeUpdateFrame: integer('surfaceCacheFreezeUpdateFrame', 0, INT32_RANGE),
    surfaceCacheLightingMaxDistanceFromFrustumToPrioritize: number(
      'surfaceCacheLightingMaxDistanceFromFrustumToPrioritize',
      500,
      ANY,
    ),
    surfaceCacheLightingFeedback: flag('surfaceCacheLightingFeedback', true),
    surfaceCachePropagateGlobalLightingChange: flag(
      'surfaceCachePropagateGlobalLightingChange',
      true,
    ),
  }))()

/** The direct light of the cache's texels, its shadows traced through the global field or the scene's triangles. */
const DIRECT_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheDirectLighting: flag('surfaceCacheDirectLighting', true),
    surfaceCacheDirectLightingMaxLightsPerTile: integer(
      'surfaceCacheDirectLightingMaxLightsPerTile',
      8,
      [1, MAX_LIGHTS_PER_TILE],
    ),
    surfaceCacheDirectLightingCullToTileDepthRange: flag(
      'surfaceCacheDirectLightingCullToTileDepthRange',
      true,
    ),
    surfaceCacheDirectLightingBatchShadows: integer(
      'surfaceCacheDirectLightingBatchShadows',
      2,
      [0, 2],
    ),
    surfaceCacheDirectLightingGlobalSdfShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingGlobalSdfShadowRayBias',
      1,
    ),
    // Off, where the reference's is on: a mesh's coarse field shadows the mesh's own surface under a low sun, and the street then loses half of its bounce (declared, 2026-11-01).
    surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs: flag(
      'surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs',
      false,
    ),
    surfaceCacheDirectLightingMeshSdfShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingMeshSdfShadowRayBias',
      2,
    ),
    surfaceCacheDirectLightingCloudTransmittance: flag(
      'surfaceCacheDirectLightingCloudTransmittance',
      true,
    ),
    // Off, where the reference's is on: WebGPU traces the triangles by a tree walked in compute,
    // many times the field's march, which a project asks for (as the reflections' mirror rays).
    surfaceCacheDirectLightingHardwareRayTracing: gatedFlag(
      'surfaceCacheDirectLightingHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    surfaceCacheDirectLightingHardwareRayTracingShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingHardwareRayTracingShadowRayBias',
      1,
    ),
    surfaceCacheDirectLightingHardwareRayTracingEndBias: nonNegative(
      'surfaceCacheDirectLightingHardwareRayTracingEndBias',
      1,
    ),
    surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing: flag(
      'surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing',
      true,
    ),
    surfaceCacheDirectLightingHardwareRayTracingForceTwoSided: flag(
      'surfaceCacheDirectLightingHardwareRayTracingForceTwoSided',
      false,
    ),
    surfaceCacheDirectLightingStochastic: flag('surfaceCacheDirectLightingStochastic', false),
    surfaceCacheDirectLightingStochasticTemporal: flag(
      'surfaceCacheDirectLightingStochasticTemporal',
      true,
    ),
    surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated: nonNegative(
      'surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated',
      12,
    ),
    surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale: nonNegative(
      'surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale',
      2,
    ),
    surfaceCacheDirectLightingStochasticSamplePerTexel: integer(
      'surfaceCacheDirectLightingStochasticSamplePerTexel',
      1,
      [1, 4],
    ),
    surfaceCacheDirectLightingStochasticMinWeight: nonNegative(
      'surfaceCacheDirectLightingStochasticMinWeight',
      0.001,
    ),
    surfaceCacheHardwareRayTracingMaxIterations: count(
      'surfaceCacheHardwareRayTracingMaxIterations',
      8192,
      1,
    ),
  }))()

/** Which placements the rays through the scene's triangles can meet in an image: those not culled by distance and solid angle. */
const RAY_CULLING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    rayTracingCulling: integer('rayTracingCulling', 3, [0, 3]),
    rayTracingCullingRadius: nonNegative('rayTracingCullingRadius', 30000),
    rayTracingCullingAngle: nonNegative('rayTracingCullingAngle', 1),
    rayTracingCullingUseMinDrawDistance: flag('rayTracingCullingUseMinDrawDistance', true),
    rayTracingCullingUseDistanceToBox: flag('rayTracingCullingUseDistanceToBox', true),
    rayTracingExcludeSky: flag('rayTracingExcludeSky', true),
  }))()

/** The indirect light: the probes, their rays through the global field or the scene's triangles, their filter and their
 *  blend over the images. */
const RADIOSITY_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheRadiosity: flag('surfaceCacheRadiosity', true),
    surfaceCacheRadiosityProbeSpacing: integer('surfaceCacheRadiosityProbeSpacing', 4, [1, 8]),
    surfaceCacheRadiosityHemisphereProbeResolution: integer(
      'surfaceCacheRadiosityHemisphereProbeResolution',
      4,
      [1, 16],
    ),
    surfaceCacheRadiositySpatialFilterProbes: flag(
      'surfaceCacheRadiositySpatialFilterProbes',
      true,
    ),
    surfaceCacheRadiositySpatialFilterProbesKernelSize: integer(
      'surfaceCacheRadiositySpatialFilterProbesKernelSize',
      1,
      [0, 2],
    ),
    surfaceCacheRadiosityProbePlaneWeighting: flag(
      'surfaceCacheRadiosityProbePlaneWeighting',
      true,
    ),
    surfaceCacheRadiosityProbePlaneWeightingDepthScale: number(
      'surfaceCacheRadiosityProbePlaneWeightingDepthScale',
      -100,
      ANY,
    ),
    surfaceCacheRadiosityProbeOcclusion: flag('surfaceCacheRadiosityProbeOcclusion', false),
    surfaceCacheRadiosityProbeOcclusionStrength: number(
      'surfaceCacheRadiosityProbeOcclusionStrength',
      0.5,
      ANY,
    ),
    surfaceCacheRadiosityMaxRayIntensity: number(
      'surfaceCacheRadiosityMaxRayIntensity',
      40,
      [0, 1000000],
    ),
    surfaceCacheRadiosityDistanceFieldSurfaceBias: number(
      'surfaceCacheRadiosityDistanceFieldSurfaceBias',
      10,
      [0, 1000],
    ),
    surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias: number(
      'surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias',
      5,
      [0, 1000],
    ),
    // Off, where the reference's is on: the triangles' walk in compute, asked for by a project.
    surfaceCacheRadiosityHardwareRayTracing: gatedFlag(
      'surfaceCacheRadiosityHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    surfaceCacheRadiosityHardwareRayTracingBias: nonNegative(
      'surfaceCacheRadiosityHardwareRayTracingBias',
      0.1,
    ),
    surfaceCacheRadiosityHardwareRayTracingNormalBias: nonNegative(
      'surfaceCacheRadiosityHardwareRayTracingNormalBias',
      0.1,
    ),
    surfaceCacheHardwareRayTracingAvoidSelfIntersections: integer(
      'surfaceCacheHardwareRayTracingAvoidSelfIntersections',
      3,
      [0, 3],
    ),
    surfaceCacheHardwareRayTracingSkipBackFaceHitDistance: nonNegative(
      'surfaceCacheHardwareRayTracingSkipBackFaceHitDistance',
      5,
    ),
    surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance: nonNegative(
      'surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance',
      1,
    ),
    surfaceCacheHardwareRayTracingMeshSectionVisibilityTest: flag(
      'surfaceCacheHardwareRayTracingMeshSectionVisibilityTest',
      true,
    ),
    surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache: nonNegative(
      'surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache',
      10,
    ),
    surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias: nonNegative(
      'surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias',
      10,
    ),
    surfaceCacheRadiosityTemporal: flag('surfaceCacheRadiosityTemporal', true),
    surfaceCacheRadiosityTemporalMaxFramesAccumulated: integer(
      'surfaceCacheRadiosityTemporalMaxFramesAccumulated',
      4,
      [1, 255],
    ),
    surfaceCacheRadiosityTemporalFixedJitterIndex: integer(
      'surfaceCacheRadiosityTemporalFixedJitterIndex',
      -1,
      [-1, INT32_RANGE[1]],
    ),
  }))()

/** The surface cache's own debug tables and boxes, over the image. */
const DEBUG_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    surfaceCacheLightingStats: integer('surfaceCacheLightingStats', 0, [0, 3]),
    surfaceCacheSceneStats: flag('surfaceCacheSceneStats', false),
    surfaceCacheVisualizePrimitiveGroups: flag('surfaceCacheVisualizePrimitiveGroups', false),
    surfaceCacheViewCards: flag('surfaceCacheViewCards', false),
    surfaceCacheViewTiles: flag('surfaceCacheViewTiles', false),
    surfaceCacheCursorCard: flag('surfaceCacheCursorCard', false),
    surfaceCacheCursorCardLayer: integer('surfaceCacheCursorCardLayer', 3, [0, 4]),
    surfaceCacheRadiosityVisualizeProbes: flag('surfaceCacheRadiosityVisualizeProbes', false),
    surfaceCacheRadiosityVisualizeProbeRadius: nonNegative(
      'surfaceCacheRadiosityVisualizeProbeRadius',
      10,
    ),
    surfaceCacheRadiosityVisualizeProbesShowInvalid: flag(
      'surfaceCacheRadiosityVisualizeProbesShowInvalid',
      false,
    ),
  }))()

/**
 * The surface cache: the cards each mesh carries (flat boxes along its faces, built by the compiler),
 * the atlas their captured surface — albedo, normal, emission, depth — is kept in, and the
 * light of that surface (`packages/sdk-core/src/lighting/surfaceCache/`), which the rays that
 * leave the screen read where they hit a mesh. Run-time settings, as `./settingRules.ts` says: no
 * compiler job names them, so no manifest carries them; each is read again at each image, and each
 * default is the reference's at its highest levels of scalability — the level `'ultra'` of the global illumination
 * (`../bounce/screenProbeLevels.ts`), whose row the defaults are; the lower levels hold another row of some of them
 * (`SURFACE_CACHE_LEVEL_ROWS`), which a setting a host names overrides. Lengths are in the reference's unit, the centimetre, as the global
 * distance field's (`./globalDistanceFieldOptions.ts`).
 *
 * THE ATLAS. `surfaceCacheAtlasSize` (4096) is its side in texels, cut into pages of 128 × 128, and
 * `surfaceCacheResolution` (1, from 0.5) a factor on the pages along a side, held between 1 and 64
 * in all; it scales the cards' resolutions too. A card is kept at a resolution — a power of two from
 * 8 to 2048 texels along its longer side; one of the lower levels is a part of a page — that follows
 * its size on the screen: its larger half side times `surfaceCacheCardTexelDensityScale` (100) over
 * the eye's distance from it, a metre at least, held to `surfaceCacheCardMaxTexelDensity` (0.2)
 * texels per unit of that half side and to `surfaceCacheCardMaxResolution` (512) texels. It is kept
 * at all while that reaches `surfaceCacheCardMinResolution` (2) texels and the eye is within the
 * longest of a reflected ray (`reflectionMaxTraceDistance`) and the half side of the outermost clipmap of the global distance field, plus `surfaceCacheCardCaptureMargin` (0). An
 * orthographic view takes `surfaceCacheOrthographicCardMinResolution` (1) for the least, where it is
 * above 0. `surfaceCacheSceneDetail` (1, from 0.125 to 8) divides that least resolution: a higher
 * detail keeps smaller cards. The coarsest level of a card is kept in the atlas as long as the card is
 * wanted; the finer pages are kept while the rays read them (the feedback) and leave the atlas
 * `surfaceCacheNumFramesToKeepUnusedPages` (256) images after the last read. `surfaceCacheCompress` (1)
 * keeps the atlas's albedo, normal and emission in block-compressed textures (BC7, BC5, BC6H: a
 * quarter of the bytes of those layers, at the price of the formats' loss): 0 never, 1 by writing the
 * atlas through a view of another format and 2 by writing blocks to a buffer and copying them in. WebGPU
 * has no such view, so 1 takes the copy of 2: the same blocks, wherever the device has
 * `texture-compression-bc`; without it the atlas stays uncompressed.
 * A change empties the atlas.
 *
 * THE CARDS. A mesh gets cards when its largest face, scaled by its placement, exceeds
 * `surfaceCacheMeshCardsMinSize` (10) squared, a fifth of that for an emissive mesh; of its cards, one
 * whose area is under that is left out (`surfaceCacheMeshCardsCullFaces`, on). A mesh a world cut at run time has no compiled
 * cards: its six axis-aligned cards are made from its bounds, hits on them accepted though they match the surface badly
 * (`runtimeMeshCards`, on), and its distance field is none. Cards of placements
 * of one mesh, with the same materials, facing the same way and of the same proportions, copy
 * the capture of one another (`surfaceCacheAllowCardSharing`, on), and a card that lowers its
 * resolution takes it from its own finer one (`surfaceCacheAllowCardDownsampleFromSelf`, on).
 *
 * THE UPDATE. Each image captures at most `surfaceCacheCardCapturesPerFrame` (300) cards, the
 * nearest first, adds the cards of twice as many meshes, and removes those of at most
 * `surfaceCacheRemovesPerFrame` (512); with `surfaceCacheGpuDrivenUpdate` (off, work in progress) the test of each placement against the eyes, which meshes
 * are added and which removed, is made by a pass of the GPU and read back a few images late, the same limits applying; every view drawn beside the main one that has drawn is a streaming view, whose eye
 * the cards are kept for too, nearest eye first, when it lies `surfaceCacheViewOriginDistanceThreshold` (100) centimetres
 * or more from the eyes held, and two eyes at most are held; the main view's eye is moved ahead by the camera's velocity
 * offset of the global distance field (`globalDistanceFieldFastCameraMode`), and `surfaceCacheUpdateViewOrigin` (on), when off, leaves it
 * where the eye was when it turned off, for debugging; the capture atlas is the atlas's side over the square root of
 * `surfaceCacheCardCaptureFactor` (64). A share `surfaceCacheCardCaptureRefreshFraction` (0.125) of
 * that budget captures pages again, the oldest first, to follow changes of the materials and the
 * geometry and textures that land, once they stop landing (a page is drawn from the parents of what the pool lacks), and
 * `surfaceCacheCardCaptureEnableInvalidation` (on) lets a change of a mesh ask for the same at once.
 * The pages are drawn at an error of one of their own pixels, or the view's pixel error where it is under one, divided by
 * `surfaceCacheCaptureLodScaleFactor` (1): above 1, finer clusters; under 1, coarser. A view's pixel error above one, a budget of
 * the screen's pixels, does not coarsen them.
 * `surfaceCacheResampleLighting` (on) carries the light a card held into its pages when they are captured
 * again or made anew, which the radiosity's accumulation over images needs, and `surfaceCacheDilationMode` (0) widens the captured data of a page by a texel: 0 never, 1 for
 * the cards made from the bounds of a skinned mesh a quarter of whose triangles at least are two-sided (the scene has none, so 1 widens no page), 2 for all. `surfaceCacheFastCameraMode` (off), for a camera that moves
 * fast, lowers the density to a fifth, halves the greatest resolution and doubles the captures.
 * `surfaceCacheDiffuseColorBoost` (1, up to 4) raises the luminance of the albedo a read of the cards returns
 * to the power of its inverse, never to one: a dark surface bounces more light; 1 leaves the albedo as it is.
 * For debugging, `surfaceCacheFreezeUpdateFrame` (0) holds the update clock where it is when it is any other number, so that
 * every image updates the same subset of the pages, and `surfaceCacheFreeze` (off) freezes the cache altogether: no card is
 * captured, no old page leaves the atlas, neither update lights a tile, the rays tell no feedback, and the clock is held too.
 * Also for debugging, `surfaceCacheRecaptureEveryFrame` (off) empties the whole cache every image and lifts the budget of captures, so that every
 * card is captured again each image, `surfaceCacheReset` (off) empties the atlas and the cards once each time it is turned on, `surfaceCacheResetEveryNthFrame` (0, never) does so every that many images, `surfaceCacheForceEvictHiResPages` (off) lets every optional page leave the atlas once each time it is turned on, and `surfaceCacheCardFixedDebugResolution` (-1), from 1 on, gives every card that many texels along its
 * longer side before the greatest resolution holds it, whatever its size and distance.
 *
 * THE LIGHTING. Each image lights the texels of a share of the cards' pages, the pages left longest unlit
 * first (`surfaceCacheDirectLightingUpdateFactor` 32 and `surfaceCacheRadiosityUpdateFactor` 64 divide the atlas's
 * texels by the factor, over `surfaceCacheLightingUpdateSpeed` 1; `surfaceCacheLightingForceFullUpdate` lights all of
 * them every image): a page's age counts four times faster than its distance from the eye slows it (the first
 * clipmap's half side, 1 over 1 + the distance over it), twice as fast within
 * `surfaceCacheLightingMaxDistanceFromFrustumToPrioritize` (500) centimetres of the view's frustum, -1 never, and at
 * the greatest speed, 4, for a page the rays read at its finest level in the last two images
 * (`surfaceCacheLightingFeedback`, on, where the scene has acceleration structures).
 * The direct light (`surfaceCacheDirectLighting`, on) goes to each tile of 8 × 8 texels from at most
 * `surfaceCacheDirectLightingMaxLightsPerTile` (8, raised to a power of two) lights, those of the most
 * luminance at the tile's depth range. The tiles of each light are gathered into a run of their own before the shadow masks and the
 * light functions are made over them; `surfaceCacheDirectLightingBatchShadows` (2, from 0 to 2) at 2 runs the point lights', the spots'
 * and the rectangles' tiles each of their type, a sun's and those of a light whose function the atlas holds no slot of still each of
 * their light; at 0 and 1 every light has a run. Where the scene has acceleration structures
 * (`surfaceCacheDirectLightingHardwareRayTracing`, on) the shadow of a texel is a mask a light keeps for the
 * tile (a factor of 7 bits and whether it is settled), its light function and clouds' shade first, then one ray
 * through the scene's triangles for each texel whose mask is not settled: started off the texel by
 * `surfaceCacheDirectLightingHardwareRayTracingShadowRayBias` (1) centimetres, three times that where the
 * surface grazes the light, a lamp's ray ending `surfaceCacheDirectLightingHardwareRayTracingEndBias` (1) short of it,
 * culling the front faces of the primitives that are not two-sided unless
 * `surfaceCacheDirectLightingHardwareRayTracingForceTwoSided` (off) makes all so, and stopping after
 * `surfaceCacheHardwareRayTracingMaxIterations` (8192) triangles, a trace that stopped counting as a hit (a ray through
 * the scene's triangles that stops with none is a black hit). A tile
 * whose texels all saw a light, or all lay in its shadow, at its last update (adaptive tracing,
 * `surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing`, on) traces one texel in each quad of
 * four, a different one each update, and gives the quad its answer. With `surfaceCacheDirectLightingStochastic` (off) a texel
 * is lit by `surfaceCacheDirectLightingStochasticSamplePerTexel` (1, from 1 to 4, 3 taken as 4) lights picked among those of its tile, each with a
 * chance proportional to the logarithm of one plus the luminance it would give (a light under
 * `surfaceCacheDirectLightingStochasticMinWeight` (0.001) is never picked), weighted so that the mean is the light of all
 * of them, and only the picked ones are traced; the result is blended over the images
 * (`surfaceCacheDirectLightingStochasticTemporal`, on) for at most
 * `surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated` (12) images, the history held to within
 * `surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale` (2) standard deviations of the texel's 5 × 5 neighbours.
 * Without acceleration structures, or with that
 * option off, the shadow is one ray through the global distance field, started
 * off the texel by `surfaceCacheDirectLightingGlobalSdfShadowRayBias` (1) voxels, more where the surface grazes
 * the light, except for a sun with shadows while `surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs` is on (off by default): its ray is traced through the
 * distance fields of the meshes the cards' volume reaches, started off the texel by `surfaceCacheDirectLightingMeshSdfShadowRayBias` (2) centimetres, three times
 * that where the surface grazes the light; the lights wear the clouds' shade unless `surfaceCacheDirectLightingCloudTransmittance` is off. The
 * indirect light (`surfaceCacheRadiosity`, on) is a probe every `surfaceCacheRadiosityProbeSpacing` (4, a power
 * of two to 8) texels tracing a hemisphere of `surfaceCacheRadiosityHemisphereProbeResolution` (4) rays along a
 * side — `surfaceCacheLightingQuality` (1, to 6) multiplies it by its square root to 4 and, from 6, halves the
 * spacing — through the global field from `surfaceCacheRadiosityDistanceFieldSurfaceBias` (10) centimetres, the
 * surface that hit read at its final light, the sky where nothing was met. Where the scene has acceleration
 * structures (`surfaceCacheRadiosityHardwareRayTracing`, on) the rays go through the scene's triangles instead: off
 * the texel along its normal by `surfaceCacheRadiosityHardwareRayTracingNormalBias` (0.1) centimetres, from
 * `surfaceCacheRadiosityHardwareRayTracingBias` (0.1) along the ray, passing the translucent primitives, the cards of
 * the primitive hit read at the hit point and the hit's normal facing the ray, projected by at most
 * `surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias` (10) centimetres, and no light taken from a hit nearer than
 * `surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache` (10), nor from the back face of a one-sided primitive.
 * `surfaceCacheHardwareRayTracingAvoidSelfIntersections` (3) keeps a ray from the faces of the geometry it starts on,
 * where the triangles differ from the cards' surface: 0 culls the back faces, 1 traces again from past a back face
 * nearer than `surfaceCacheHardwareRayTracingSkipBackFaceHitDistance` (5) centimetres or a two-sided hit nearer than
 * `surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance` (1), 2 passes such hits as it traverses, 3 takes 2 (the
 * traversal here is inline). Every ray through the scene's triangles — the screen probes', the radiance cache's, the reflections', the surface cache's — leaves out the
 * primitives flagged translucent while `surfaceCacheHardwareRayTracingMeshSectionVisibilityTest` (on) tests the visibility of the mesh sections; off, it meets those of a mesh that has an opaque primitive as opaque ones. A mesh all of whose primitives are translucent is left out of every such ray, whatever that option is. The primitives of a sky material (`sky`) are left out of them too while `rayTracingExcludeSky` (on) is on, the path tracer's rays excepted. Each image leaves out of the scene the rays go through the placements it culls
 * (`rayTracingCulling`, 3, from 0 to 3): 0 none, 1 those behind the camera that are far and small, 2 all that are both far and
 * small, 3 all that are far or small. A placement is far when its distance to the eye — to its box, or to its sphere where
 * `rayTracingCullingUseDistanceToBox` is off — exceeds `rayTracingCullingRadius` (30000) centimetres, and small when its
 * sphere subtends under `rayTracingCullingAngle` (1) degrees; a placement nearer than its least draw distance is culled too
 * (`rayTracingCullingUseMinDrawDistance`, on). The screen's far trace of a reflection begins at that radius, nowhere with no
 * culling. No ray is brighter than
 * `surfaceCacheRadiosityMaxRayIntensity` (40) times the exposure; a probe's rays are filtered with those of its
 * neighbours' probes (`surfaceCacheRadiositySpatialFilterProbes`, on, a kernel of
 * `surfaceCacheRadiositySpatialFilterProbesKernelSize` 1: 0 none, 1 four neighbours, 2 thirteen) unless they lie
 * off the texel's plane (`surfaceCacheRadiosityProbePlaneWeighting`, on, at
 * `surfaceCacheRadiosityProbePlaneWeightingDepthScale` -100) or, with `surfaceCacheRadiosityProbeOcclusion` (off, for
 * the rays through the scene's triangles alone) on, unless the surface its rays met along the line to the texel lies nearer
 * than the texel, at a strength `surfaceCacheRadiosityProbeOcclusionStrength` (0.5, held from 0 to 1: 0 none, 1 stops all leaking
 * at the price of self-occlusion), and a texel is the four nearest probes' harmonics
 * (a probe jitters over the images), blended into the last images' (`surfaceCacheRadiosityTemporal`, on, the
 * last `surfaceCacheRadiosityTemporalMaxFramesAccumulated` 4; `surfaceCacheRadiosityTemporalFixedJitterIndex` -1
 * jitters, else the jitter is held). A texel's final light is its albedo over π times the direct and indirect
 * light, plus its emission.
 *
 * THE FEEDBACK. A ray that hits a card reads its finest page that is in the atlas; with
 * `surfaceCacheFeedback` (on) it also tells which finer page it would have read: one report in each
 * tile of `surfaceCacheFeedbackTileSize` (16) pixels a side, for the level the ray's cone would fill.
 * A page is requested when more than
 * `surfaceCacheFeedbackMinPageHits` (1; DEVIATION, declared: the reference's is 16) reports named it in an image, a mapped page being kept by a single one, and at most
 * `surfaceCacheFeedbackUniqueElements` (1024) pages are told in an image. The level a ray tells is the one its cone
 * calls for plus `surfaceCacheFeedbackResLevelBias` (-0.5, half a level coarser), or `surfaceCacheFeedbackHiResLevelBias` (1, a level finer;
 * DEVIATION, declared: the reference has one number) for a ray that reads the finest pages (`reflectionHiResSurface`).
 * Both deviations for what a pane mirrors: a small pane sends a far surface few reports, and at the reference's numbers its card stayed so coarse
 * that the thin bars of a facade fell between its texels and showed as a few wide ones (measured against a camera placed behind the wall as
 * the pane's mirror: a tower's grid has its true pitch at these numbers alone).
 *
 * THE DEBUG TABLES. `surfaceCacheLightingStats` (0) writes over the image the table of one update of the lighting: 1 the
 * direct light's, 2 the indirect's — the histogram of the tiles by priority bucket, the bucket the budget ends in and its tiles, the
 * pages and the tiles the image lights —, 3 the lights the direct update gathers (batched and standalone, rect, light functions, IES), the atlas and the update's size, the trace method and count and the cards and tiles it lights, `surfaceCacheSceneStats` (off) the counts of the placements, mesh cards and cards in the scene,
 * `surfaceCacheVisualizePrimitiveGroups` (off) the box of every placement that has mesh cards, `surfaceCacheViewCards` (off) the box of every card the direct update lights, `surfaceCacheViewTiles` (off) the box of every tile it lights,
 * and `surfaceCacheCursorCard` (off) the card under the cursor (`debugCursorX`, `debugCursorY`): its box in red, the tile under the cursor in purple and a preview of the card's layer `surfaceCacheCursorCardLayer` (3, from 0 to 4),
 * and `surfaceCacheRadiosityVisualizeProbes` (off) a sphere at each radiosity probe of the cards, `surfaceCacheRadiosityVisualizeProbeRadius` (10) centimetres across its radius, coloured by the light the probe's harmonics give along the sphere's normal,
 * and, with `surfaceCacheRadiosityVisualizeProbesShowInvalid` (off), a pink sphere at each probe that lies on no surface. The diagnostic modes
 * `surface-cache-direct-stats`, `surface-cache-indirect-stats`, `surface-cache-direct-lighting-stats`, `surface-cache-scene-stats` and `surface-cache-primitive-groups` show the same.
 */
// A spread at the top level is not pure to a bundler: marked so, a bundle that never reads the table drops it.
export const SURFACE_CACHE_RULES = /* @__PURE__ */ (() => ({
  ...ATLAS_RULES,
  ...CAPTURE_RULES,
  ...FEEDBACK_RULES,
  ...UPDATE_RULES,
  ...DIRECT_LIGHT_RULES,
  ...RAY_CULLING_RULES,
  ...RADIOSITY_RULES,
  ...DEBUG_RULES,
}))()

/** The surface-cache setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readSurfaceCacheSetting = /* @__PURE__ */ contextReader(SURFACE_CACHE_RULES)

/** The field of one setting of the surface cache. */
export type SurfaceCacheField = keyof typeof SURFACE_CACHE_RULES

/** What a host writes for the surface cache: any of its fields. */
export type SurfaceCacheOptions = SettingOptions<typeof SURFACE_CACHE_RULES>

/** The surface cache's settings as resolved. */
export type SurfaceCacheSettings = SettingValues<typeof SURFACE_CACHE_RULES>
