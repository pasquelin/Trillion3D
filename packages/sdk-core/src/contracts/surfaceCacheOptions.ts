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
    /** The side in texels of the atlas that holds the captured surface of the meshes' cards (4096
     *  by default), cut into pages of 128; times surfaceCacheResolution, the pages along a side are
     *  used from 1 to 64 (a count outside is clamped to it). Takes a whole number of at least 1.
     *  @defaultValue 4096 */
    surfaceCacheAtlasSize: count('surfaceCacheAtlasSize', 4096, 1),
    /** A factor from 0.5 to 1 on the atlas's pages along a side, and on the resolutions of the
     *  cards (1 by default): a smaller one keeps the surface at lower detail in less memory. Takes
     *  a number from 0.5 to 1. @defaultValue 1 */
    surfaceCacheResolution: number('surfaceCacheResolution', 1, [0.5, 1]),
    /** Divides the least resolution a card is kept at, from 0.125 to 8 (1 by default): a higher
     *  detail keeps smaller cards, a lower one fewer. Takes a number from 0.125 to 8. @defaultValue
     *  1 */
    surfaceCacheSceneDetail: number('surfaceCacheSceneDetail', 1, [0.125, 8]),
    /** A card's resolution along its longer side, before its limits, is this number (100 by
     *  default) times its larger half side over the eye's distance from it, a metre at least. Takes
     *  a finite number of at least 0. @defaultValue 100 */
    surfaceCacheCardTexelDensityScale: nonNegative('surfaceCacheCardTexelDensityScale', 100),
    /** The least resolution, in texels along the longer side, at which a card is kept (2 by
     *  default; resolutions are powers of two, so a card is kept when its resolution reaches it).
     *  Takes a whole number of at least 0. @defaultValue 2 */
    surfaceCacheCardMinResolution: count('surfaceCacheCardMinResolution', 2, 0),
    /** The least resolution an orthographic view keeps a card at, in place of
     *  surfaceCacheCardMinResolution, where it is above 0 (1 by default); 0 takes the plain one.
     *  Takes a whole number of at least 0. @defaultValue 1 */
    surfaceCacheOrthographicCardMinResolution: count(
      'surfaceCacheOrthographicCardMinResolution',
      1,
      0,
    ),
    /** The greatest resolution, in texels along the longer side, of a card, from 1 to 2048 (512 by
     *  default); halved for a fast camera and scaled by the atlas's factor. Takes a whole number
     *  from 1 to 2048. @defaultValue 512 */
    surfaceCacheCardMaxResolution: integer('surfaceCacheCardMaxResolution', 512, [1, 2048]),
    /** The most texels per unit of a card's larger half side its resolution reaches, whatever the
     *  distance (0.2 by default). Takes a finite number of at least 0. @defaultValue 0.2 */
    surfaceCacheCardMaxTexelDensity: nonNegative('surfaceCacheCardMaxTexelDensity', 0.2),
    /** From 1 on, every card is given this many texels along its longer side, before the greatest
     *  resolution holds it, whatever its size and its distance, for debugging (-1 by default: the
     *  resolution follows the distance). @defaultValue -1 */
    surfaceCacheCardFixedDebugResolution: number('surfaceCacheCardFixedDebugResolution', -1, ANY),
    /** Centimetres: the area a mesh's largest face must exceed to get cards is this squared, a
     *  fifth of that for an emissive mesh (10 by default); a card whose face is under it is left
     *  out too. Takes a finite number of at least 0. @defaultValue 10 */
    surfaceCacheMeshCardsMinSize: nonNegative('surfaceCacheMeshCardsMinSize', 10),
    /** Whether a card whose face is under that area is left out of its mesh (on by default); off, a
     *  mesh keeps all its cards, 32 at most. @defaultValue true */
    surfaceCacheMeshCardsCullFaces: flag('surfaceCacheMeshCardsCullFaces', true),
    /** Whether a mesh a world cut at run time, which no compiler gave cards, gets six axis-aligned
     *  cards from its bounds, each a little deeper than the bounds and its hits accepted though
     *  they match the surface badly (true by default); off, such a mesh is seen by the screen alone
     *  in the rays that leave it. @defaultValue true */
    runtimeMeshCards: flag('runtimeMeshCards', true),
  }))()

