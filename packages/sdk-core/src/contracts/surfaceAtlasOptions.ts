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
 *  (`surfaceAtlasDirectLightingMaxLightsPerTile`). Here beside the rule, so that the settings a world resolves read no
 *  more of the lighting than this number (`../lighting/surfaceAtlas/lightingMath.ts`). */
export const MAX_LIGHTS_PER_TILE = 32

/** The imprints the atlas keeps and the resolutions they are kept at. */
const ATLAS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The side in texels of the atlas that holds the captured surface of the meshes' imprints (4096
     *  by default), cut into pages of 128; times surfaceAtlasResolution, the pages along a side are
     *  used from 1 to 64 (a count outside is clamped to it). Takes a whole number of at least 1.
     *  @defaultValue 4096 */
    surfaceAtlasAtlasSize: count('surfaceAtlasAtlasSize', 4096, 1),
    /** A factor from 0.5 to 1 on the atlas's pages along a side, and on the resolutions of the
     *  imprints (1 by default): a smaller one keeps the surface at lower detail in less memory. Takes
     *  a number from 0.5 to 1. @defaultValue 1 */
    surfaceAtlasResolution: number('surfaceAtlasResolution', 1, [0.5, 1]),
    /** Divides the least resolution a imprint is kept at, from 0.125 to 8 (1 by default): a higher
     *  detail keeps smaller imprints, a lower one fewer. Takes a number from 0.125 to 8. @defaultValue
     *  1 */
    surfaceAtlasSceneDetail: number('surfaceAtlasSceneDetail', 1, [0.125, 8]),
    /** A imprint's resolution along its longer side, before its limits, is this number (100 by
     *  default) times its larger half side over the eye's distance from it, a metre at least. Takes
     *  a finite number of at least 0. @defaultValue 100 */
    surfaceAtlasImprintTexelDensityScale: nonNegative('surfaceAtlasImprintTexelDensityScale', 100),
    /** The least resolution, in texels along the longer side, at which a imprint is kept (2 by
     *  default; resolutions are powers of two, so a imprint is kept when its resolution reaches it).
     *  Takes a whole number of at least 0. @defaultValue 2 */
    surfaceAtlasImprintMinResolution: count('surfaceAtlasImprintMinResolution', 2, 0),
    /** The least resolution an orthographic view keeps a imprint at, in place of
     *  surfaceAtlasImprintMinResolution, where it is above 0 (1 by default); 0 takes the plain one.
     *  Takes a whole number of at least 0. @defaultValue 1 */
    surfaceAtlasOrthographicImprintMinResolution: count(
      'surfaceAtlasOrthographicImprintMinResolution',
      1,
      0,
    ),
    /** The greatest resolution, in texels along the longer side, of a imprint, from 1 to 2048 (512 by
     *  default); halved for a fast camera and scaled by the atlas's factor. Takes a whole number
     *  from 1 to 2048. @defaultValue 512 */
    surfaceAtlasImprintMaxResolution: integer('surfaceAtlasImprintMaxResolution', 512, [1, 2048]),
    /** The most texels per unit of a imprint's larger half side its resolution reaches, whatever the
     *  distance (0.2 by default). Takes a finite number of at least 0. @defaultValue 0.2 */
    surfaceAtlasImprintMaxTexelDensity: nonNegative('surfaceAtlasImprintMaxTexelDensity', 0.2),
    /** From 1 on, every imprint is given this many texels along its longer side, before the greatest
     *  resolution holds it, whatever its size and its distance, for debugging (-1 by default: the
     *  resolution follows the distance). @defaultValue -1 */
    surfaceAtlasImprintFixedDebugResolution: number('surfaceAtlasImprintFixedDebugResolution', -1, ANY),
    /** Centimetres: the area a mesh's largest face must exceed to get imprints is this squared, a
     *  fifth of that for an emissive mesh (10 by default); a imprint whose face is under it is left
     *  out too. Takes a finite number of at least 0. @defaultValue 10 */
    surfaceAtlasMeshImprintsMinSize: nonNegative('surfaceAtlasMeshImprintsMinSize', 10),
    /** Whether a imprint whose face is under that area is left out of its mesh (on by default); off, a
     *  mesh keeps all its imprints, 32 at most. @defaultValue true */
    surfaceAtlasMeshImprintsCullFaces: flag('surfaceAtlasMeshImprintsCullFaces', true),
    /** Whether a mesh a world cut at run time, which no compiler gave imprints, gets six axis-aligned
     *  imprints from its bounds, each a little deeper than the bounds and its hits accepted though
     *  they match the surface badly (true by default); off, such a mesh is seen by the screen alone
     *  in the rays that leave it. @defaultValue true */
    runtimeMeshImprints: flag('runtimeMeshImprints', true),
  }))()

/** How the imprints' surface is captured into the atlas, kept and given up. */
const CAPTURE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Centimetres added to the distance past which a imprint is not kept, the longest of a reflected
     *  ray and the half side of the world field's outermost clipmap (0 by default).
     *  @defaultValue 0 */
    surfaceAtlasImprintCaptureMargin: number('surfaceAtlasImprintCaptureMargin', 0, ANY),
    /** Divides the error the imprints' pages are drawn at, one of their own pixels, or the view's
     *  pixel error where it is under one: above 1 they are drawn from finer clusters, under 1 from
     *  coarser ones (1 by default). Takes a finite number above 0. @defaultValue 1 */
    surfaceAtlasCaptureLodScaleFactor: positive('surfaceAtlasCaptureLodScaleFactor', 1),
    /** The images after which a finer page that no ray read leaves the atlas (256 by default); the
     *  coarsest level of a wanted imprint never leaves. Takes a whole number of at least 0.
     *  @defaultValue 256 */
    surfaceAtlasNumFramesToKeepUnusedPages: count('surfaceAtlasNumFramesToKeepUnusedPages', 256, 0),
    /** Whether the atlas keeps its albedo, normal and emission in block-compressed textures (BC7,
     *  BC5, BC6H), a quarter of the memory of those layers (1 by default): 0 never; 1 and 2 write
     *  the blocks to a buffer and copy them in (WebGPU has no view of another format to write
     *  through), where the device has texture-compression-bc and uncompressed elsewhere. Takes a
     *  whole number from 0 to 2. @defaultValue 1 */
    surfaceAtlasCompress: integer('surfaceAtlasCompress', 1, [0, 2]),
    /** The imprints an image captures at most, the nearest first (300 by default); the imprints of twice
     *  as many meshes are added in an image. Takes a whole number of at least 0. @defaultValue
     *  300 */
    surfaceAtlasImprintCapturesPerFrame: count('surfaceAtlasImprintCapturesPerFrame', 300, 0),
    /** The atlas's texels over the texels of the atlas the captured pages are drawn in (64 by
     *  default, from 1 to 1024), which is never smaller than one imprint of the greatest resolution.
     *  Takes a whole number from 1 to 1024. @defaultValue 64 */
    surfaceAtlasImprintCaptureFactor: integer('surfaceAtlasImprintCaptureFactor', 64, [1, 1024]),
    /** The meshes whose imprints an image removes at most (512 by default). Takes a whole number of at
     *  least 0. @defaultValue 512 */
    surfaceAtlasRemovesPerFrame: count('surfaceAtlasRemovesPerFrame', 512, 0),
    /** Whether a pass of the GPU decides which meshes get imprints and which lose them, instead of the
     *  CPU testing each mesh in turn (off by default; work in progress). @defaultValue false */
    surfaceAtlasGpuDrivenUpdate: flag('surfaceAtlasGpuDrivenUpdate', false),
    /** Centimetres: a view drawn beside the main one that has drawn is a streaming view, whose eye
     *  the imprints are kept for too (the nearest eye first) when it lies this far (100 by default, a
     *  metre) or more from the eyes already held; at most two eyes are held. Takes a whole number
     *  of at least 0. @defaultValue 100 */
    surfaceAtlasViewOriginDistanceThreshold: count(
      'surfaceAtlasViewOriginDistanceThreshold',
      100,
      0,
    ),
    /** Whether the eye the imprints are kept for follows the camera (on by default); off, it stays
     *  where the camera was when it turned off, for debugging. @defaultValue true */
    surfaceAtlasUpdateViewOrigin: flag('surfaceAtlasUpdateViewOrigin', true),
    /** The share of an image's captures spent capturing pages again, the oldest first, to follow
     *  changes of the materials, from 0 to 1 (0.125 by default); 0 never captures a page again.
     *  Takes a number from 0 to 1. @defaultValue 0.125 */
    surfaceAtlasImprintCaptureRefreshFraction: number(
      'surfaceAtlasImprintCaptureRefreshFraction',
      0.125,
      [0, 1],
    ),
    /** Whether a change of a mesh's surface can ask for its pages to be captured again at once (on
     *  by default). @defaultValue true */
    surfaceAtlasImprintCaptureEnableInvalidation: flag(
      'surfaceAtlasImprintCaptureEnableInvalidation',
      true,
    ),
    /** Whether imprints of one mesh with the same materials, facing the same way and of the same
     *  proportions copy the capture of one another (on by default). @defaultValue true */
    surfaceAtlasAllowImprintSharing: flag('surfaceAtlasAllowImprintSharing', true),
    /** Whether a imprint that lowers its resolution takes its texels from its own finer ones rather
     *  than capturing again (on by default). @defaultValue true */
    surfaceAtlasAllowImprintDownsampleFromSelf: flag('surfaceAtlasAllowImprintDownsampleFromSelf', true),
    /** Whether the light a imprint held is carried into its pages when they are captured again or made
     *  anew, which the radiosity's accumulation over images needs (on by default). @defaultValue
     *  true */
    surfaceAtlasResampleLighting: flag('surfaceAtlasResampleLighting', true),
    /** Whether a captured page widens its data by a texel, for a better coverage at the price of
     *  data that may be inexact: 0 never (default), 1 only the imprints made from the bounds of a
     *  skinned mesh of which a quarter of the triangles at least are two-sided (the scene has no
     *  such imprints, so 1 widens no page), 2 all. Takes a whole number from 0 to 2. @defaultValue
     *  0 */
    surfaceAtlasDilationMode: integer('surfaceAtlasDilationMode', 0, [0, 2]),
    /** Raises the luminance of the albedo a read of the imprints returns to the power of one over this
     *  number, never to one, from 1 to 4 (1 by default, none): a dark surface then bounces more
     *  light. Takes a number from 1 to 4. @defaultValue 1 */
    surfaceAtlasDiffuseColorBoost: number('surfaceAtlasDiffuseColorBoost', 1, [1, 4]),
    /** Whether the imprints follow a camera that moves fast, at lower quality (off by default): the
     *  density of the imprints falls to a fifth, their greatest resolution is halved and the captures
     *  an image may make are doubled. @defaultValue false */
    surfaceAtlasFastCameraMode: flag('surfaceAtlasFastCameraMode', false),
    /** Whether the whole surface atlas is emptied every image and the cap on the captures of an
     *  image lifted, so that every imprint is captured again each image, for debugging (off by
     *  default; it is slow). @defaultValue false */
    surfaceAtlasRecaptureEveryFrame: flag('surfaceAtlasRecaptureEveryFrame', false),
    /** Whether the atlas and every captured imprint are emptied, once each time this is turned on, for
     *  debugging (off by default). @defaultValue false */
    surfaceAtlasReset: flag('surfaceAtlasReset', false),
    /** Empties the atlas and every captured imprint every this many images, for debugging (0 by
     *  default: never). Takes a whole number of at least 0. @defaultValue 0 */
    surfaceAtlasResetEveryNthFrame: count('surfaceAtlasResetEveryNthFrame', 0, 0),
    /** Whether every optional page, those the feedback asked for, leaves the atlas, once each time
     *  this is turned on, for debugging (off by default); the coarsest level of each imprint stays.
     *  @defaultValue false */
    surfaceAtlasForceEvictHiResPages: flag('surfaceAtlasForceEvictHiResPages', false),
  }))()

/** The feedback with which the rays that read the imprints ask for finer pages. */
const FEEDBACK_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the rays that read the imprints tell which finer pages they would have read, so that
     *  those are captured (on by default); off, only the coarsest level of each imprint is in the
     *  atlas. @defaultValue true */
    surfaceAtlasFeedback: flag('surfaceAtlasFeedback', true),
    /** The rays tell one page in each tile of this many pixels a side (16 by default, from 1 to
     *  256, raised to a power of two); a finer page is not given up for room until no ray read it
     *  for as many images as a tile has pixels. Takes a whole number from 1 to 256. @defaultValue
     *  16 */
    surfaceAtlasFeedbackTileSize: integer('surfaceAtlasFeedbackTileSize', 16, [1, 256]),
    /** The reports a page must exceed in an image to be requested (1 by default). Takes a finite
     *  number of at least 0. @defaultValue 1 */
    surfaceAtlasFeedbackMinPageHits: nonNegative('surfaceAtlasFeedbackMinPageHits', 1),
    /** The pages the rays tell at most in an image (1024 by default, from 1 to 16384, raised to a
     *  power of two). Takes a whole number from 1 to 16384. @defaultValue 1024 */
    surfaceAtlasFeedbackUniqueElements: integer(
      'surfaceAtlasFeedbackUniqueElements',
      1024,
      [1, 16384],
    ),
    /** Levels added to the one a ray's cone calls for when it tells which finer page it would have
     *  read (-0.5 by default); lower asks coarser pages, higher finer ones. @defaultValue -0.5 */
    surfaceAtlasFeedbackResLevelBias: number('surfaceAtlasFeedbackResLevelBias', -0.5, ANY),
    /** Levels added in its place for a ray that reads the finest pages, a reflected ray (1 by
     *  default, a declared deviation from the reference, so what a pane mirrors keeps its thin
     *  bars). @defaultValue 1 */
    surfaceAtlasFeedbackHiResLevelBias: number('surfaceAtlasFeedbackHiResLevelBias', 1, ANY),
  }))()