/** How the cards' surface is captured into the atlas, kept and given up. */
const CAPTURE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Centimetres added to the distance past which a card is not kept, the longest of a reflected
     *  ray and the half side of the global distance field's outermost clipmap (0 by default).
     *  @defaultValue 0 */
    surfaceCacheCardCaptureMargin: number('surfaceCacheCardCaptureMargin', 0, ANY),
    /** Divides the error the cards' pages are drawn at, one of their own pixels, or the view's
     *  pixel error where it is under one: above 1 they are drawn from finer clusters, under 1 from
     *  coarser ones (1 by default). Takes a finite number above 0. @defaultValue 1 */
    surfaceCacheCaptureLodScaleFactor: positive('surfaceCacheCaptureLodScaleFactor', 1),
    /** The images after which a finer page that no ray read leaves the atlas (256 by default); the
     *  coarsest level of a wanted card never leaves. Takes a whole number of at least 0.
     *  @defaultValue 256 */
    surfaceCacheNumFramesToKeepUnusedPages: count('surfaceCacheNumFramesToKeepUnusedPages', 256, 0),
    /** Whether the atlas keeps its albedo, normal and emission in block-compressed textures (BC7,
     *  BC5, BC6H), a quarter of the memory of those layers (1 by default): 0 never; 1 and 2 write
     *  the blocks to a buffer and copy them in (WebGPU has no view of another format to write
     *  through), where the device has texture-compression-bc and uncompressed elsewhere. Takes a
     *  whole number from 0 to 2. @defaultValue 1 */
    surfaceCacheCompress: integer('surfaceCacheCompress', 1, [0, 2]),
    /** The cards an image captures at most, the nearest first (300 by default); the cards of twice
     *  as many meshes are added in an image. Takes a whole number of at least 0. @defaultValue
     *  300 */
    surfaceCacheCardCapturesPerFrame: count('surfaceCacheCardCapturesPerFrame', 300, 0),
    /** The atlas's texels over the texels of the atlas the captured pages are drawn in (64 by
     *  default, from 1 to 1024), which is never smaller than one card of the greatest resolution.
     *  Takes a whole number from 1 to 1024. @defaultValue 64 */
    surfaceCacheCardCaptureFactor: integer('surfaceCacheCardCaptureFactor', 64, [1, 1024]),
    /** The meshes whose cards an image removes at most (512 by default). Takes a whole number of at
     *  least 0. @defaultValue 512 */
    surfaceCacheRemovesPerFrame: count('surfaceCacheRemovesPerFrame', 512, 0),
    /** Whether a pass of the GPU decides which meshes get cards and which lose them, instead of the
     *  CPU testing each mesh in turn (off by default; work in progress). @defaultValue false */
    surfaceCacheGpuDrivenUpdate: flag('surfaceCacheGpuDrivenUpdate', false),
    /** Centimetres: a view drawn beside the main one that has drawn is a streaming view, whose eye
     *  the cards are kept for too (the nearest eye first) when it lies this far (100 by default, a
     *  metre) or more from the eyes already held; at most two eyes are held. Takes a whole number
     *  of at least 0. @defaultValue 100 */
    surfaceCacheViewOriginDistanceThreshold: count(
      'surfaceCacheViewOriginDistanceThreshold',
      100,
      0,
    ),
    /** Whether the eye the cards are kept for follows the camera (on by default); off, it stays
     *  where the camera was when it turned off, for debugging. @defaultValue true */
    surfaceCacheUpdateViewOrigin: flag('surfaceCacheUpdateViewOrigin', true),
    /** The share of an image's captures spent capturing pages again, the oldest first, to follow
     *  changes of the materials, from 0 to 1 (0.125 by default); 0 never captures a page again.
     *  Takes a number from 0 to 1. @defaultValue 0.125 */
    surfaceCacheCardCaptureRefreshFraction: number(
      'surfaceCacheCardCaptureRefreshFraction',
      0.125,
      [0, 1],
    ),
    /** Whether a change of a mesh's surface can ask for its pages to be captured again at once (on
     *  by default). @defaultValue true */
    surfaceCacheCardCaptureEnableInvalidation: flag(
      'surfaceCacheCardCaptureEnableInvalidation',
      true,
    ),
    /** Whether cards of one mesh with the same materials, facing the same way and of the same
     *  proportions copy the capture of one another (on by default). @defaultValue true */
    surfaceCacheAllowCardSharing: flag('surfaceCacheAllowCardSharing', true),
    /** Whether a card that lowers its resolution takes its texels from its own finer ones rather
     *  than capturing again (on by default). @defaultValue true */
    surfaceCacheAllowCardDownsampleFromSelf: flag('surfaceCacheAllowCardDownsampleFromSelf', true),
    /** Whether the light a card held is carried into its pages when they are captured again or made
     *  anew, which the radiosity's accumulation over images needs (on by default). @defaultValue
     *  true */
    surfaceCacheResampleLighting: flag('surfaceCacheResampleLighting', true),
    /** Whether a captured page widens its data by a texel, for a better coverage at the price of
     *  data that may be inexact: 0 never (default), 1 only the cards made from the bounds of a
     *  skinned mesh of which a quarter of the triangles at least are two-sided (the scene has no
     *  such cards, so 1 widens no page), 2 all. Takes a whole number from 0 to 2. @defaultValue
     *  0 */
    surfaceCacheDilationMode: integer('surfaceCacheDilationMode', 0, [0, 2]),
    /** Raises the luminance of the albedo a read of the cards returns to the power of one over this
     *  number, never to one, from 1 to 4 (1 by default, none): a dark surface then bounces more
     *  light. Takes a number from 1 to 4. @defaultValue 1 */
    surfaceCacheDiffuseColorBoost: number('surfaceCacheDiffuseColorBoost', 1, [1, 4]),
    /** Whether the cards follow a camera that moves fast, at lower quality (off by default): the
     *  density of the cards falls to a fifth, their greatest resolution is halved and the captures
     *  an image may make are doubled. @defaultValue false */
    surfaceCacheFastCameraMode: flag('surfaceCacheFastCameraMode', false),
    /** Whether the whole surface cache is emptied every image and the cap on the captures of an
     *  image lifted, so that every card is captured again each image, for debugging (off by
     *  default; it is slow). @defaultValue false */
    surfaceCacheRecaptureEveryFrame: flag('surfaceCacheRecaptureEveryFrame', false),
    /** Whether the atlas and every captured card are emptied, once each time this is turned on, for
     *  debugging (off by default). @defaultValue false */
    surfaceCacheReset: flag('surfaceCacheReset', false),
    /** Empties the atlas and every captured card every this many images, for debugging (0 by
     *  default: never). Takes a whole number of at least 0. @defaultValue 0 */
    surfaceCacheResetEveryNthFrame: count('surfaceCacheResetEveryNthFrame', 0, 0),
    /** Whether every optional page, those the feedback asked for, leaves the atlas, once each time
     *  this is turned on, for debugging (off by default); the coarsest level of each card stays.
     *  @defaultValue false */
    surfaceCacheForceEvictHiResPages: flag('surfaceCacheForceEvictHiResPages', false),
  }))()