/** How much of the cache's light an image updates, and which part of it first. */
const UPDATE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The atlas's texels over the texels of it an image lights directly (32 by default, from 1 to
     *  1024), the pages left longest unlit first; divided by surfaceAtlasLightingUpdateSpeed. Takes
     *  a whole number from 1 to 1024. @defaultValue 32 */
    surfaceAtlasDirectLightingUpdateFactor: integer(
      'surfaceAtlasDirectLightingUpdateFactor',
      32,
      [1, 1024],
    ),
    /** The atlas's texels over the texels of it an image gives indirect light (64 by default, from
     *  1 to 1024); divided by surfaceAtlasLightingUpdateSpeed. Takes a whole number from 1 to 1024.
     *  @defaultValue 64 */
    surfaceAtlasRadiosityUpdateFactor: integer('surfaceAtlasRadiosityUpdateFactor', 64, [1, 1024]),
    /** A multiplier of how many texels an image lights, from 0.5 to 16 (1 by default): the update
     *  factors are divided by it. Takes a number from 0.5 to 16. @defaultValue 1 */
    surfaceAtlasLightingUpdateSpeed: number('surfaceAtlasLightingUpdateSpeed', 1, [0.5, 16]),
    /** The quality of the surface atlas's lighting, from 0.5 to 6 (1 by default): the side of a
     *  radiosity probe's hemisphere is multiplied by its square root, held to 16, and from 6 on the
     *  probes lie twice as close. Takes a number from 0.5 to 6. @defaultValue 1 */
    surfaceAtlasLightingQuality: number('surfaceAtlasLightingQuality', 1, [0.5, 6]),
    /** Whether every image lights every texel of the surface atlas, for debugging (off by default).
     *  @defaultValue false */
    surfaceAtlasLightingForceFullUpdate: flag('surfaceAtlasLightingForceFullUpdate', false),
    /** Whether the surface atlas is frozen, for debugging (off by default): no imprint is captured, no
     *  old page leaves the atlas, neither update lights a tile, the rays tell no feedback, and the
     *  update clock stops (as surfaceAtlasFreezeUpdateFrame does); what the cache held is kept as
     *  it is. @defaultValue false */
    surfaceAtlasFreeze: flag('surfaceAtlasFreeze', false),
    /** Whether the update clock stops and the pages keep no record of being lit, so that every
     *  image updates the same subset of the surface atlas, for debugging and profiling (0 by
     *  default: any other number freezes). Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 0 */
    surfaceAtlasFreezeUpdateFrame: integer('surfaceAtlasFreezeUpdateFrame', 0, INT32_RANGE),
    /** Centimetres: a page within this of the view's frustum is lit twice as soon (500 by default);
     *  -1 never. @defaultValue 500 */
    surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize: number(
      'surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize',
      500,
      ANY,
    ),
    /** Whether a page the rays read at its finest level in the last two images is lit at the
     *  greatest update speed, 4, whatever its distance and place in the view (on by default); it
     *  applies only where the scene has acceleration structures. @defaultValue true */
    surfaceAtlasLightingFeedback: flag('surfaceAtlasLightingFeedback', true),
    /** Whether a big change of the lighting is detected and followed at once (on by default): where
     *  the colour of the first directional light that lights the indirect light, or of the sky
     *  light, grows or shrinks by more than four times from one image to the next, every world
     *  probe is given back and the cells the image reads take new ones, all traced in that image at
     *  no budget, and the view probes drop their history for that image; off, the probes and the
     *  view probes follow it at their budget alone. @defaultValue true */
    surfaceAtlasPropagateGlobalLightingChange: flag(
      'surfaceAtlasPropagateGlobalLightingChange',
      true,
    ),
  }))()

/** The direct light of the cache's texels, its shadows traced through the global field or the scene's triangles. */
const DIRECT_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the lights light the surface atlas directly (on by default); off, its direct light
     *  stays at nothing. @defaultValue true */
    surfaceAtlasDirectLighting: flag('surfaceAtlasDirectLighting', true),
    /** The most lights that light a tile of 8 × 8 texels, those of the most luminance at the tile's
     *  depth range (8 by default, from 1 to 32, raised to a power of two). Takes a whole number
     *  from 1 to 32. @defaultValue 8 */
    surfaceAtlasDirectLightingMaxLightsPerTile: integer(
      'surfaceAtlasDirectLightingMaxLightsPerTile',
      8,
      [1, MAX_LIGHTS_PER_TILE],
    ),
    /** Whether a tile of 8 × 8 texels bounds its box by the depths of the texels that hold a
     *  surface when the lights that reach it are culled (on by default); off, the box spans the
     *  imprint's whole depth, so more lights reach it and the most luminous are kept among them.
     *  @defaultValue true */
    surfaceAtlasDirectLightingCullToTileDepthRange: flag(
      'surfaceAtlasDirectLightingCullToTileDepthRange',
      true,
    ),
    /** How the light tiles — a tile of 8 × 8 texels and a light that reaches it — are gathered
     *  before the shadow masks are made over them, from 0 to 2 (2 by default): at 2 the point
     *  lights', the spots' and the rectangles' tiles are each gathered by their type, one run for
     *  all the lights of a type; at 0 and 1 each light's tiles are a run of their own. Takes a
     *  whole number from 0 to 2. @defaultValue 2 */
    surfaceAtlasDirectLightingBatchShadows: integer(
      'surfaceAtlasDirectLightingBatchShadows',
      2,
      [0, 2],
    ),
    /** Voxels of the world field the shadow ray of a light starts off a texel by (1 by
     *  default), three times that where the surface grazes the light, and a lamp's ray stops short
     *  of it by the same. Takes a finite number of at least 0. @defaultValue 1 */
    surfaceAtlasDirectLightingGlobalSdfShadowRayBias: nonNegative(
      'surfaceAtlasDirectLightingGlobalSdfShadowRayBias',
      1,
    ),
    // Off, where the reference's is on: a mesh's coarse field shadows the mesh's own surface under a low sun, and the street then loses half of its bounce (declared, 2026-11-01).
    /** Whether the shadow of a sun on the imprints, where the scene has no acceleration structures, is
     *  traced through the distance fields of the meshes the imprints' volume reaches rather than
     *  through the lower resolution global field (off by default: a low sun's ray reads its own
     *  surface in a mesh's coarse field). @defaultValue false */
    surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs: flag(
      'surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs',
      false,
    ),
    /** Centimetres the shadow ray of a sun traced through the meshes' fields starts off a texel by
     *  (2 by default), three times that where the surface grazes the light. Takes a finite number
     *  of at least 0. @defaultValue 2 */
    surfaceAtlasDirectLightingMeshSdfShadowRayBias: nonNegative(
      'surfaceAtlasDirectLightingMeshSdfShadowRayBias',
      2,
    ),
    /** Whether the lights wear the clouds' shade in the surface atlas (on by default).
     *  @defaultValue true */
    surfaceAtlasDirectLightingCloudTransmittance: flag(
      'surfaceAtlasDirectLightingCloudTransmittance',
      true,
    ),
    // Off, where the reference's is on: WebGPU traces the triangles by a tree walked in compute,
    // many times the field's march, which a project asks for (as the reflections' mirror rays).
    /** Whether the shadows of the lights on the surface atlas are traced through the scene's
     *  triangles, once for each texel whose light-pattern and cloud mask does not settle it: on
     *  WebGPU a tree walked in compute, many times the cost of the field's march, so off by
     *  default; off, or where the scene has no acceleration structures, each light's shadow is one
     *  ray through the world field. @defaultValue false */
    surfaceAtlasDirectLightingHardwareRayTracing: gatedFlag(
      'surfaceAtlasDirectLightingHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Centimetres a shadow ray of the traced direct light starts off its texel (1 by default),
     *  three times that where the surface grazes the light. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    surfaceAtlasDirectLightingHardwareRayTracingShadowRayBias: nonNegative(
      'surfaceAtlasDirectLightingHardwareRayTracingShadowRayBias',
      1,
    ),
    /** Centimetres a shadow ray of the traced direct light stops short of the lamp it goes to (1 by
     *  default), so that the proxy of the lamp's own mesh does not shadow it. Takes a finite number
     *  of at least 0. @defaultValue 1 */
    surfaceAtlasDirectLightingHardwareRayTracingEndBias: nonNegative(
      'surfaceAtlasDirectLightingHardwareRayTracingEndBias',
      1,
    ),
    /** Whether a tile that every texel saw a light at, or none did, at its last update traces one
     *  texel of each quad of four, a different one at each update, and gives the quad its answer
     *  (on by default); off, every texel traces. @defaultValue true */
    surfaceAtlasDirectLightingHardwareRayTracingAdaptiveShadowTracing: flag(
      'surfaceAtlasDirectLightingHardwareRayTracingAdaptiveShadowTracing',
      true,
    ),
    /** Whether the shadow rays of the traced direct light take every primitive as two-sided, so
     *  that none of its front faces is culled (off by default: the front faces of a primitive that
     *  is not two-sided are culled); on is faster and may differ from the imprints. @defaultValue
     *  false */
    surfaceAtlasDirectLightingHardwareRayTracingForceTwoSided: flag(
      'surfaceAtlasDirectLightingHardwareRayTracingForceTwoSided',
      false,
    ),
    /** Whether, where the shadows of the cache's direct light are traced through the scene's
     *  triangles, each texel is lit by a few lights picked at random among those of its tile and
     *  only those are traced, the result blended over the images (off by default; experimental).
     *  @defaultValue false */
    surfaceAtlasDirectLightingStochastic: flag('surfaceAtlasDirectLightingStochastic', false),
    /** Whether the stochastic direct light is blended over the images (on by default).
     *  @defaultValue true */
    surfaceAtlasDirectLightingStochasticTemporal: flag(
      'surfaceAtlasDirectLightingStochasticTemporal',
      true,
    ),
    /** The images the stochastic direct light is blended over at most (12 by default): fewer ghost
     *  less and are noisier. Takes a finite number of at least 0. @defaultValue 12 */
    surfaceAtlasDirectLightingStochasticTemporalMaxFramesAccumulated: nonNegative(
      'surfaceAtlasDirectLightingStochasticTemporalMaxFramesAccumulated',
      12,
    ),
    /** How many standard deviations of the 5 × 5 neighbours of a texel its history may be from
     *  their mean (2 by default): more ghosts more and blends more smoothly. Takes a finite number
     *  of at least 0. @defaultValue 2 */
    surfaceAtlasDirectLightingStochasticTemporalNeighborhoodClampScale: nonNegative(
      'surfaceAtlasDirectLightingStochasticTemporalNeighborhoodClampScale',
      2,
    ),
    /** The lights picked for each texel by the stochastic direct light (1 by default, from 1 to 4;
     *  3 is taken as 4). Takes a whole number from 1 to 4. @defaultValue 1 */
    surfaceAtlasDirectLightingStochasticSamplePerTexel: integer(
      'surfaceAtlasDirectLightingStochasticSamplePerTexel',
      1,
      [1, 4],
    ),
    /** The weight under which the stochastic direct light never picks a light for a texel (0.001 by
     *  default), the logarithm of one plus the luminance the light gives it. Takes a finite number
     *  of at least 0. @defaultValue 0.001 */
    surfaceAtlasDirectLightingStochasticMinWeight: nonNegative(
      'surfaceAtlasDirectLightingStochasticMinWeight',
      0.001,
    ),
    /** The triangles a ray through the scene's triangles may test before it stops (8192 by default,
     *  at least 1); a shadow ray that stopped counts as blocked, a radiosity ray that stopped is a
     *  black hit where it had met nothing, and a hit that brings no light where it had met a
     *  surface. Takes a whole number of at least 1. @defaultValue 8192 */
    surfaceAtlasHardwareRayTracingMaxIterations: count(
      'surfaceAtlasHardwareRayTracingMaxIterations',
      8192,
      1,
    ),
  }))()

/** Which placements the rays through the scene's triangles can meet in an image: those not culled by distance and solid angle. */
const RAY_CULLING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Which placements of the scene an image leaves out of the rays that go through the scene's
     *  triangles (3 by default, from 0 to 3): 0 none; 1 the objects behind the camera that are both
     *  far (rayTracingCullingRadius) and small (rayTracingCullingAngle); 2 all objects that are
     *  both far and small; 3 all objects that are far or small. Takes a whole number from 0 to 3.
     *  @defaultValue 3 */
    rayTracingCulling: integer('rayTracingCulling', 3, [0, 3]),
    /** Centimetres from the eye past which an object is far for the culling (30000 by default), the
     *  distance taken to its box or its sphere (rayTracingCullingUseDistanceToBox); it is also
     *  where the screen's far trace of a reflection begins; used only with rayTracingCulling above
     *  0. Takes a finite number of at least 0. @defaultValue 30000 */
    rayTracingCullingRadius: nonNegative('rayTracingCullingRadius', 30000),
    /** Degrees (1 by default, held under 89.99) under which the sphere around an object subtends an
     *  angle small enough to cull it, with rayTracingCulling above 0. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    rayTracingCullingAngle: nonNegative('rayTracingCullingAngle', 1),
    /** Whether an object nearer to the eye than its least draw distance is culled (on by default);
     *  used only with rayTracingCulling above 0. @defaultValue true */
    rayTracingCullingUseMinDrawDistance: flag('rayTracingCullingUseMinDrawDistance', true),
    /** Whether the distance to an object is taken to its box (on by default) rather than to its
     *  bounding sphere; used only with rayTracingCulling above 0. @defaultValue true */
    rayTracingCullingUseDistanceToBox: flag('rayTracingCullingUseDistanceToBox', true),
    /** Whether the primitives of a sky material (the materials flagged sky) are left out of the
     *  rays that go through the scene's triangles (true by default; excluding the sky makes them
     *  faster): on, no ray of the view probes, the probe cache, the reflections, the shadows
     *  or the radiosity meets a sky dome; off, they meet it. @defaultValue true */
    rayTracingExcludeSky: flag('rayTracingExcludeSky', true),
  }))()

/** The indirect light: the probes, their rays through the global field or the scene's triangles, their filter and their
 *  blend over the images. */