/** The feedback with which the rays that read the cards ask for finer pages. */
const FEEDBACK_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the rays that read the cards tell which finer pages they would have read, so that
     *  those are captured (on by default); off, only the coarsest level of each card is in the
     *  atlas. @defaultValue true */
    surfaceCacheFeedback: flag('surfaceCacheFeedback', true),
    /** The rays tell one page in each tile of this many pixels a side (16 by default, from 1 to
     *  256, raised to a power of two); a finer page is not given up for room until no ray read it
     *  for as many images as a tile has pixels. Takes a whole number from 1 to 256. @defaultValue
     *  16 */
    surfaceCacheFeedbackTileSize: integer('surfaceCacheFeedbackTileSize', 16, [1, 256]),
    /** The reports a page must exceed in an image to be requested (1 by default). Takes a finite
     *  number of at least 0. @defaultValue 1 */
    surfaceCacheFeedbackMinPageHits: nonNegative('surfaceCacheFeedbackMinPageHits', 1),
    /** The pages the rays tell at most in an image (1024 by default, from 1 to 16384, raised to a
     *  power of two). Takes a whole number from 1 to 16384. @defaultValue 1024 */
    surfaceCacheFeedbackUniqueElements: integer(
      'surfaceCacheFeedbackUniqueElements',
      1024,
      [1, 16384],
    ),
    /** Levels added to the one a ray's cone calls for when it tells which finer page it would have
     *  read (-0.5 by default); lower asks coarser pages, higher finer ones. @defaultValue -0.5 */
    surfaceCacheFeedbackResLevelBias: number('surfaceCacheFeedbackResLevelBias', -0.5, ANY),
    /** Levels added in its place for a ray that reads the finest pages, a reflected ray (1 by
     *  default, a declared deviation from the reference, so what a pane mirrors keeps its thin
     *  bars). @defaultValue 1 */
    surfaceCacheFeedbackHiResLevelBias: number('surfaceCacheFeedbackHiResLevelBias', 1, ANY),
  }))()