const RADIOSITY_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the surface atlas gathers its own light from itself, the multiple bounces of diffuse
     *  light (on by default). @defaultValue true */
    surfaceAtlasRadiosity: flag('surfaceAtlasRadiosity', true),
    /** Texels between two radiosity probes (4 by default, from 1 to 8, raised to a power of two).
     *  Takes a whole number from 1 to 8. @defaultValue 4 */
    surfaceAtlasRadiosityProbeSpacing: integer('surfaceAtlasRadiosityProbeSpacing', 4, [1, 8]),
    /** Rays along a side of a radiosity probe's hemisphere (4 by default, from 1 to 16); a probe
     *  traces its square. Takes a whole number from 1 to 16. @defaultValue 4 */
    surfaceAtlasRadiosityHemisphereProbeResolution: integer(
      'surfaceAtlasRadiosityHemisphereProbeResolution',
      4,
      [1, 16],
    ),
    /** Whether a radiosity probe's rays are filtered with its neighbours' (on by default): less
     *  noise, more leaking. @defaultValue true */
    surfaceAtlasRadiositySpatialFilterProbes: flag(
      'surfaceAtlasRadiositySpatialFilterProbes',
      true,
    ),
    /** The neighbours that filter a probe: 0 none, 1 four, 2 thirteen (1 by default); larger
     *  kernels leak more. Takes a whole number from 0 to 2. @defaultValue 1 */
    surfaceAtlasRadiositySpatialFilterProbesKernelSize: integer(
      'surfaceAtlasRadiositySpatialFilterProbesKernelSize',
      1,
      [0, 2],
    ),
    /** Whether a probe off the texel's plane is left out when probes are filtered and interpolated,
     *  which stops leaking (on by default). @defaultValue true */
    surfaceAtlasRadiosityProbePlaneWeighting: flag(
      'surfaceAtlasRadiosityProbePlaneWeighting',
      true,
    ),
    /** How far off its plane a probe may lie and still count (-100 by default); a higher value
     *  leaks more. @defaultValue -100 */
    surfaceAtlasRadiosityProbePlaneWeightingDepthScale: number(
      'surfaceAtlasRadiosityProbePlaneWeightingDepthScale',
      -100,
      ANY,
    ),
    /** Whether a radiosity probe is left out, when probes are filtered and interpolated, where the
     *  surface its own rays met along the line to the texel lies nearer than the texel, which
     *  reduces leaking (off by default; it needs the radiosity's rays cast through the scene's
     *  triangles, and the scene without acceleration structures has none). @defaultValue false */
    surfaceAtlasRadiosityProbeOcclusion: flag('surfaceAtlasRadiosityProbeOcclusion', false),
    /** How hard the probe occlusion cuts a probe off (0.5 by default), used from 0 to 1 (a value
     *  outside is clamped to it): 0 none, 1 attempts to stop all leaking but darkens a texel with
     *  its own surface, in between a trade-off; used only with surfaceAtlasRadiosityProbeOcclusion.
     *  @defaultValue 0.5 */
    surfaceAtlasRadiosityProbeOcclusionStrength: number(
      'surfaceAtlasRadiosityProbeOcclusionStrength',
      0.5,
      ANY,
    ),
    /** The most a radiosity ray brings, in times the exposure (40 by default): it spares the
     *  surface atlas small bright lights, at the price of some energy. Takes a number from 0 to
     *  1000000. @defaultValue 40 */
    surfaceAtlasRadiosityMaxRayIntensity: number(
      'surfaceAtlasRadiosityMaxRayIntensity',
      40,
      [0, 1000000],
    ),
    /** Centimetres along a radiosity ray before it can hit anything (10 by default, from 0 to
     *  1000). Takes a number from 0 to 1000. @defaultValue 10 */
    surfaceAtlasRadiosityDistanceFieldSurfaceBias: number(
      'surfaceAtlasRadiosityDistanceFieldSurfaceBias',
      10,
      [0, 1000],
    ),
    /** Centimetres a radiosity ray is moved off its texel along the normal and along the ray (5 by
     *  default, from 0 to 1000). Takes a number from 0 to 1000. @defaultValue 5 */
    surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias: number(
      'surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias',
      5,
      [0, 1000],
    ),
    // Off, where the reference's is on: the triangles' walk in compute, asked for by a project.
    /** Whether the radiosity's rays go through the scene's triangles: on WebGPU a tree walked in
     *  compute, many times the cost of the field's march, so off by default; off, or where the
     *  scene has no acceleration structures, they are marched through the world field.
     *  @defaultValue false */
    surfaceAtlasRadiosityHardwareRayTracing: gatedFlag(
      'surfaceAtlasRadiosityHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Centimetres along a radiosity ray before it can hit a triangle (0.1 by default), for
     *  triangles that differ from the imprints' surface. Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    surfaceAtlasRadiosityHardwareRayTracingBias: nonNegative(
      'surfaceAtlasRadiosityHardwareRayTracingBias',
      0.1,
    ),
    /** Centimetres a radiosity ray through the scene's triangles is moved off its texel along the
     *  normal (0.1 by default). Takes a finite number of at least 0. @defaultValue 0.1 */
    surfaceAtlasRadiosityHardwareRayTracingNormalBias: nonNegative(
      'surfaceAtlasRadiosityHardwareRayTracingNormalBias',
      0.1,
    ),
    /** How a ray through the scene's triangles avoids the geometry it starts on (3 by default, from
     *  0 to 3): 0 culls the back faces of the primitives that are not two-sided, the fastest and
     *  with more leaking; 1 traces again from past a first hit that is such a back face nearer than
     *  surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance or a two-sided hit nearer than
     *  surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance; 2 passes those hits as the ray
     *  travels; 3 takes 2, the traversal being inline. Takes a whole number from 0 to 3.
     *  @defaultValue 3 */
    surfaceAtlasHardwareRayTracingAvoidSelfIntersections: integer(
      'surfaceAtlasHardwareRayTracingAvoidSelfIntersections',
      3,
      [0, 3],
    ),
    /** Centimetres under which a ray that avoids self-intersections passes the back face of a
     *  primitive that is not two-sided (5 by default), for triangles that do not match the imprints'
     *  surface. Takes a finite number of at least 0. @defaultValue 5 */
    surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance: nonNegative(
      'surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance',
      5,
    ),
    /** Centimetres under which a ray that avoids self-intersections passes a hit on a two-sided
     *  primitive (1 by default), which the back-face rule cannot, as for foliage. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance: nonNegative(
      'surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance',
      1,
    ),
    /** Whether the rays through the scene's triangles test the visibility of the mesh sections
     *  (true by default): on, the translucent primitives are left out of every such ray — the
     *  view probes', the probe cache's, the reflections', the shadows' and the radiosity's —
     *  whatever else their mesh holds, at the cost of an extra test at each intersection; off, only
     *  a mesh all of whose primitives are translucent is left out, and the translucent primitives
     *  of a mesh that has an opaque one are met as opaque ones. @defaultValue true */
    surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest: flag(
      'surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest',
      true,
    ),
    /** Centimetres of a ray's hit distance from which the imprints are read at the hit (10 by
     *  default); nearer, the hit brings no light, so that a texel does not light itself. Takes a
     *  finite number of at least 0. @defaultValue 10 */
    surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas: nonNegative(
      'surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas',
      10,
    ),
    /** Centimetres a texel of a imprint may lie from the point a ray hit and still be read for it (10
     *  by default): more mends triangles that differ from the imprints' surface, and leaks more. Takes
     *  a finite number of at least 0. @defaultValue 10 */
    surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias: nonNegative(
      'surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias',
      10,
    ),
    /** Whether radiosity is blended over the images (on by default): more quality, and the light
     *  follows a change later. @defaultValue true */
    surfaceAtlasRadiosityTemporal: flag('surfaceAtlasRadiosityTemporal', true),
    /** The images radiosity blends, and the length of the probes' jitter pattern (4 by default,
     *  from 1 to 255): fewer follow a change of light faster, and flicker more. Takes a whole
     *  number from 1 to 255. @defaultValue 4 */
    surfaceAtlasRadiosityTemporalMaxFramesAccumulated: integer(
      'surfaceAtlasRadiosityTemporalMaxFramesAccumulated',
      4,
      [1, 255],
    ),
    /** From 0 on, the probes' jitter is this index held, for debugging (-1 by default: it moves).
     *  Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    surfaceAtlasRadiosityTemporalFixedJitterIndex: integer(
      'surfaceAtlasRadiosityTemporalFixedJitterIndex',
      -1,
      [-1, INT32_RANGE[1]],
    ),
  }))()

/** The surface atlas's own debug tables and boxes, over the image. */
const DEBUG_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Writes over the image the table of one update of the surface atlas's lighting, for debugging
     *  (0 by default, none): 1 the direct light's, 2 the indirect's, 3 the direct light's lights
     *  and atlas. Takes a whole number from 0 to 3. @defaultValue 0 */
    surfaceAtlasLightingStats: integer('surfaceAtlasLightingStats', 0, [0, 3]),
    /** Writes over the image the count of the placements that have imprints, of the mesh imprints and of
     *  the imprints in the scene, for debugging (off by default). @defaultValue false */
    surfaceAtlasSceneStats: flag('surfaceAtlasSceneStats', false),
    /** Draws the box of every placement that has mesh imprints, in white, for debugging (off by
     *  default). @defaultValue false */
    surfaceAtlasVisualizePrimitiveGroups: flag('surfaceAtlasVisualizePrimitiveGroups', false),
    /** Draws the box of every imprint the direct light update lights in this image, in green, for
     *  debugging (off by default); the imprint under the cursor (surfaceAtlasCursorImprint) is red.
     *  @defaultValue false */
    surfaceAtlasViewImprints: flag('surfaceAtlasViewImprints', false),
    /** Draws the box of every tile of 8 by 8 texels the direct light update lights in this image,
     *  in yellow, for debugging (off by default); the tile under the cursor
     *  (surfaceAtlasCursorImprint) is purple. @defaultValue false */
    surfaceAtlasViewTiles: flag('surfaceAtlasViewTiles', false),
    /** Finds the imprint under the cursor (debugCursorX, debugCursorY; nothing where none is set) with
     *  a ray through the scene, for debugging (off by default): draws its box in red, the tile of
     *  it under the cursor in purple, and, at the bottom left of the image, a preview of the imprint
     *  in a yellow frame showing the layer surfaceAtlasCursorImprintLayer. @defaultValue false */
    surfaceAtlasCursorImprint: flag('surfaceAtlasCursorImprint', false),
    /** The layer of the imprint under the cursor the preview shows (3 by default): 0 the albedo, 1 the
     *  normal, 2 the emission, 3 the direct light, 4 the indirect light. Takes a whole number from
     *  0 to 4. @defaultValue 3 */
    surfaceAtlasCursorImprintLayer: integer('surfaceAtlasCursorImprintLayer', 3, [0, 4]),
    /** Draws a sphere at each radiosity probe of the imprints, over the image, for debugging (off by
     *  default): its colour is the light the probe's harmonics give along the normal of the sphere.
     *  @defaultValue false */
    surfaceAtlasRadiosityVisualizeProbes: flag('surfaceAtlasRadiosityVisualizeProbes', false),
    /** The radius, in centimetres, of the spheres surfaceAtlasRadiosityVisualizeProbes draws (10 by
     *  default). Takes a finite number of at least 0. @defaultValue 10 */
    surfaceAtlasRadiosityVisualizeProbeRadius: nonNegative(
      'surfaceAtlasRadiosityVisualizeProbeRadius',
      10,
    ),
    /** Whether surfaceAtlasRadiosityVisualizeProbes also draws the probes that lie on no surface,
     *  in pink (off by default). @defaultValue false */
    surfaceAtlasRadiosityVisualizeProbesShowInvalid: flag(
      'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
      false,
    ),
  }))()