/** How much of the cache's light an image updates, and which part of it first. */
const UPDATE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The atlas's texels over the texels of it an image lights directly (32 by default, from 1 to
     *  1024), the pages left longest unlit first; divided by surfaceCacheLightingUpdateSpeed. Takes
     *  a whole number from 1 to 1024. @defaultValue 32 */
    surfaceCacheDirectLightingUpdateFactor: integer(
      'surfaceCacheDirectLightingUpdateFactor',
      32,
      [1, 1024],
    ),
    /** The atlas's texels over the texels of it an image gives indirect light (64 by default, from
     *  1 to 1024); divided by surfaceCacheLightingUpdateSpeed. Takes a whole number from 1 to 1024.
     *  @defaultValue 64 */
    surfaceCacheRadiosityUpdateFactor: integer('surfaceCacheRadiosityUpdateFactor', 64, [1, 1024]),
    /** A multiplier of how many texels an image lights, from 0.5 to 16 (1 by default): the update
     *  factors are divided by it. Takes a number from 0.5 to 16. @defaultValue 1 */
    surfaceCacheLightingUpdateSpeed: number('surfaceCacheLightingUpdateSpeed', 1, [0.5, 16]),
    /** The quality of the surface cache's lighting, from 0.5 to 6 (1 by default): the side of a
     *  radiosity probe's hemisphere is multiplied by its square root, held to 16, and from 6 on the
     *  probes lie twice as close. Takes a number from 0.5 to 6. @defaultValue 1 */
    surfaceCacheLightingQuality: number('surfaceCacheLightingQuality', 1, [0.5, 6]),
    /** Whether every image lights every texel of the surface cache, for debugging (off by default).
     *  @defaultValue false */
    surfaceCacheLightingForceFullUpdate: flag('surfaceCacheLightingForceFullUpdate', false),
    /** Whether the surface cache is frozen, for debugging (off by default): no card is captured, no
     *  old page leaves the atlas, neither update lights a tile, the rays tell no feedback, and the
     *  update clock stops (as surfaceCacheFreezeUpdateFrame does); what the cache held is kept as
     *  it is. @defaultValue false */
    surfaceCacheFreeze: flag('surfaceCacheFreeze', false),
    /** Whether the update clock stops and the pages keep no record of being lit, so that every
     *  image updates the same subset of the surface cache, for debugging and profiling (0 by
     *  default: any other number freezes). Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 0 */
    surfaceCacheFreezeUpdateFrame: integer('surfaceCacheFreezeUpdateFrame', 0, INT32_RANGE),
    /** Centimetres: a page within this of the view's frustum is lit twice as soon (500 by default);
     *  -1 never. @defaultValue 500 */
    surfaceCacheLightingMaxDistanceFromFrustumToPrioritize: number(
      'surfaceCacheLightingMaxDistanceFromFrustumToPrioritize',
      500,
      ANY,
    ),
    /** Whether a page the rays read at its finest level in the last two images is lit at the
     *  greatest update speed, 4, whatever its distance and place in the view (on by default); it
     *  applies only where the scene has acceleration structures. @defaultValue true */
    surfaceCacheLightingFeedback: flag('surfaceCacheLightingFeedback', true),
    /** Whether a big change of the lighting is detected and followed at once (on by default): where
     *  the colour of the first directional light that lights the indirect light, or of the sky
     *  light, grows or shrinks by more than four times from one image to the next, every world
     *  probe is given back and the cells the image reads take new ones, all traced in that image at
     *  no budget, and the screen probes drop their history for that image; off, the probes and the
     *  screen probes follow it at their budget alone. @defaultValue true */
    surfaceCachePropagateGlobalLightingChange: flag(
      'surfaceCachePropagateGlobalLightingChange',
      true,
    ),
  }))()