/**
 * The surface atlas: the imprints each mesh carries (flat boxes along its faces, built by the compiler),
 * the atlas their captured surface — albedo, normal, emission, depth — is kept in, and the
 * light of that surface (`packages/sdk-core/src/lighting/surfaceAtlas/`), which the rays that
 * leave the screen read where they hit a mesh. Run-time settings, as `./settingRules.ts` says: no
 * compiler job names them, so no manifest carries them; each is read again at each image, and each
 * default is the reference's at its highest levels of scalability — the level `'ultra'` of the global illumination
 * (`../bounce/viewProbeLevels.ts`), whose row the defaults are; the lower levels hold another row of some of them
 * (`SURFACE_ATLAS_LEVEL_ROWS`), which a setting a host names overrides. Lengths are in the reference's unit, the centimetre, as the world field's (`./worldFieldOptions.ts`).
 *
 * THE ATLAS. `surfaceAtlasAtlasSize` (4096) is its side in texels, cut into pages of 128 × 128, and
 * `surfaceAtlasResolution` (1, from 0.5) a factor on the pages along a side, held between 1 and 64
 * in all; it scales the imprints' resolutions too. A imprint is kept at a resolution — a power of two from
 * 8 to 2048 texels along its longer side; one of the lower levels is a part of a page — that follows
 * its size on the screen: its larger half side times `surfaceAtlasImprintTexelDensityScale` (100) over
 * the eye's distance from it, a metre at least, held to `surfaceAtlasImprintMaxTexelDensity` (0.2)
 * texels per unit of that half side and to `surfaceAtlasImprintMaxResolution` (512) texels. It is kept
 * at all while that reaches `surfaceAtlasImprintMinResolution` (2) texels and the eye is within the
 * longest of a reflected ray (`reflectionMaxTraceDistance`) and the half side of the outermost clipmap of the world field, plus `surfaceAtlasImprintCaptureMargin` (0). An
 * orthographic view takes `surfaceAtlasOrthographicImprintMinResolution` (1) for the least, where it is
 * above 0. `surfaceAtlasSceneDetail` (1, from 0.125 to 8) divides that least resolution: a higher
 * detail keeps smaller imprints. The coarsest level of a imprint is kept in the atlas as long as the imprint is
 * wanted; the finer pages are kept while the rays read them (the feedback) and leave the atlas
 * `surfaceAtlasNumFramesToKeepUnusedPages` (256) images after the last read. `surfaceAtlasCompress` (1)
 * keeps the atlas's albedo, normal and emission in block-compressed textures (BC7, BC5, BC6H: a
 * quarter of the bytes of those layers, at the price of the formats' loss): 0 never, 1 by writing the
 * atlas through a view of another format and 2 by writing blocks to a buffer and copying them in. WebGPU
 * has no such view, so 1 takes the copy of 2: the same blocks, wherever the device has
 * `texture-compression-bc`; without it the atlas stays uncompressed.
 * A change empties the atlas.
 *
 * THE IMPRINTS. A mesh gets imprints when its largest face, scaled by its placement, exceeds
 * `surfaceAtlasMeshImprintsMinSize` (10) squared, a fifth of that for an emissive mesh; of its imprints, one
 * whose area is under that is left out (`surfaceAtlasMeshImprintsCullFaces`, on). A mesh a world cut at run time has no compiled
 * imprints: its six axis-aligned imprints are made from its bounds, hits on them accepted though they match the surface badly
 * (`runtimeMeshImprints`, on), and its distance field is none. Imprints of placements
 * of one mesh, with the same materials, facing the same way and of the same proportions, copy
 * the capture of one another (`surfaceAtlasAllowImprintSharing`, on), and a imprint that lowers its
 * resolution takes it from its own finer one (`surfaceAtlasAllowImprintDownsampleFromSelf`, on).
 *
 * THE UPDATE. Each image captures at most `surfaceAtlasImprintCapturesPerFrame` (300) imprints, the
 * nearest first, adds the imprints of twice as many meshes, and removes those of at most
 * `surfaceAtlasRemovesPerFrame` (512); with `surfaceAtlasGpuDrivenUpdate` (off, work in progress) the test of each placement against the eyes, which meshes
 * are added and which removed, is made by a pass of the GPU and read back a few images late, the same limits applying; every view drawn beside the main one that has drawn is a streaming view, whose eye
 * the imprints are kept for too, nearest eye first, when it lies `surfaceAtlasViewOriginDistanceThreshold` (100) centimetres
 * or more from the eyes held, and two eyes at most are held; the main view's eye is moved ahead by the camera's velocity
 * offset of the world field (`worldFieldFastCameraMode`), and `surfaceAtlasUpdateViewOrigin` (on), when off, leaves it
 * where the eye was when it turned off, for debugging; the capture atlas is the atlas's side over the square root of
 * `surfaceAtlasImprintCaptureFactor` (64). A share `surfaceAtlasImprintCaptureRefreshFraction` (0.125) of
 * that budget captures pages again, the oldest first, to follow changes of the materials and the
 * geometry and textures that land, once they stop landing (a page is drawn from the parents of what the pool lacks), and
 * `surfaceAtlasImprintCaptureEnableInvalidation` (on) lets a change of a mesh ask for the same at once.
 * The pages are drawn at an error of one of their own pixels, or the view's pixel error where it is under one, divided by
 * `surfaceAtlasCaptureLodScaleFactor` (1): above 1, finer clusters; under 1, coarser. A view's pixel error above one, a budget of
 * the screen's pixels, does not coarsen them.
 * `surfaceAtlasResampleLighting` (on) carries the light a imprint held into its pages when they are captured
 * again or made anew, which the radiosity's accumulation over images needs, and `surfaceAtlasDilationMode` (0) widens the captured data of a page by a texel: 0 never, 1 for
 * the imprints made from the bounds of a skinned mesh a quarter of whose triangles at least are two-sided (the scene has none, so 1 widens no page), 2 for all. `surfaceAtlasFastCameraMode` (off), for a camera that moves
 * fast, lowers the density to a fifth, halves the greatest resolution and doubles the captures.
 * `surfaceAtlasDiffuseColorBoost` (1, up to 4) raises the luminance of the albedo a read of the imprints returns
 * to the power of its inverse, never to one: a dark surface bounces more light; 1 leaves the albedo as it is.
 * For debugging, `surfaceAtlasFreezeUpdateFrame` (0) holds the update clock where it is when it is any other number, so that
 * every image updates the same subset of the pages, and `surfaceAtlasFreeze` (off) freezes the cache altogether: no imprint is
 * captured, no old page leaves the atlas, neither update lights a tile, the rays tell no feedback, and the clock is held too.
 * Also for debugging, `surfaceAtlasRecaptureEveryFrame` (off) empties the whole cache every image and lifts the budget of captures, so that every
 * imprint is captured again each image, `surfaceAtlasReset` (off) empties the atlas and the imprints once each time it is turned on, `surfaceAtlasResetEveryNthFrame` (0, never) does so every that many images, `surfaceAtlasForceEvictHiResPages` (off) lets every optional page leave the atlas once each time it is turned on, and `surfaceAtlasImprintFixedDebugResolution` (-1), from 1 on, gives every imprint that many texels along its
 * longer side before the greatest resolution holds it, whatever its size and distance.
 *
 * THE LIGHTING. Each image lights the texels of a share of the imprints' pages, the pages left longest unlit
 * first (`surfaceAtlasDirectLightingUpdateFactor` 32 and `surfaceAtlasRadiosityUpdateFactor` 64 divide the atlas's
 * texels by the factor, over `surfaceAtlasLightingUpdateSpeed` 1; `surfaceAtlasLightingForceFullUpdate` lights all of
 * them every image): a page's age counts four times faster than its distance from the eye slows it (the first
 * clipmap's half side, 1 over 1 + the distance over it), twice as fast within
 * `surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize` (500) centimetres of the view's frustum, -1 never, and at
 * the greatest speed, 4, for a page the rays read at its finest level in the last two images
 * (`surfaceAtlasLightingFeedback`, on, where the scene has acceleration structures).
 * The direct light (`surfaceAtlasDirectLighting`, on) goes to each tile of 8 × 8 texels from at most
 * `surfaceAtlasDirectLightingMaxLightsPerTile` (8, raised to a power of two) lights, those of the most
 * luminance at the tile's depth range. The tiles of each light are gathered into a run of their own before the shadow masks and the
 * light patterns are made over them; `surfaceAtlasDirectLightingBatchShadows` (2, from 0 to 2) at 2 runs the point lights', the spots'
 * and the rectangles' tiles each of their type, a sun's and those of a light whose function the atlas holds no slot of still each of
 * their light; at 0 and 1 every light has a run. Where the scene has acceleration structures
 * (`surfaceAtlasDirectLightingHardwareRayTracing`, on) the shadow of a texel is a mask a light keeps for the
 * tile (a factor of 7 bits and whether it is settled), its light pattern and clouds' shade first, then one ray
 * through the scene's triangles for each texel whose mask is not settled: started off the texel by
 * `surfaceAtlasDirectLightingHardwareRayTracingShadowRayBias` (1) centimetres, three times that where the
 * surface grazes the light, a lamp's ray ending `surfaceAtlasDirectLightingHardwareRayTracingEndBias` (1) short of it,
 * culling the front faces of the primitives that are not two-sided unless
 * `surfaceAtlasDirectLightingHardwareRayTracingForceTwoSided` (off) makes all so, and stopping after
 * `surfaceAtlasHardwareRayTracingMaxIterations` (8192) triangles, a trace that stopped counting as a hit (a ray through
 * the scene's triangles that stops with none is a black hit). A tile
 * whose texels all saw a light, or all lay in its shadow, at its last update (adaptive tracing,
 * `surfaceAtlasDirectLightingHardwareRayTracingAdaptiveShadowTracing`, on) traces one texel in each quad of
 * four, a different one each update, and gives the quad its answer. With `surfaceAtlasDirectLightingStochastic` (off) a texel
 * is lit by `surfaceAtlasDirectLightingStochasticSamplePerTexel` (1, from 1 to 4, 3 taken as 4) lights picked among those of its tile, each with a
 * chance proportional to the logarithm of one plus the luminance it would give (a light under
 * `surfaceAtlasDirectLightingStochasticMinWeight` (0.001) is never picked), weighted so that the mean is the light of all
 * of them, and only the picked ones are traced; the result is blended over the images
 * (`surfaceAtlasDirectLightingStochasticTemporal`, on) for at most
 * `surfaceAtlasDirectLightingStochasticTemporalMaxFramesAccumulated` (12) images, the history held to within
 * `surfaceAtlasDirectLightingStochasticTemporalNeighborhoodClampScale` (2) standard deviations of the texel's 5 × 5 neighbours.
 * Without acceleration structures, or with that
 * option off, the shadow is one ray through the world field, started
 * off the texel by `surfaceAtlasDirectLightingGlobalSdfShadowRayBias` (1) voxels, more where the surface grazes
 * the light, except for a sun with shadows while `surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs` is on (off by default): its ray is traced through the
 * distance fields of the meshes the imprints' volume reaches, started off the texel by `surfaceAtlasDirectLightingMeshSdfShadowRayBias` (2) centimetres, three times
 * that where the surface grazes the light; the lights wear the clouds' shade unless `surfaceAtlasDirectLightingCloudTransmittance` is off. The
 * indirect light (`surfaceAtlasRadiosity`, on) is a probe every `surfaceAtlasRadiosityProbeSpacing` (4, a power
 * of two to 8) texels tracing a hemisphere of `surfaceAtlasRadiosityHemisphereProbeResolution` (4) rays along a
 * side — `surfaceAtlasLightingQuality` (1, to 6) multiplies it by its square root to 4 and, from 6, halves the
 * spacing — through the global field from `surfaceAtlasRadiosityDistanceFieldSurfaceBias` (10) centimetres, the
 * surface that hit read at its final light, the sky where nothing was met. Where the scene has acceleration
 * structures (`surfaceAtlasRadiosityHardwareRayTracing`, on) the rays go through the scene's triangles instead: off
 * the texel along its normal by `surfaceAtlasRadiosityHardwareRayTracingNormalBias` (0.1) centimetres, from
 * `surfaceAtlasRadiosityHardwareRayTracingBias` (0.1) along the ray, passing the translucent primitives, the imprints of
 * the primitive hit read at the hit point and the hit's normal facing the ray, projected by at most
 * `surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias` (10) centimetres, and no light taken from a hit nearer than
 * `surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas` (10), nor from the back face of a one-sided primitive.
 * `surfaceAtlasHardwareRayTracingAvoidSelfIntersections` (3) keeps a ray from the faces of the geometry it starts on,
 * where the triangles differ from the imprints' surface: 0 culls the back faces, 1 traces again from past a back face
 * nearer than `surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance` (5) centimetres or a two-sided hit nearer than
 * `surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance` (1), 2 passes such hits as it traverses, 3 takes 2 (the
 * traversal here is inline). Every ray through the scene's triangles — the view probes', the probe cache's, the reflections', the surface atlas's — leaves out the
 * primitives flagged translucent while `surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest` (on) tests the visibility of the mesh sections; off, it meets those of a mesh that has an opaque primitive as opaque ones. A mesh all of whose primitives are translucent is left out of every such ray, whatever that option is. The primitives of a sky material (`sky`) are left out of them too while `rayTracingExcludeSky` (on) is on, the path tracer's rays excepted. Each image leaves out of the scene the rays go through the placements it culls
 * (`rayTracingCulling`, 3, from 0 to 3): 0 none, 1 those behind the camera that are far and small, 2 all that are both far and
 * small, 3 all that are far or small. A placement is far when its distance to the eye — to its box, or to its sphere where
 * `rayTracingCullingUseDistanceToBox` is off — exceeds `rayTracingCullingRadius` (30000) centimetres, and small when its
 * sphere subtends under `rayTracingCullingAngle` (1) degrees; a placement nearer than its least draw distance is culled too
 * (`rayTracingCullingUseMinDrawDistance`, on). The screen's far trace of a reflection begins at that radius, nowhere with no
 * culling. No ray is brighter than
 * `surfaceAtlasRadiosityMaxRayIntensity` (40) times the exposure; a probe's rays are filtered with those of its
 * neighbours' probes (`surfaceAtlasRadiositySpatialFilterProbes`, on, a kernel of
 * `surfaceAtlasRadiositySpatialFilterProbesKernelSize` 1: 0 none, 1 four neighbours, 2 thirteen) unless they lie
 * off the texel's plane (`surfaceAtlasRadiosityProbePlaneWeighting`, on, at
 * `surfaceAtlasRadiosityProbePlaneWeightingDepthScale` -100) or, with `surfaceAtlasRadiosityProbeOcclusion` (off, for
 * the rays through the scene's triangles alone) on, unless the surface its rays met along the line to the texel lies nearer
 * than the texel, at a strength `surfaceAtlasRadiosityProbeOcclusionStrength` (0.5, held from 0 to 1: 0 none, 1 stops all leaking
 * at the price of self-occlusion), and a texel is the four nearest probes' harmonics
 * (a probe jitters over the images), blended into the last images' (`surfaceAtlasRadiosityTemporal`, on, the
 * last `surfaceAtlasRadiosityTemporalMaxFramesAccumulated` 4; `surfaceAtlasRadiosityTemporalFixedJitterIndex` -1
 * jitters, else the jitter is held). A texel's final light is its albedo over π times the direct and indirect
 * light, plus its emission.
 *
 * THE FEEDBACK. A ray that hits a imprint reads its finest page that is in the atlas; with
 * `surfaceAtlasFeedback` (on) it also tells which finer page it would have read: one report in each
 * tile of `surfaceAtlasFeedbackTileSize` (16) pixels a side, for the level the ray's cone would fill.
 * A page is requested when more than
 * `surfaceAtlasFeedbackMinPageHits` (1; DEVIATION, declared: the reference's is 16) reports named it in an image, a mapped page being kept by a single one, and at most
 * `surfaceAtlasFeedbackUniqueElements` (1024) pages are told in an image. The level a ray tells is the one its cone
 * calls for plus `surfaceAtlasFeedbackResLevelBias` (-0.5, half a level coarser), or `surfaceAtlasFeedbackHiResLevelBias` (1, a level finer;
 * DEVIATION, declared: the reference has one number) for a ray that reads the finest pages (`reflectionHiResSurface`).
 * Both deviations for what a pane mirrors: a small pane sends a far surface few reports, and at the reference's numbers its imprint stayed so coarse
 * that the thin bars of a facade fell between its texels and showed as a few wide ones (measured against a camera placed behind the wall as
 * the pane's mirror: a tower's grid has its true pitch at these numbers alone).
 *
 * THE DEBUG TABLES. `surfaceAtlasLightingStats` (0) writes over the image the table of one update of the lighting: 1 the
 * direct light's, 2 the indirect's — the histogram of the tiles by priority bucket, the bucket the budget ends in and its tiles, the
 * pages and the tiles the image lights —, 3 the lights the direct update gathers (batched and standalone, rect, light patterns, IES), the atlas and the update's size, the trace method and count and the imprints and tiles it lights, `surfaceAtlasSceneStats` (off) the counts of the placements, mesh imprints and imprints in the scene,
 * `surfaceAtlasVisualizePrimitiveGroups` (off) the box of every placement that has mesh imprints, `surfaceAtlasViewImprints` (off) the box of every imprint the direct update lights, `surfaceAtlasViewTiles` (off) the box of every tile it lights,
 * and `surfaceAtlasCursorImprint` (off) the imprint under the cursor (`debugCursorX`, `debugCursorY`): its box in red, the tile under the cursor in purple and a preview of the imprint's layer `surfaceAtlasCursorImprintLayer` (3, from 0 to 4),
 * and `surfaceAtlasRadiosityVisualizeProbes` (off) a sphere at each radiosity probe of the imprints, `surfaceAtlasRadiosityVisualizeProbeRadius` (10) centimetres across its radius, coloured by the light the probe's harmonics give along the sphere's normal,
 * and, with `surfaceAtlasRadiosityVisualizeProbesShowInvalid` (off), a pink sphere at each probe that lies on no surface. The diagnostic modes
 * `surface-atlas-direct-stats`, `surface-atlas-indirect-stats`, `surface-atlas-direct-lighting-stats`, `surface-atlas-scene-stats` and `surface-atlas-primitive-groups` show the same.
 */
// A spread at the top level is not pure to a bundler: marked so, a bundle that never reads the table drops it.
export const SURFACE_ATLAS_RULES = /* @__PURE__ */ (() => ({
  ...ATLAS_RULES,
  ...CAPTURE_RULES,
  ...FEEDBACK_RULES,
  ...UPDATE_RULES,
  ...DIRECT_LIGHT_RULES,
  ...RAY_CULLING_RULES,
  ...RADIOSITY_RULES,
  ...DEBUG_RULES,
}))()

/** The surface-atlas setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readSurfaceAtlasSetting = /* @__PURE__ */ contextReader(SURFACE_ATLAS_RULES)

/** The field of one setting of the surface atlas. */
export type SurfaceAtlasField = keyof typeof SURFACE_ATLAS_RULES

/** What a host writes for the surface atlas: any of its fields. */
export type SurfaceAtlasOptions = SettingOptions<typeof SURFACE_ATLAS_RULES>

/** The surface atlas's settings as resolved. */
export type SurfaceAtlasSettings = SettingValues<typeof SURFACE_ATLAS_RULES>