/** The direct light of the cache's texels, its shadows traced through the global field or the scene's triangles. */
const DIRECT_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the lights light the surface cache directly (on by default); off, its direct light
     *  stays at nothing. @defaultValue true */
    surfaceCacheDirectLighting: flag('surfaceCacheDirectLighting', true),
    /** The most lights that light a tile of 8 × 8 texels, those of the most luminance at the tile's
     *  depth range (8 by default, from 1 to 32, raised to a power of two). Takes a whole number
     *  from 1 to 32. @defaultValue 8 */
    surfaceCacheDirectLightingMaxLightsPerTile: integer(
      'surfaceCacheDirectLightingMaxLightsPerTile',
      8,
      [1, MAX_LIGHTS_PER_TILE],
    ),
    /** Whether a tile of 8 × 8 texels bounds its box by the depths of the texels that hold a
     *  surface when the lights that reach it are culled (on by default); off, the box spans the
     *  card's whole depth, so more lights reach it and the most luminous are kept among them.
     *  @defaultValue true */
    surfaceCacheDirectLightingCullToTileDepthRange: flag(
      'surfaceCacheDirectLightingCullToTileDepthRange',
      true,
    ),
    /** How the light tiles — a tile of 8 × 8 texels and a light that reaches it — are gathered
     *  before the shadow masks are made over them, from 0 to 2 (2 by default): at 2 the point
     *  lights', the spots' and the rectangles' tiles are each gathered by their type, one run for
     *  all the lights of a type; at 0 and 1 each light's tiles are a run of their own. Takes a
     *  whole number from 0 to 2. @defaultValue 2 */
    surfaceCacheDirectLightingBatchShadows: integer(
      'surfaceCacheDirectLightingBatchShadows',
      2,
      [0, 2],
    ),
    /** Voxels of the global distance field the shadow ray of a light starts off a texel by (1 by
     *  default), three times that where the surface grazes the light, and a lamp's ray stops short
     *  of it by the same. Takes a finite number of at least 0. @defaultValue 1 */
    surfaceCacheDirectLightingGlobalSdfShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingGlobalSdfShadowRayBias',
      1,
    ),
    // Off, where the reference's is on: a mesh's coarse field shadows the mesh's own surface under a low sun, and the street then loses half of its bounce (declared, 2026-11-01).
    /** Whether the shadow of a sun on the cards, where the scene has no acceleration structures, is
     *  traced through the distance fields of the meshes the cards' volume reaches rather than
     *  through the lower resolution global field (off by default: a low sun's ray reads its own
     *  surface in a mesh's coarse field). @defaultValue false */
    surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs: flag(
      'surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs',
      false,
    ),
    /** Centimetres the shadow ray of a sun traced through the meshes' fields starts off a texel by
     *  (2 by default), three times that where the surface grazes the light. Takes a finite number
     *  of at least 0. @defaultValue 2 */
    surfaceCacheDirectLightingMeshSdfShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingMeshSdfShadowRayBias',
      2,
    ),
    /** Whether the lights wear the clouds' shade in the surface cache (on by default).
     *  @defaultValue true */
    surfaceCacheDirectLightingCloudTransmittance: flag(
      'surfaceCacheDirectLightingCloudTransmittance',
      true,
    ),
    // Off, where the reference's is on: WebGPU traces the triangles by a tree walked in compute,
    // many times the field's march, which a project asks for (as the reflections' mirror rays).
    /** Whether the shadows of the lights on the surface cache are traced through the scene's
     *  triangles, once for each texel whose light-function and cloud mask does not settle it: on
     *  WebGPU a tree walked in compute, many times the cost of the field's march, so off by
     *  default; off, or where the scene has no acceleration structures, each light's shadow is one
     *  ray through the global distance field. @defaultValue false */
    surfaceCacheDirectLightingHardwareRayTracing: gatedFlag(
      'surfaceCacheDirectLightingHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Centimetres a shadow ray of the traced direct light starts off its texel (1 by default),
     *  three times that where the surface grazes the light. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    surfaceCacheDirectLightingHardwareRayTracingShadowRayBias: nonNegative(
      'surfaceCacheDirectLightingHardwareRayTracingShadowRayBias',
      1,
    ),
    /** Centimetres a shadow ray of the traced direct light stops short of the lamp it goes to (1 by
     *  default), so that the proxy of the lamp's own mesh does not shadow it. Takes a finite number
     *  of at least 0. @defaultValue 1 */
    surfaceCacheDirectLightingHardwareRayTracingEndBias: nonNegative(
      'surfaceCacheDirectLightingHardwareRayTracingEndBias',
      1,
    ),
    /** Whether a tile that every texel saw a light at, or none did, at its last update traces one
     *  texel of each quad of four, a different one at each update, and gives the quad its answer
     *  (on by default); off, every texel traces. @defaultValue true */
    surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing: flag(
      'surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing',
      true,
    ),
    /** Whether the shadow rays of the traced direct light take every primitive as two-sided, so
     *  that none of its front faces is culled (off by default: the front faces of a primitive that
     *  is not two-sided are culled); on is faster and may differ from the cards. @defaultValue
     *  false */
    surfaceCacheDirectLightingHardwareRayTracingForceTwoSided: flag(
      'surfaceCacheDirectLightingHardwareRayTracingForceTwoSided',
      false,
    ),
    /** Whether, where the shadows of the cache's direct light are traced through the scene's
     *  triangles, each texel is lit by a few lights picked at random among those of its tile and
     *  only those are traced, the result blended over the images (off by default; experimental).
     *  @defaultValue false */
    surfaceCacheDirectLightingStochastic: flag('surfaceCacheDirectLightingStochastic', false),
    /** Whether the stochastic direct light is blended over the images (on by default).
     *  @defaultValue true */
    surfaceCacheDirectLightingStochasticTemporal: flag(
      'surfaceCacheDirectLightingStochasticTemporal',
      true,
    ),
    /** The images the stochastic direct light is blended over at most (12 by default): fewer ghost
     *  less and are noisier. Takes a finite number of at least 0. @defaultValue 12 */
    surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated: nonNegative(
      'surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated',
      12,
    ),
    /** How many standard deviations of the 5 × 5 neighbours of a texel its history may be from
     *  their mean (2 by default): more ghosts more and blends more smoothly. Takes a finite number
     *  of at least 0. @defaultValue 2 */
    surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale: nonNegative(
      'surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale',
      2,
    ),
    /** The lights picked for each texel by the stochastic direct light (1 by default, from 1 to 4;
     *  3 is taken as 4). Takes a whole number from 1 to 4. @defaultValue 1 */
    surfaceCacheDirectLightingStochasticSamplePerTexel: integer(
      'surfaceCacheDirectLightingStochasticSamplePerTexel',
      1,
      [1, 4],
    ),
    /** The weight under which the stochastic direct light never picks a light for a texel (0.001 by
     *  default), the logarithm of one plus the luminance the light gives it. Takes a finite number
     *  of at least 0. @defaultValue 0.001 */
    surfaceCacheDirectLightingStochasticMinWeight: nonNegative(
      'surfaceCacheDirectLightingStochasticMinWeight',
      0.001,
    ),
    /** The triangles a ray through the scene's triangles may test before it stops (8192 by default,
     *  at least 1); a shadow ray that stopped counts as blocked, a radiosity ray that stopped is a
     *  black hit where it had met nothing, and a hit that brings no light where it had met a
     *  surface. Takes a whole number of at least 1. @defaultValue 8192 */
    surfaceCacheHardwareRayTracingMaxIterations: count(
      'surfaceCacheHardwareRayTracingMaxIterations',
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
     *  faster): on, no ray of the screen probes, the radiance cache, the reflections, the shadows
     *  or the radiosity meets a sky dome; off, they meet it. @defaultValue true */
    rayTracingExcludeSky: flag('rayTracingExcludeSky', true),
  }))()

/** The indirect light: the probes, their rays through the global field or the scene's triangles, their filter and their
 *  blend over the images. */
const RADIOSITY_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the surface cache gathers its own light from itself, the multiple bounces of diffuse
     *  light (on by default). @defaultValue true */
    surfaceCacheRadiosity: flag('surfaceCacheRadiosity', true),
    /** Texels between two radiosity probes (4 by default, from 1 to 8, raised to a power of two).
     *  Takes a whole number from 1 to 8. @defaultValue 4 */
    surfaceCacheRadiosityProbeSpacing: integer('surfaceCacheRadiosityProbeSpacing', 4, [1, 8]),
    /** Rays along a side of a radiosity probe's hemisphere (4 by default, from 1 to 16); a probe
     *  traces its square. Takes a whole number from 1 to 16. @defaultValue 4 */
    surfaceCacheRadiosityHemisphereProbeResolution: integer(
      'surfaceCacheRadiosityHemisphereProbeResolution',
      4,
      [1, 16],
    ),
    /** Whether a radiosity probe's rays are filtered with its neighbours' (on by default): less
     *  noise, more leaking. @defaultValue true */
    surfaceCacheRadiositySpatialFilterProbes: flag(
      'surfaceCacheRadiositySpatialFilterProbes',
      true,
    ),
    /** The neighbours that filter a probe: 0 none, 1 four, 2 thirteen (1 by default); larger
     *  kernels leak more. Takes a whole number from 0 to 2. @defaultValue 1 */
    surfaceCacheRadiositySpatialFilterProbesKernelSize: integer(
      'surfaceCacheRadiositySpatialFilterProbesKernelSize',
      1,
      [0, 2],
    ),
    /** Whether a probe off the texel's plane is left out when probes are filtered and interpolated,
     *  which stops leaking (on by default). @defaultValue true */
    surfaceCacheRadiosityProbePlaneWeighting: flag(
      'surfaceCacheRadiosityProbePlaneWeighting',
      true,
    ),
    /** How far off its plane a probe may lie and still count (-100 by default); a higher value
     *  leaks more. @defaultValue -100 */
    surfaceCacheRadiosityProbePlaneWeightingDepthScale: number(
      'surfaceCacheRadiosityProbePlaneWeightingDepthScale',
      -100,
      ANY,
    ),
    /** Whether a radiosity probe is left out, when probes are filtered and interpolated, where the
     *  surface its own rays met along the line to the texel lies nearer than the texel, which
     *  reduces leaking (off by default; it needs the radiosity's rays cast through the scene's
     *  triangles, and the scene without acceleration structures has none). @defaultValue false */
    surfaceCacheRadiosityProbeOcclusion: flag('surfaceCacheRadiosityProbeOcclusion', false),
    /** How hard the probe occlusion cuts a probe off (0.5 by default), used from 0 to 1 (a value
     *  outside is clamped to it): 0 none, 1 attempts to stop all leaking but darkens a texel with
     *  its own surface, in between a trade-off; used only with surfaceCacheRadiosityProbeOcclusion.
     *  @defaultValue 0.5 */
    surfaceCacheRadiosityProbeOcclusionStrength: number(
      'surfaceCacheRadiosityProbeOcclusionStrength',
      0.5,
      ANY,
    ),
    /** The most a radiosity ray brings, in times the exposure (40 by default): it spares the
     *  surface cache small bright lights, at the price of some energy. Takes a number from 0 to
     *  1000000. @defaultValue 40 */
    surfaceCacheRadiosityMaxRayIntensity: number(
      'surfaceCacheRadiosityMaxRayIntensity',
      40,
      [0, 1000000],
    ),
    /** Centimetres along a radiosity ray before it can hit anything (10 by default, from 0 to
     *  1000). Takes a number from 0 to 1000. @defaultValue 10 */
    surfaceCacheRadiosityDistanceFieldSurfaceBias: number(
      'surfaceCacheRadiosityDistanceFieldSurfaceBias',
      10,
      [0, 1000],
    ),
    /** Centimetres a radiosity ray is moved off its texel along the normal and along the ray (5 by
     *  default, from 0 to 1000). Takes a number from 0 to 1000. @defaultValue 5 */
    surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias: number(
      'surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias',
      5,
      [0, 1000],
    ),
    // Off, where the reference's is on: the triangles' walk in compute, asked for by a project.
    /** Whether the radiosity's rays go through the scene's triangles: on WebGPU a tree walked in
     *  compute, many times the cost of the field's march, so off by default; off, or where the
     *  scene has no acceleration structures, they are marched through the global distance field.
     *  @defaultValue false */
    surfaceCacheRadiosityHardwareRayTracing: gatedFlag(
      'surfaceCacheRadiosityHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Centimetres along a radiosity ray before it can hit a triangle (0.1 by default), for
     *  triangles that differ from the cards' surface. Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    surfaceCacheRadiosityHardwareRayTracingBias: nonNegative(
      'surfaceCacheRadiosityHardwareRayTracingBias',
      0.1,
    ),
    /** Centimetres a radiosity ray through the scene's triangles is moved off its texel along the
     *  normal (0.1 by default). Takes a finite number of at least 0. @defaultValue 0.1 */
    surfaceCacheRadiosityHardwareRayTracingNormalBias: nonNegative(
      'surfaceCacheRadiosityHardwareRayTracingNormalBias',
      0.1,
    ),
    /** How a ray through the scene's triangles avoids the geometry it starts on (3 by default, from
     *  0 to 3): 0 culls the back faces of the primitives that are not two-sided, the fastest and
     *  with more leaking; 1 traces again from past a first hit that is such a back face nearer than
     *  surfaceCacheHardwareRayTracingSkipBackFaceHitDistance or a two-sided hit nearer than
     *  surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance; 2 passes those hits as the ray
     *  travels; 3 takes 2, the traversal being inline. Takes a whole number from 0 to 3.
     *  @defaultValue 3 */
    surfaceCacheHardwareRayTracingAvoidSelfIntersections: integer(
      'surfaceCacheHardwareRayTracingAvoidSelfIntersections',
      3,
      [0, 3],
    ),
    /** Centimetres under which a ray that avoids self-intersections passes the back face of a
     *  primitive that is not two-sided (5 by default), for triangles that do not match the cards'
     *  surface. Takes a finite number of at least 0. @defaultValue 5 */
    surfaceCacheHardwareRayTracingSkipBackFaceHitDistance: nonNegative(
      'surfaceCacheHardwareRayTracingSkipBackFaceHitDistance',
      5,
    ),
    /** Centimetres under which a ray that avoids self-intersections passes a hit on a two-sided
     *  primitive (1 by default), which the back-face rule cannot, as for foliage. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance: nonNegative(
      'surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance',
      1,
    ),
    /** Whether the rays through the scene's triangles test the visibility of the mesh sections
     *  (true by default): on, the translucent primitives are left out of every such ray — the
     *  screen probes', the radiance cache's, the reflections', the shadows' and the radiosity's —
     *  whatever else their mesh holds, at the cost of an extra test at each intersection; off, only
     *  a mesh all of whose primitives are translucent is left out, and the translucent primitives
     *  of a mesh that has an opaque one are met as opaque ones. @defaultValue true */
    surfaceCacheHardwareRayTracingMeshSectionVisibilityTest: flag(
      'surfaceCacheHardwareRayTracingMeshSectionVisibilityTest',
      true,
    ),
    /** Centimetres of a ray's hit distance from which the cards are read at the hit (10 by
     *  default); nearer, the hit brings no light, so that a texel does not light itself. Takes a
     *  finite number of at least 0. @defaultValue 10 */
    surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache: nonNegative(
      'surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache',
      10,
    ),
    /** Centimetres a texel of a card may lie from the point a ray hit and still be read for it (10
     *  by default): more mends triangles that differ from the cards' surface, and leaks more. Takes
     *  a finite number of at least 0. @defaultValue 10 */
    surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias: nonNegative(
      'surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias',
      10,
    ),
    /** Whether radiosity is blended over the images (on by default): more quality, and the light
     *  follows a change later. @defaultValue true */
    surfaceCacheRadiosityTemporal: flag('surfaceCacheRadiosityTemporal', true),
    /** The images radiosity blends, and the length of the probes' jitter pattern (4 by default,
     *  from 1 to 255): fewer follow a change of light faster, and flicker more. Takes a whole
     *  number from 1 to 255. @defaultValue 4 */
    surfaceCacheRadiosityTemporalMaxFramesAccumulated: integer(
      'surfaceCacheRadiosityTemporalMaxFramesAccumulated',
      4,
      [1, 255],
    ),
    /** From 0 on, the probes' jitter is this index held, for debugging (-1 by default: it moves).
     *  Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    surfaceCacheRadiosityTemporalFixedJitterIndex: integer(
      'surfaceCacheRadiosityTemporalFixedJitterIndex',
      -1,
      [-1, INT32_RANGE[1]],
    ),
  }))()

/** The surface cache's own debug tables and boxes, over the image. */
const DEBUG_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Writes over the image the table of one update of the surface cache's lighting, for debugging
     *  (0 by default, none): 1 the direct light's, 2 the indirect's, 3 the direct light's lights
     *  and atlas. Takes a whole number from 0 to 3. @defaultValue 0 */
    surfaceCacheLightingStats: integer('surfaceCacheLightingStats', 0, [0, 3]),
    /** Writes over the image the count of the placements that have cards, of the mesh cards and of
     *  the cards in the scene, for debugging (off by default). @defaultValue false */
    surfaceCacheSceneStats: flag('surfaceCacheSceneStats', false),
    /** Draws the box of every placement that has mesh cards, in white, for debugging (off by
     *  default). @defaultValue false */
    surfaceCacheVisualizePrimitiveGroups: flag('surfaceCacheVisualizePrimitiveGroups', false),
    /** Draws the box of every card the direct light update lights in this image, in green, for
     *  debugging (off by default); the card under the cursor (surfaceCacheCursorCard) is red.
     *  @defaultValue false */
    surfaceCacheViewCards: flag('surfaceCacheViewCards', false),
    /** Draws the box of every tile of 8 by 8 texels the direct light update lights in this image,
     *  in yellow, for debugging (off by default); the tile under the cursor
     *  (surfaceCacheCursorCard) is purple. @defaultValue false */
    surfaceCacheViewTiles: flag('surfaceCacheViewTiles', false),
    /** Finds the card under the cursor (debugCursorX, debugCursorY; nothing where none is set) with
     *  a ray through the scene, for debugging (off by default): draws its box in red, the tile of
     *  it under the cursor in purple, and, at the bottom left of the image, a preview of the card
     *  in a yellow frame showing the layer surfaceCacheCursorCardLayer. @defaultValue false */
    surfaceCacheCursorCard: flag('surfaceCacheCursorCard', false),
    /** The layer of the card under the cursor the preview shows (3 by default): 0 the albedo, 1 the
     *  normal, 2 the emission, 3 the direct light, 4 the indirect light. Takes a whole number from
     *  0 to 4. @defaultValue 3 */
    surfaceCacheCursorCardLayer: integer('surfaceCacheCursorCardLayer', 3, [0, 4]),
    /** Draws a sphere at each radiosity probe of the cards, over the image, for debugging (off by
     *  default): its colour is the light the probe's harmonics give along the normal of the sphere.
     *  @defaultValue false */
    surfaceCacheRadiosityVisualizeProbes: flag('surfaceCacheRadiosityVisualizeProbes', false),
    /** The radius, in centimetres, of the spheres surfaceCacheRadiosityVisualizeProbes draws (10 by
     *  default). Takes a finite number of at least 0. @defaultValue 10 */
    surfaceCacheRadiosityVisualizeProbeRadius: nonNegative(
      'surfaceCacheRadiosityVisualizeProbeRadius',
      10,
    ),
    /** Whether surfaceCacheRadiosityVisualizeProbes also draws the probes that lie on no surface,
     *  in pink (off by default). @defaultValue false */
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
