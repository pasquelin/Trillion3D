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
  rulesOf,
} from './settingRules.ts'

/** The most rays a light traces. */
export const SHADOW_RAY_COUNT_MAX = 16

/** The rays a trace that nothing averages takes (`pagedShadowEffectiveRays`): a frame with no temporal accumulation (a still capture, antialiasing that is not temporal) or a
 *  translucent fragment's own trace, which no mask denoise filters, where one ray (`shadowRayCountDirectional`, `shadowRayCountLocal`) would leave binary noise or a frozen
 *  pattern. A light of no ray (0, the default) keeps its filtered read, which holds no noise. */
export const PAGED_SHADOW_UNFILTERED_RAYS = 8

/** The clipmaps, the coarse pages, the marking of pages and the first person clipmap. */
const CLIPMAP_AND_MARKING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    // 3, finer than the reference's 6: its 1.28 m level steps a millimetre part's shadow over a pixel's width near the eye (declared).
    /** The finest level of a directional light's clipmap, a power of two of centimetres: level L
     *  covers a radius of 2^(L+1) cm (3, the default: 16 cm; 6 is 1.28 m). Takes a whole number
     *  from 0 to 30. @defaultValue 3 */
    shadowClipmapFirstLevel: integer('shadowClipmapFirstLevel', 3, [0, 30]),
    /** The coarsest level of a directional light's clipmap, which fixes how far its shadows reach
     *  (22, the default: about 84 km); each level more doubles the reach at one map more. Takes a
     *  whole number from 0 to 30. @defaultValue 22 */
    shadowClipmapLastLevel: integer('shadowClipmapLastLevel', 22, [0, 30]),
    /** Whether each sun gets a second clipmap for the objects that stand for a first-person one in
     *  the world, such as the body of the player (true, the default): only they are drawn into it,
     *  every frame, and every pixel but those of the first-person objects themselves is shadowed by
     *  it as well as by the regular clipmap. @defaultValue true */
    shadowFirstPersonClipmap: flag('shadowFirstPersonClipmap', true),
    /** First level of the first-person clipmap (8, the default, from 0 to 30): lower values allow a
     *  higher resolution close to the camera, at the price of more pages. Takes a whole number from
     *  0 to 30. @defaultValue 8 */
    shadowFirstPersonClipmapFirstLevel: integer('shadowFirstPersonClipmapFirstLevel', 8, [0, 30]),
    /** Last level of the first-person clipmap (18, the default, from 0 to 30): it sets the radius
     *  the clipmap covers, doubling with each level. Takes a whole number from 0 to 30.
     *  @defaultValue 18 */
    shadowFirstPersonClipmapLastLevel: integer('shadowFirstPersonClipmapLastLevel', 18, [0, 30]),
    /** Levels (2, the default, from -16 to 16) coarser than usual at which the pixels of
     *  first-person objects ask the regular clipmap for pages, as they are not self-shadowing and
     *  very near the camera; a negative value asks no page at all for them. Takes a number from -16
     *  to 16. @defaultValue 2 */
    shadowFirstPersonPixelRequestBias: number('shadowFirstPersonPixelRequestBias', 2, [-16, 16]),
    /** Finest clipmap level (8, the default, from 0 to 30) the pixels of first-person objects ask
     *  for, so that geometry close to the camera requests no very high resolution while a distant
     *  one still can. Takes a whole number from 0 to 30. @defaultValue 8 */
    shadowFirstPersonRequestMinLevelClamp: integer(
      'shadowFirstPersonRequestMinLevelClamp',
      8,
      [0, 30],
    ),
    /** Whether the pixels of the first-person objects take a shadow of their own, traced in the
     *  screen (false, the default): from each of those pixels a ray toward the light marches the
     *  depth pyramid, at half the resolution of the image, and the result is filtered and put into
     *  the light's shadow mask by the minimum. @defaultValue false */
    shadowFirstPersonSelfShadow: flag('shadowFirstPersonSelfShadow', false),
    /** Which lights give the first-person objects a self shadow (0, the default, the directional
     *  lights only; 1 the local lights only; 2 all of them). Takes a whole number from 0 to 2.
     *  @defaultValue 0 */
    shadowFirstPersonSelfShadowLightTypes: integer(
      'shadowFirstPersonSelfShadowLightTypes',
      0,
      [0, 2],
    ),
    /** The depth the half-resolution pixels of the first-person self shadow keep of their four (0,
     *  the default, the closest; 1 the farthest; 2 one then the other in a checkerboard). Takes a
     *  whole number from 0 to 2. @defaultValue 0 */
    shadowFirstPersonSelfShadowDownsampleCheckerboardMode: integer(
      'shadowFirstPersonSelfShadowDownsampleCheckerboardMode',
      0,
      [0, 2],
    ),
    /** The longest ray, in metres, of the first-person self shadow (1, the default). Takes a finite
     *  number of at least 0. @defaultValue 1 */
    shadowFirstPersonSelfShadowMaxTraceDistance: nonNegative(
      'shadowFirstPersonSelfShadowMaxTraceDistance',
      1,
    ),
    /** The most steps of the depth pyramid's march of the first-person self shadow's ray (512, the
     *  default; from 1 to 4096): fewer is faster and may show artifacts. Takes a whole number from
     *  1 to 4096. @defaultValue 512 */
    shadowFirstPersonSelfShadowMaxHzbTraceIterations: integer(
      'shadowFirstPersonSelfShadowMaxHzbTraceIterations',
      512,
      [1, 4096],
    ),
    /** The share of a tile's depth behind which a hit of the first-person self shadow's ray is
     *  ignored (0.2, the default). Takes a finite number above 0. @defaultValue 0.2 */
    shadowFirstPersonSelfShadowRelativeDepthThickness: positive(
      'shadowFirstPersonSelfShadowRelativeDepthThickness',
      0.2,
    ),
    /** The number of lanes of a group of threads at or under which the march of the first-person
     *  self shadow's rays gives up (0, the default: never); higher is faster and may show
     *  artifacts. Takes a whole number of at least 0. @defaultValue 0 */
    shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy: count(
      'shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy',
      0,
      0,
    ),
    /** The scale of the depth difference that weighs the samples when the first-person self shadow
     *  is filtered and upsampled (1, the default): higher is softer and may leak light or shadow
     *  across edges. Takes a finite number above 0. @defaultValue 1 */
    shadowFirstPersonSelfShadowBilateralFilterDepthThreshold: positive(
      'shadowFirstPersonSelfShadowBilateralFilterDepthThreshold',
      1,
    ),
    /** Whether the first-person self shadow is traced at the full resolution with no filter (false,
     *  the default): pixel-perfect shadows, the ground truth of the half-resolution ones.
     *  @defaultValue false */
    shadowFirstPersonSelfShadowRawFullResolution: flag(
      'shadowFirstPersonSelfShadowRawFullResolution',
      false,
    ),
    /** The first clipmap level whose coarse page is marked, so that a low-resolution shadow lies
     *  everywhere around the eye (15, the default: a radius of 655 m); from here to
     *  shadowClipmapLastCoarseLevel, and the last level of the clipmap always. Takes a whole number
     *  from 0 to 30. @defaultValue 15 */
    shadowClipmapFirstCoarseLevel: integer('shadowClipmapFirstCoarseLevel', 15, [0, 30]),
    /** The last clipmap level whose coarse page is marked (18, the default: a radius of 5.2 km):
     *  higher gives dense coarse shadow over a longer radius for more pages. Takes a whole number
     *  from 0 to 30. @defaultValue 18 */
    shadowClipmapLastCoarseLevel: integer('shadowClipmapLastCoarseLevel', 18, [0, 30]),
    /** The narrowest view width, in pixels, a directional light's clipmap resolution is judged at
     *  (0, the default: the width the view is drawn at, alone). Takes a whole number from 0 to
     *  16384. @defaultValue 0 */
    shadowClipmapMinCameraViewportWidth: integer(
      'shadowClipmapMinCameraViewportWidth',
      0,
      [0, 16384],
    ),
    /** Whether an orthographic view sizes the first level of a directional light's clipmap on the
     *  width of its box (true, the default): a wide box then starts its levels coarser, so its
     *  finest levels are not spent on texels smaller than the box can show. false starts at
     *  shadowClipmapFirstLevel. @defaultValue true */
    shadowOrthoEstimateClipmapLevels: flag('shadowOrthoEstimateClipmapLevels', true),
    /** Whole levels added to the first clipmap level an orthographic view found from its box (0,
     *  the default; from -30 to 30): positive starts coarser for fewer pages, negative finer for
     *  sharper shadows near the eye; the first level is never below 0. Takes a whole number from
     *  -30 to 30. @defaultValue 0 */
    shadowOrthoClipmapLodBias: integer('shadowOrthoClipmapLodBias', 0, [-30, 30]),
    /** Whether an orthographic view centres a directional light's clipmap on the point it frames
     *  (true, the default) instead of on the camera, which an orthographic camera can stand far
     *  from: the camera's viewTarget if it names one, else (with shadowOrthoRayCastViewOrigin) the
     *  first body its line of sight meets. false centres it on the camera. @defaultValue true */
    shadowOrthoProjectViewOrigin: flag('shadowOrthoProjectViewOrigin', true),
    /** Whether, where an orthographic camera names no viewTarget, the clipmap is centred on the
     *  first body its line of sight meets in the physics (true, the default); the physics must be
     *  on, the answer is the previous frame's, and a line that meets nothing leaves the clipmap on
     *  the camera. @defaultValue true */
    shadowOrthoRayCastViewOrigin: flag('shadowOrthoRayCastViewOrigin', true),
    /** Scale of each clipmap level's depth range on its radius (1000, the default): casters that
     *  far above a level still cast. Takes a finite number above 0. @defaultValue 1000 */
    shadowClipmapZRangeScale: positive('shadowClipmapZRangeScale', 1000),
    /** Whether a directional light's clipmap leaves out, in the levels too coarse for it, the world
     *  position offset of an object that names a worldPositionOffsetDisableDistance (true, the
     *  default): a level whose radius is past that distance, less
     *  shadowClipmapWpoDisableDistanceLodBias levels, draws the object where its offset leaves it
     *  at rest, so that the far, coarse pages are not drawn again each frame for a motion they
     *  cannot show. false, every level draws every object's offset. @defaultValue true */
    shadowClipmapWpoDisableDistance: flag('shadowClipmapWpoDisableDistance', true),
    /** How many clipmap levels past the distance an object evaluates its offset at still draw that
     *  offset in a directional light's shadow (a whole number from 0 to 30, used as written; 3 by
     *  default, 2 to 4 suits most scenes): each level more doubles the radius of the shadow that is
     *  animated, at the cost of more pages drawn again each frame. Takes a whole number from 0 to
     *  30. @defaultValue 3 */
    shadowClipmapWpoDisableDistanceLodBias: integer(
      'shadowClipmapWpoDisableDistanceLodBias',
      3,
      [0, 30],
    ),
    /** Whether a clipmap level is drawn again when the level its world position offset stops at
     *  shifts with the view's resolution or field of view (false, the default). true can make the
     *  shadows of moving vegetation more consistent, at the price of unpredictable redraw spikes,
     *  since a change of the view then redraws whole levels. @defaultValue false */
    shadowClipmapWpoDisableDistanceInvalidateOnScaleChange: flag(
      'shadowClipmapWpoDisableDistanceInvalidateOnScaleChange',
      false,
    ),
    /** Whether the casters that move are culled against the depth a clipmap level shows (true, the
     *  default): a level's depth range ends at its own radius, less the resolution bias, so a
     *  moving caster farther along the light than the level can show is not drawn into it.
     *  @defaultValue true */
    shadowClipmapCullDynamicTightly: flag('shadowClipmapCullDynamicTightly', true),
    /** Whether a directional light's clipmap keeps no page from one frame to the next (false, the
     *  default): true draws every page of every level again each frame, at the cost of drawing the
     *  whole clipmap every frame; the first-person clipmap always does. @defaultValue false */
    shadowForceInvalidateDirectional: flag('shadowForceInvalidateDirectional', false),
    /** Whether a directional light's far shadow is prefiltered (false, the default): the casters
     *  farther than a clipmap level's inner range are drawn into the pages of the coarser levels
     *  too, and the pages of those levels are filtered, over the frames, into a soft 8-bit
     *  occlusion that the projection reads in place of a trace where it holds one. @defaultValue
     *  false */
    shadowPrefilteredDistant: flag('shadowPrefilteredDistant', false),
    /** The share of the frame before that the prefiltered distant shadow keeps (0.87, the default;
     *  from 0 to 1): higher updates the far shadow more slowly and aliases more over time; 0 turns
     *  the reprojection off. Takes a number from 0 to 1. @defaultValue 0.87 */
    shadowPrefilteredDistantHistoryBlendFactor: number(
      'shadowPrefilteredDistantHistoryBlendFactor',
      0.87,
      [0, 1],
    ),
    /** Whether a directional light's clipmap draws its pages for the pixels that ask them alone
     *  (true, the default): each page keeps a mask of the receivers inside it and a caster that
     *  touches no receiver is not drawn, which culls far more at lower resolutions. false draws
     *  every caster that touches a page. @defaultValue true */
    shadowUseReceiverMaskDirectional: flag('shadowUseReceiverMaskDirectional', true),
    /** Whether the maps of a point, spot or rectangle light draw their pages for the pixels that
     *  ask them alone (false, the default): each page keeps a mask of the receivers inside it and a
     *  caster that touches no receiver is not drawn. true makes the shadow set hold the mask of
     *  every map, not the suns' alone, and makes the set again when it changes; a page of a light
     *  that takes it is drawn again each frame in its dynamic layer. @defaultValue false */
    shadowUseReceiverMaskLocal: flag('shadowUseReceiverMaskLocal', false),
    /** Coarse pages of a directional light's clipmap: 0 none, 1 marks them, 2 (the default) marks
     *  them and keeps the dynamic layer of those very large pages cached while casters move, so
     *  that a moving object does not redraw them. Takes a whole number from 0 to 2. @defaultValue
     *  2 */
    shadowMarkCoarsePagesDirectional: integer('shadowMarkCoarsePagesDirectional', 2, [0, 2]),
    /** Coarse pages of a point, spot or rectangle light's maps, the page of the last mip, which
     *  every far receiver then finds: 0 none, 1 (the default) marks it, 2 marks it and keeps its
     *  dynamic layer cached while casters move. Takes a whole number from 0 to 2. @defaultValue
     *  1 */
    shadowMarkCoarsePagesLocal: integer('shadowMarkCoarsePagesLocal', 1, [0, 2]),
    /** Pixels (1, the default) under which an object cached in the static layer is drawn into the
     *  fine pages of a shadow map alone, not into its coarse pages: the object's whole bounds are
     *  measured in the map's finest level; higher leaves more small objects out of the coarse
     *  pages. Takes a finite number of at least 0. @defaultValue 1 */
    shadowCoarsePagePixelThresholdStatic: nonNegative('shadowCoarsePagePixelThresholdStatic', 1),
    /** Pixels (4, the default) under which an object cached in the dynamic layer is drawn into the
     *  fine pages of a shadow map alone, not into its coarse pages: the object's whole bounds are
     *  measured in the map's finest level; higher leaves more small objects out of the coarse
     *  pages. Takes a finite number of at least 0. @defaultValue 4 */
    shadowCoarsePagePixelThresholdDynamicClusters: nonNegative(
      'shadowCoarsePagePixelThresholdDynamicClusters',
      4,
    ),
    /** Whether the casters that are not cluster geometry may be drawn into the coarse pages (true,
     *  the default: the footprint thresholds above decide which casters stay out of them).
     *  @defaultValue true */
    shadowCoarsePagesIncludeNonClusterCasters: flag(
      'shadowCoarsePagesIncludeNonClusterCasters',
      true,
    ),
    /** Which mips of a point, spot or rectangle light's maps the pixels of the view mark: 0 (the
     *  default) all eight, 1 the four even ones (16k, 4k, 1k, 256), 2 the four odd ones (8k, 2k,
     *  512, 128); fewer mips duplicate fewer instances in the maps and make a harsher fall-off
     *  between mips. Takes a whole number from 0 to 2. @defaultValue 0 */
    shadowMarkPixelPagesMipModeLocal: integer('shadowMarkPixelPagesMipModeLocal', 0, [0, 2]),
    /** Share of a page (0.05, the default) from its border within which a pixel of the view also
     *  maps the neighbouring page of a directional light's clipmap: higher values reduce page
     *  misses at screen edges and disocclusions, and raise the page count; 0 maps the pixel's page
     *  alone. Takes a finite number of at least 0. @defaultValue 0.05 */
    shadowPageDilationBorderSizeDirectional: nonNegative(
      'shadowPageDilationBorderSizeDirectional',
      0.05,
    ),
    /** Share of a page (0.05, the default) from its border within which a pixel of the view also
     *  maps the neighbouring page of a point, spot or rectangle light's maps: higher values reduce
     *  page misses at screen edges and disocclusions, and raise the page count; 0 maps the pixel's
     *  page alone. Takes a finite number of at least 0. @defaultValue 0.05 */
    shadowPageDilationBorderSizeLocal: nonNegative('shadowPageDilationBorderSizeLocal', 0.05),
    /** Whether the pixels of the view mark the shadow pages they need (true, the default). false
     *  marks only the coarse pages: no page is asked for the view, neither from the pixels nor from
     *  the froxels (the translucent front layer's and the water surface's marks included), so the
     *  shadows lose the pages the view needs; for finding what the marking costs, or whether it is
     *  the cause of an artefact. @defaultValue true */
    shadowMarkPixelPages: flag('shadowMarkPixelPages', true),
    /** Whether the shadow pages are marked from froxels (false, the default): the depth is cut into
     *  screen tiles of 8 pixels and depth slices as deep as they are wide, and each froxel the
     *  depth fills marks the pages its box overlaps in every light's maps, in place of each pixel
     *  marking its own. @defaultValue false */
    shadowMarkPagesUseFroxels: flag('shadowMarkPagesUseFroxels', false),
    /** Whether the pixels that face away from a light request no page of its shadow maps (true, the
     *  default); subsurface surfaces always request theirs. @defaultValue true */
    shadowCullBackfacingPixels: flag('shadowCullBackfacingPixels', true),
    /** Pixels the page marking steps over along the screen's horizontal axis, from 1 to 128 (2, the
     *  default): it tests every Nth pixel; higher costs less and may miss a page that few pixels
     *  see. Takes a whole number from 1 to 128. @defaultValue 2 */
    shadowPageMarkingPixelStrideX: integer('shadowPageMarkingPixelStrideX', 2, [1, 128]),
    /** Pixels the page marking steps over along the screen's vertical axis, from 1 to 128 (2, the
     *  default): it tests every Nth pixel; higher costs less and may miss a page that few pixels
     *  see. Takes a whole number from 1 to 128. @defaultValue 2 */
    shadowPageMarkingPixelStrideY: integer('shadowPageMarkingPixelStrideY', 2, [1, 128]),
  }))()

/** The biases, the screen rays, the cache of the pages and the dynamic resolution. */
const BIAS_AND_CACHE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Factor (1.5, the default; read as 1 below it) of cutMaxVisibleClusters that sizes each list
     *  of records the shadow raster draws from: a pass past it draws what fits. Takes a finite
     *  number of at least 0. @defaultValue 1.5 */
    shadowRasterIndirectionMultiplier: nonNegative('shadowRasterIndirectionMultiplier', 1.5),
    /** The receiver's offset along its surface normal before it reads a shadow map, in thousandths
     *  of its distance to the eye (0.5, the default): higher values avoid artifacts on surfaces
     *  nearly parallel to the light, offset the shadows' visibility and raise the chance of
     *  reaching unmapped pages. Takes a finite number of at least 0. @defaultValue 0.5 */
    shadowNormalBias: nonNegative('shadowNormalBias', 0.5),
    /** Most levels (1, the default) by which the shadow maps' resolution is lowered where the depth
     *  of field blurs the image: the bias grows with the circle of confusion's radius and is full
     *  from 8 pixels; 0 turns it off. Takes a finite number of at least 0. @defaultValue 1 */
    shadowMaxDofResolutionBias: nonNegative('shadowMaxDofResolutionBias', 1),
    /** Length of the screen-space ray that goes away from the receiver before the shadow map's
     *  lookup, as a share of the view's height at the pixel's depth (0.015, the default): it
     *  catches contact shadows finer than a texel. Takes a finite number of at least 0.
     *  @defaultValue 0.015 */
    shadowScreenRayLength: nonNegative('shadowScreenRayLength', 0.015),
    /** Smallest angle in degrees (5, the default) a sun's disk takes on a subsurface surface: the
     *  disk grows toward it as the surface's opacity falls, which softens the shadow the way the
     *  light diffuses in the material. Takes a finite number of at least 0. @defaultValue 5 */
    shadowSubsurfaceMinSourceAngle: nonNegative('shadowSubsurfaceMinSourceAngle', 5),
    /** Whether the shadow of every shadowed local light is projected in one pass into the packed
     *  mask the clustered light loop reads (true, the default). false takes each shadowed local
     *  light out of that loop and lights it by a draw of its own after the batched lights, from a
     *  screen mask it clears, projects into and composites for that light alone: no cap on the
     *  lights a pixel keeps and no dither of the packed shares, at the cost of a projection, a mask
     *  and a draw per light. @defaultValue true */
    shadowOnePassProjection: flag('shadowOnePassProjection', true),
    /** Whether the lights of a pixel's cell, the shadowed local lights included, are all lit in one
     *  pass over the image, each shadow read in the packed mask (true). false (the default) lights
     *  each shadowed local light by a draw of its own after the batched lights, over the pixels it
     *  reaches, reading its lane of the packed mask (or, with shadowOnePassProjection false, its
     *  layer of the per-light mask); the suns and the unshadowed lights stay in the one pass.
     *  @defaultValue false */
    clusteredDeferredShading: flag('clusteredDeferredShading', false),
    /** Whether the per-light projection's target is cleared before each light's projection (false,
     *  the default; it applies only with shadowOnePassProjection false). @defaultValue false */
    shadowForcePerLightMaskClear: flag('shadowForcePerLightMaskClear', false),
    /** Most local lights per pixel (16, the default, from 1 to 32) whose shadow the projection
     *  keeps in its mask, 4 bits a light (a mask of 32 bits a pixel up to 8 lights, 64 up to 16,
     *  128 up to 32); a light of the pixel's cell past them is read from one sample of its own map
     *  by the lighting. Takes a whole number from 1 to 32. @defaultValue 16 */
    shadowOnePassProjectionMaxLightsPerPixel: integer(
      'shadowOnePassProjectionMaxLightsPerPixel',
      16,
      [1, 32],
    ),
    /** Whether the shadow stats report the overflows seen in the last 10 seconds (true, the
     *  default): the one-pass projection's lights past the mask, the page pool, the casters' list,
     *  the raster's records list and the map slots. @defaultValue true */
    shadowAllowScreenOverflowMessages: flag('shadowAllowScreenOverflowMessages', true),
    /** Whether the shadow pages are kept from one frame to the next (true, the default). false
     *  draws every light uncached each frame, keeps no distant light, and makes the pool without a
     *  separate layer for the static casters, so it costs the full shadow raster every frame;
     *  changing it makes the shadows' set again, its pages dropped. @defaultValue true */
    shadowCache: flag('shadowCache', true),
    /** How many frames the shadow maps' counters are collected over (0, the default: none). Takes a
     *  whole number from -2147483648 to 2147483647. @defaultValue 0 */
    shadowAccumulateStats: integer('shadowAccumulateStats', 0, INT32_RANGE),
    /** Whether a page that no map wants this frame is taken for a new request by the age of its
     *  last request (true, the default): an empty page first, then the one wanted longest ago,
     *  frame by frame, whatever its level. false takes them in the order of the pool, after the
     *  empty ones, whatever their age. @defaultValue true */
    shadowCacheAllocateViaLru: flag('shadowCacheAllocateViaLru', true),
    /** Whether an object whose surfaces wear a world position offset or a displacement arrives with
     *  its shadows cached in the static layer, as a still object (false, the default: it arrives in
     *  the dynamic layer, as an often-moving object does, unless its shadowCacheInvalidation is
     *  'static'). @defaultValue false */
    shadowCacheWpoPrimitives: flag('shadowCacheWpoPrimitives', false),
    /** Which local lights draw their pages again each frame, uncached (0, the default): 0 none, 1
     *  those that are not distant, 2 all of them, the distant ones too. Takes a whole number from 0
     *  to 2. @defaultValue 0 */
    shadowForceInvalidateLocal: integer('shadowForceInvalidateLocal', 0, [0, 2]),
    /** Whether a page whose layers are stale is always cleared whole (false, the default: a page is
     *  cleared once, and not again while nothing was drawn into it since). true clears pages the
     *  cache already knows are clear, at the cost of the clears; for finding whether a stale page
     *  is the cause of an artefact. @defaultValue false */
    shadowForceFullPageClears: flag('shadowForceFullPageClears', false),
    /** Whether the shadow pages ignore the invalidations a cached page carries (false, the
     *  default): true applies none of them, neither the static and dynamic ones of the objects that
     *  moved nor the deferred ones nor the receiver cover's redraw, so a moved object leaves its
     *  old shadow; for finding whether an invalidation is the cause of an artefact. @defaultValue
     *  false */
    shadowCacheDebugSkipDynamicPageInvalidation: flag(
      'shadowCacheDebugSkipDynamicPageInvalidation',
      false,
    ),
    /** What a frame at shadowQuality 0 does with the shadow set held, from 0 to 2 (0, the default):
     *  1 frees its pool and tables; 0 and 2 keep them, their cache dropped so that the pages are
     *  drawn again when the shadows come back (0 frees only where a many-light shading mode is in
     *  use, which this engine does not have). Takes a whole number from 0 to 2. @defaultValue 0 */
    shadowDynamicDeallocationMode: integer('shadowDynamicDeallocationMode', 0, [0, 2]),
    /** Whether a changed placement invalidates only the shadow pages it is not hidden from (true,
     *  the default): its bounds are tested page by page against the previous frame's depth pyramid,
     *  and a page it is fully occluded on keeps its cache. @defaultValue true */
    shadowCacheInvalidateUseHzb: flag('shadowCacheInvalidateUseHzb', true),
    /** Most shadow pages a frame whose deferred invalidation (see shadowInvalidateOnLodDelta) is
     *  carried out: -1 (the default) all of them, 0 none; the pages over the budget keep their mark
     *  and are invalidated in the frames after. Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    shadowDeferredInvalidationBudget: integer('shadowDeferredInvalidationBudget', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** Whether the shadow pages a cluster is drawn into are invalidated when it is drawn at a
     *  coarser level than the shadow view asks because the finer level is not resident yet (false,
     *  the default), so that they are drawn again when it is; pairs with
     *  shadowDeferredInvalidationBudget, which spreads the invalidations over frames. @defaultValue
     *  false */
    shadowInvalidateOnLodDelta: flag('shadowInvalidateOnLodDelta', false),
    /** Frames (100, the default) a placement that moved must go without moving or being invalidated
     *  before its shadows are cached as static again, in the layer a still object is drawn into.
     *  Takes a whole number of at least 0. @defaultValue 100 */
    shadowCacheFramesStaticThreshold: count('shadowCacheFramesStaticThreshold', 100, 0),
    /** Frames (1000, the default) a shadow page that no pixel asks for any more stays in the pool
     *  before it is emptied. Takes a whole number of at least 0. @defaultValue 1000 */
    shadowCacheMaxPageAgeSinceLastRequest: count('shadowCacheMaxPageAgeSinceLastRequest', 1000, 0),
    /** Frames (10, the default) a light that is not seen keeps its shadow maps before they are
     *  dropped. Takes a whole number of at least 0. @defaultValue 10 */
    shadowCacheMaxLightAgeSinceLastRequest: count('shadowCacheMaxLightAgeSinceLastRequest', 10, 0),
    /** Levels (2, the default) the global shadow resolution may drop, by biasing every map's level
     *  of detail up, as the page pool fills past shadowDynamicResolutionMaxPagePoolLoadFactor; 0
     *  never lowers it. Takes a finite number of at least 0. @defaultValue 2 */
    shadowDynamicResolutionMaxResolutionLodBias: nonNegative(
      'shadowDynamicResolutionMaxResolutionLodBias',
      2,
    ),
    /** Share of the page pool (0.85, the default) that may be allocated before the shadow
     *  resolution is biased downwards; 0 turns the dynamic resolution off. Takes a finite number of
     *  at least 0. @defaultValue 0.85 */
    shadowDynamicResolutionMaxPagePoolLoadFactor: nonNegative(
      'shadowDynamicResolutionMaxPagePoolLoadFactor',
      0.85,
    ),
    /** Milliseconds (0, the default: off) the shadow raster's GPU time may take: above 0, the
     *  dynamic resolution fits it to this budget and raises every shadow map's resolution bias by
     *  the share of that fit its cost takes; needs the render scale on 'auto' and a GPU timer, and
     *  wins over shadowDynamicResolutionLoadBudget. Takes a finite number of at least 0.
     *  @defaultValue 0 */
    shadowDynamicResolutionTimeBudgetMs: nonNegative('shadowDynamicResolutionTimeBudgetMs', 0),
    /** Estimated load of the shadow raster (0, the default: off), counted in the clusters it draws,
     *  past which every shadow map's resolution bias rises, the busier maps more; lower is more
     *  aggressive. Takes a finite number of at least 0. @defaultValue 0 */
    shadowDynamicResolutionLoadBudget: nonNegative('shadowDynamicResolutionLoadBudget', 0),
    /** Share (0.9, the default; from 0 to 1, a value outside is used as written and the easing then
     *  overshoots) of a shadow map's compute bias that the frame before keeps when it is eased, to
     *  smooth it over time; used while a time or load budget is on. @defaultValue 0.9 */
    shadowDynamicResolutionPerPagedShadowBiasHistoryWeight: number(
      'shadowDynamicResolutionPerPagedShadowBiasHistoryWeight',
      0.9,
      ANY_NUMBER,
    ),
    /** Most levels (99999, the default: no cap of its own) the compute throttle adds to the
     *  resolution bias of a directional light's maps, within
     *  shadowDynamicResolutionMaxResolutionLodBias less the pool's bias; 0 never lowers them. Takes
     *  a finite number of at least 0. @defaultValue 99999 */
    shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional: nonNegative(
      'shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional',
      99999,
    ),
    /** Most levels (99999, the default: no cap of its own) the compute throttle adds to the
     *  resolution bias of a point, spot or rectangle light's maps, within
     *  shadowDynamicResolutionMaxResolutionLodBias less the pool's bias; 0 never lowers them. Takes
     *  a finite number of at least 0. @defaultValue 99999 */
    shadowDynamicResolutionMaxComputeResolutionLodBiasLocal: nonNegative(
      'shadowDynamicResolutionMaxComputeResolutionLodBiasLocal',
      99999,
    ),
  }))()

/** The soft shadow rays, and the resolution biases. */
const FILTERING_AND_LOD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The widest angle, in radians (0.03, the default), a point, spot or rectangle light's ray may
     *  span from the light: smaller limits the penumbra's size on the screen, larger adds noise.
     *  Takes a finite number above 0. @defaultValue 0.03 */
    shadowMarchMaxRayAngleFromLight: positive('shadowMarchMaxRayAngleFromLight', 0.03),
    /** The steepest depth slope (0.05, the default) the trace extends an occluder's surface with
     *  behind a sample, for point, spot and rectangle lights: higher softens penumbra edges and can
     *  leak light behind a second occluder; 0 turns the extrapolation off. Takes a finite number of
     *  at least 0. @defaultValue 0.05 */
    shadowMarchExtrapolateMaxSlopeLocal: nonNegative('shadowMarchExtrapolateMaxSlopeLocal', 0.05),
    /** The steepest depth slope (5, the default) the trace extends an occluder's surface with
     *  behind a sample, for directional lights: higher softens penumbra edges and can leak light
     *  behind a second occluder; 0 turns the extrapolation off. Takes a finite number of at least
     *  0. @defaultValue 5 */
    shadowMarchExtrapolateMaxSlopeDirectional: nonNegative(
      'shadowMarchExtrapolateMaxSlopeDirectional',
      5,
    ),
    /** The dither (2, the default) of the start of a ray of a point, spot or rectangle light, in
     *  shadow map texels, which hides aliasing from too little resolution; too high leaks light
     *  near occluders; 0 shows the texels. Takes a finite number of at least 0. @defaultValue 2 */
    shadowMarchTexelDitherScaleLocal: nonNegative('shadowMarchTexelDitherScaleLocal', 2),
    /** The dither (2, the default) of the start of a ray of a directional light, in texels of the
     *  clipmap level at the receiver's distance, which hides aliasing from too little resolution;
     *  too high leaks light near occluders; 0 shows the texels. Takes a finite number of at least
     *  0. @defaultValue 2 */
    shadowMarchTexelDitherScaleDirectional: nonNegative('shadowMarchTexelDitherScaleDirectional', 2),
    /** The largest receiver-plane depth slope bias (50, the default) of a ray of a point, spot or
     *  rectangle light: low values show artifacts where the shadow resolution is short, high ones
     *  worsen light leaks near occluders and sparkles in shadow. Takes a finite number of at least
     *  0. @defaultValue 50 */
    shadowMarchMaxSlopeBiasLocal: nonNegative('shadowMarchMaxSlopeBiasLocal', 50),
    /** The length of a directional light's ray (1.5, the default), in units of the receiver's
     *  distance to the eye: shorter limits the penumbra's size on the screen, longer needs more
     *  samples to keep the shadow attached to its contact. Takes a finite number above 0.
     *  @defaultValue 1.5 */
    shadowMarchRayLengthScaleDirectional: positive('shadowMarchRayLengthScaleDirectional', 1.5),
    /** Resolution bias of a directional light's maps while it rests: each unit below 0 doubles the
     *  resolution, each above halves it (-1.5, the default and the value of 'fine' and 'cinematic';
     *  0 at the two lower quality levels). Takes a number from -16 to 16. @defaultValue -1.5 */
    shadowResolutionLodBiasDirectional: number(
      'shadowResolutionLodBiasDirectional',
      -1.5,
      [-16, 16],
    ),
    /** Resolution bias of a directional light while it moves — its direction changed — (-1.5, the
     *  default and the value of 'cinematic'; 0 at the three lower levels); it falls back to
     *  shadowResolutionLodBiasDirectional over shadowLightActiveFrameCount frames, and is never
     *  finer than that. Takes a number from -16 to 16. @defaultValue -1.5 */
    shadowResolutionLodBiasDirectionalMoving: number(
      'shadowResolutionLodBiasDirectionalMoving',
      -1.5,
      [-16, 16],
    ),
    /** Resolution bias of a point, spot or rectangle light's maps while it rests (-1, the default):
     *  each unit below 0 doubles the resolution, each above halves it. Takes a number from -16 to
     *  16. @defaultValue -1 */
    shadowResolutionLodBiasLocal: number('shadowResolutionLodBiasLocal', -1, [-16, 16]),
    /** Resolution bias of a point, spot or rectangle light while it moves or was just made (1, the
     *  default: half the resolution); it falls back to shadowResolutionLodBiasLocal over
     *  shadowLightActiveFrameCount frames, and is never finer than that. Takes a number from -16 to
     *  16. @defaultValue 1 */
    shadowResolutionLodBiasLocalMoving: number('shadowResolutionLodBiasLocalMoving', 1, [-16, 16]),
    /** The frames a light that was just made or moved counts as moving (10, the default): its
     *  moving bias falls back to its resting one in equal steps over them, and every light counts
     *  as able to move. Takes a whole number of at least 1. @defaultValue 10 */
    shadowLightActiveFrameCount: count('shadowLightActiveFrameCount', 10, 1),
    /** Whether the shadow masks are denoised in the screen after the projection wrote them and
     *  before the lighting reads them (true, the default; an addition of the engine): an edge-aware
     *  a-trous filter guided by depth and normal that removes the grain of the soft shadows, which
     *  flickers in motion. @defaultValue true */
    shadowDenoise: flag('shadowDenoise', true),
    /** Passes (2, the default, from 0 to 4) of the local lights' shadow mask denoise, each with a
     *  step twice the one before: more smooths a wider penumbra at a cost a pass; 0 runs none.
     *  Takes a whole number from 0 to 4. @defaultValue 2 */
    shadowDenoiseIterations: integer('shadowDenoiseIterations', 2, [0, 4]),
    /** Passes (1, the default, from 0 to 4) of the suns' shadow mask denoise: a sun's disk is small
     *  and its penumbrae thin, so the first pass covers them and a second only costs; 0 runs none.
     *  Takes a whole number from 0 to 4. @defaultValue 1 */
    shadowDenoiseIterationsDirectional: integer('shadowDenoiseIterationsDirectional', 1, [0, 4]),
  }))()

/** The rays of the soft shadows, the page pool, the distant lights, the resolutions and the translucent surfaces. */
const RAY_AND_RESOLUTION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Rays a pixel's shadow trace takes across a directional light's disk, from 0 to 16 (0, the
     *  default: no ray, the shadow map read through a soft filter over its 4 by 4 texels around the
     *  pixel, steady, the same every image, its edge then spread in the screen by the light's disk
     *  in proportion to the occluder's distance, hard at the contact; 1 or more trace jittered rays
     *  a pixel a frame, which the spatial denoise and the temporal antialiasing integrate, and
     *  which a still capture, a view without temporal antialiasing or a translucent fragment's own
     *  trace raises to at least 8): rays widen the penumbra with the light's size, in proportion to
     *  the cost. Takes a whole number from 0 to 16. @defaultValue 0 */
    shadowRayCountDirectional: integer('shadowRayCountDirectional', 0, [0, SHADOW_RAY_COUNT_MAX]),
    /** Steps each ray of a directional light's trace takes, from 0 to 64 (4, the default): more
     *  catch thinner occluders, in proportion to the cost; 0, one sample. Takes a whole number from
     *  0 to 64. @defaultValue 4 */
    shadowSamplesPerRayDirectional: integer('shadowSamplesPerRayDirectional', 4, [0, 64]),
    /** Rays a pixel's shadow trace takes across a point, spot or rectangle light's source, from 0
     *  to 16 (0, the default: no ray, the shadow map read through a soft filter over its 4 by 4
     *  texels around the pixel, sharp and steady, the same every image; 1 or more trace jittered
     *  rays a pixel a frame, which the spatial denoise and the temporal antialiasing integrate, and
     *  which a still capture, a view without temporal antialiasing or a translucent fragment's own
     *  trace raises to at least 8): rays widen the penumbra with the light's size, in proportion to
     *  the cost. Takes a whole number from 0 to 16. @defaultValue 0 */
    shadowRayCountLocal: integer('shadowRayCountLocal', 0, [0, SHADOW_RAY_COUNT_MAX]),
    /** Steps each ray of a point, spot or rectangle light's trace takes, from 0 to 64 (4, the
     *  default): more catch thinner occluders, in proportion to the cost; 0, one sample. Takes a
     *  whole number from 0 to 64. @defaultValue 4 */
    shadowSamplesPerRayLocal: integer('shadowSamplesPerRayLocal', 4, [0, 64]),
    /** The most pages the shadow pool takes (4096, the default; a value reads as the power of two
     *  at or below it, and a device whose binding holds fewer pages draws the largest pool that
     *  fits — 4096 pages need a 256 MiB binding, 8192 a 512 MiB one): more space means finer
     *  shadows for more memory. Takes a whole number of at least 1. @defaultValue 4096 */
    shadowMaxPoolPages: count('shadowMaxPoolPages', 4096, 1),
    /** Distant point, spot and rectangle lights: 1 (the default) takes a light whose shadow map
     *  fits in one page — its pixel footprint is below the finest threshold — as distant: its map
     *  is its last mip alone, always marked, drawn once and then kept, whatever moves, until its
     *  turn to be updated (shadowMaxDistantUpdatePerFrame); 2 makes every local light distant; 0
     *  none. Takes a whole number from 0 to 2. @defaultValue 1 */
    shadowDistantLightMode: integer('shadowDistantLightMode', 1, [0, 2]),
    /** How many distant lights are drawn again each frame, the ones left longest first (1, the
     *  default); a light that was missed is drawn in a later frame. -1 draws all of them every
     *  frame; 0 never draws them again once drawn, until they move. Takes a whole number from -1 to
     *  2147483647. @defaultValue 1 */
    shadowMaxDistantUpdatePerFrame: integer('shadowMaxDistantUpdatePerFrame', 1, [
      -1,
      INT32_RANGE[1],
    ]),
    // Followed by the shadow maps at each image; the translucent programs read the shadows by the verdict of the open.
    /** Whether the shadows are the paged shadow maps (true, the default). @defaultValue true */
    shadowVirtualEnable: atOpen(flag('shadowVirtualEnable', true), 'the translucent surfaces'),
    /** The most cascades a sun's classic shadow is drawn in (10, the default, from 0 to 10; 0 gives
     *  a sun no classic shadow). Takes a whole number from 0 to 10. @defaultValue 10 */
    shadowCsmMaxCascades: integer('shadowCsmMaxCascades', 10, [0, 10]),
    /** The scale of the fade between a sun's cascades (1, the default, from 0 to 2; 0, none). Takes
     *  a number from 0 to 2. @defaultValue 1 */
    shadowCsmTransitionScale: number('shadowCsmTransitionScale', 1, [0, 2]),
    /** The most texels a side a sun's cascade is drawn in (2048, the default). Takes a whole number
     *  from 1 to 8192. @defaultValue 2048 */
    shadowMaxCsmResolution: integer('shadowMaxCsmResolution', 2048, [1, 8192]),
    /** The constant depth bias of a sun's cascades, in the depth units of the shadow maps (10, the
     *  default). Takes a finite number of at least 0. @defaultValue 10 */
    shadowCsmDepthBias: nonNegative('shadowCsmDepthBias', 10),
    /** The slope-scaled depth bias of a sun's cascades (3, the default). Takes a finite number of
     *  at least 0. @defaultValue 3 */
    shadowCsmSlopeScaleDepthBias: nonNegative('shadowCsmSlopeScaleDepthBias', 3),
    /** The receiver bias of a sun's cascades, from 0 to 1 (0.9, the default). Takes a number from 0
     *  to 1. @defaultValue 0.9 */
    shadowCsmReceiverBias: number('shadowCsmReceiverBias', 0.9, [0, 1]),
    /** The scale of the penumbra at the splits of a sun's cascades (0.5, the default). Takes a
     *  finite number of at least 0. @defaultValue 0.5 */
    shadowCsmSplitPenumbraScale: nonNegative('shadowCsmSplitPenumbraScale', 0.5),
    /** How sharply a classic shadow fades in from its caster (60, the default): a larger value
     *  makes a smaller fade region and more self-shadowing. Takes a finite number of at least 0.
     *  @defaultValue 60 */
    shadowTransitionScale: nonNegative('shadowTransitionScale', 60),
    /** The depth bias of a point light's classic shadow (0.02, the default). Takes a finite number
     *  of at least 0. @defaultValue 0.02 */
    shadowPointLightDepthBias: nonNegative('shadowPointLightDepthBias', 0.02),
    /** The slope-scaled depth bias of a point light's classic shadow (3, the default). Takes a
     *  finite number of at least 0. @defaultValue 3 */
    shadowPointLightSlopeScaleDepthBias: nonNegative('shadowPointLightSlopeScaleDepthBias', 3),
    /** The depth bias of a spot light's classic shadow (3, the default). Takes a finite number of
     *  at least 0. @defaultValue 3 */
    shadowSpotLightDepthBias: nonNegative('shadowSpotLightDepthBias', 3),
    /** The slope-scaled depth bias of a spot light's classic shadow (3, the default). Takes a
     *  finite number of at least 0. @defaultValue 3 */
    shadowSpotLightSlopeScaleDepthBias: nonNegative('shadowSpotLightSlopeScaleDepthBias', 3),
    /** The most the slope of a surface to the light adds to the depth bias of a classic shadow, as
     *  a number of times its slope bias (1, the default), for every light. Takes a finite number of
     *  at least 0. @defaultValue 1 */
    shadowMaxSlopeScaleDepthBias: nonNegative('shadowMaxSlopeScaleDepthBias', 1),
    /** The index (0 for the first, -1 the default: off) of the sun's shadow clipmap whose
     *  statistics are written over the image: for each level the rect of pages it has allocated,
     *  its width, height and area, and the total area. Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    shadowShowClipmapStats: integer('shadowShowClipmapStats', -1, [-1, INT32_RANGE[1]]),
    /** Which sections of the paged shadow maps' statistics are written over the image: the empty
     *  string (the default) none; 'all' or '1' every section; 'basic' the basic ones; else section
     *  names separated by commas, case ignored. @defaultValue "" */
    shadowShowStats: text('shadowShowStats', ''),
    /** Where the paged shadow map views (the diagnostic modes 'paged-shadow-map-shadow-factor',
     *  '…-clipmap-or-mip', '…-virtual-page', '…-cached-page', '…-ray-count', '…-general-debug',
     *  '…-dirty-page', '…-gpu-invalidated-page', '…-merged-page' and '…-overdraw') are drawn: 0
     *  (the default) over the whole image, 1 in a thumbnail of a third of the image's width and
     *  height at its upper left, 2 over the left half of the image, the right half the image in
     *  grey. Takes a whole number from 0 to 2. @defaultValue 0 */
    shadowVisualizeLayout: integer('shadowVisualizeLayout', 0, [0, 2]),
    /** Whether the cached-page view shows the pages kept from the last image for every light and
     *  hides the others (false, the default: the pages to draw again are shown, the kept ones only
     *  for the one light named by shadowVisualizeLightName). @defaultValue false */
    shadowVisualizeCachedPagesOnly: flag('shadowVisualizeCachedPagesOnly', false),
    /** Which light the paged shadow map views show, by its name: the empty string (the default)
     *  all the lights that cast, their colours added; else the light whose name is exactly that,
     *  or, failing one, the first whose name contains it, shown alone and with the full colours.
     *  @defaultValue "" */
    shadowVisualizeLightName: text('shadowVisualizeLightName', ''),
    /** How bright the overdraw view ('paged-shadow-map-overdraw') shows each draw of a texel, as
     *  a percentage (15, the default; 0 to 100): a texel drawn n times is coloured by 1 - 2^(-n x
     *  scale / 100) on an inferno colour map, so a larger value reaches the bright end with fewer
     *  draws. Takes a number from 0 to 100. @defaultValue 15 */
    shadowVisualizeOverdrawScale: number('shadowVisualizeOverdrawScale', 15, [0, 100]),
    /** Whether a sun's classic cascades keep their depths from one image to the next, so that a
     *  cascade that slides with the view reuses the pages it still covers (false, the default: a
     *  still sun's cascades are kept as drawn, and drawn again whole on an image that moves what
     *  they show). @defaultValue false */
    shadowCsmCaching: flag('shadowCsmCaching', false),
    /** With shadowCsmCaching on, the share (0 to 1, 0.75 the default) of a cascade's cached area
     *  that its map must still cover for the cached depths to be reused as they slide with the
     *  view; below it the cascade's cache is drawn again. Takes a number from 0 to 1. @defaultValue
     *  0.75 */
    shadowCsmScrollingOverlapAreaThrottle: number(
      'shadowCsmScrollingOverlapAreaThrottle',
      0.75,
      [0, 1],
    ),
    /** With shadowCsmCaching on, the most static casters (5, the default) that a sliding cascade
     *  may have to draw again, in the strip it newly covers, before its cache is drawn again whole.
     *  Takes a whole number from 0 to 2147483647. @defaultValue 5 */
    shadowMaxCsmScrollingStaticSubjects: integer('shadowMaxCsmScrollingStaticSubjects', 5, [
      0,
      INT32_RANGE[1],
    ]),
    /** Whether a light's classic shadow keeps the depths of its static casters from one image to
     *  the next, so that only the movable casters are drawn again (true, the default).
     *  @defaultValue true */
    shadowCacheWholeScene: flag('shadowCacheWholeScene', true),
    /** The most point lights a frame whose classic shadow is drawn again in full because its
     *  resolution changed (-1, the default, no limit); the others keep their previous resolution
     *  that frame. Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    shadowMaxPointCacheUpdatesPerFrame: integer('shadowMaxPointCacheUpdatesPerFrame', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** The most spot lights a frame whose classic shadow is drawn again in full because its
     *  resolution changed (-1, the default, no limit); the others keep their previous resolution
     *  that frame. Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    shadowMaxSpotCacheUpdatesPerFrame: integer('shadowMaxSpotCacheUpdatesPerFrame', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** The memory the static layer of the classic shadow maps' depth atlas may take, in megabytes
     *  (150, the default); the dynamic layer is as large, and the atlas is held to the device's
     *  texture size. Takes a whole number of at least 0. @defaultValue 150 */
    shadowWholeSceneCacheMb: count('shadowWholeSceneCacheMb', 150, 0),
    /** Whether movable casters are drawn in the classic shadow of the point and spot lights that
     *  keep their static depths (true, the default); false leaves them out of those lights'
     *  shadows. @defaultValue true */
    shadowCachedCastFromMovable: flag('shadowCachedCastFromMovable', true),
    /** The same as shadowTransitionScale for a spot light (60, the default). Takes a finite number
     *  of at least 0. @defaultValue 60 */
    shadowSpotLightTransitionScale: nonNegative('shadowSpotLightTransitionScale', 60),
    /** The receiver bias of a spot light's classic shadow, from 0 to 1 (0.5, the default). Takes a
     *  number from 0 to 1. @defaultValue 0.5 */
    shadowSpotLightReceiverBias: number('shadowSpotLightReceiverBias', 0.5, [0, 1]),
    /** Whether point and rectangle lights take a shadow at all (true, the default); off, only spot
     *  and directional lights do. @defaultValue true */
    shadowPointLightShadows: flag('shadowPointLightShadows', true),
    /** Whether point and rectangle lights take their shadow as a cube of six faces (true, the
     *  default); off, they take none, as on a device that cannot draw cube shadows. @defaultValue
     *  true */
    shadowPointLightCubemaps: flag('shadowPointLightCubemaps', true),
    /** Whether a local light whose shadowResolutionScale is 0 takes no shadow at all (true, the
     *  default). @defaultValue true */
    shadowResolutionScaleZeroDisables: flag('shadowResolutionScaleZeroDisables', true),
    /** The most texels a side a local light's shadow resolution is held to when the gate reads it
     *  (2048, the default; 512, 1024 and 1024 at the three lower quality levels, 4096 at
     *  'cinematic'), less the border of a spot's map (4 texels each side) — the gate's resolution,
     *  since the virtual map is the same size whatever the light. Takes a whole number from 1 to
     *  8192. @defaultValue 2048 */
    shadowMaxResolution: integer('shadowMaxResolution', 2048, [1, 8192]),
    /** The resolution, in texels, above which a local light's shadow is whole (64, the default);
     *  below it the shadow fades to nothing at shadowMinResolution, and a light whose fade is 1/256
     *  or less takes no shadow. Takes a whole number of at least 0. @defaultValue 64 */
    shadowFadeResolution: count('shadowFadeResolution', 64, 0),
    /** The resolution, in texels, at and below which a local light takes no shadow (32, the
     *  default). Takes a whole number of at least 0. @defaultValue 32 */
    shadowMinResolution: count('shadowMinResolution', 32, 0),
    /** The exponent of the fade between shadowMinResolution and shadowFadeResolution (0.25, the
     *  default): a lower one keeps the shadow whole longer. @defaultValue 0.25 */
    shadowFadeExponent: number('shadowFadeExponent', 0.25, ANY_NUMBER),
    /** Whether the fade reads the resolution after the light's own shadowResolutionScale (true, the
     *  default), so that a scale moves the fade out of its range as well; off, the fade reads the
     *  resolution before it. @defaultValue true */
    shadowFadeUsesResolutionScale: flag('shadowFadeUsesResolutionScale', true),
    /** The texels of a point light's shadow resolution for each pixel its radius spans on the
     *  screen (1.27324, the default): the resolution the gate fades by, never the map's. Takes a
     *  finite number of at least 0. @defaultValue 1.27324 */
    shadowTexelsPerPixelPoint: nonNegative('shadowTexelsPerPixelPoint', 1.27324),
    /** The same for a spot light, whose radius is that of the sphere inscribed in the end of its
     *  cone (2.54648, the default). Takes a finite number of at least 0. @defaultValue 2.54648 */
    shadowTexelsPerPixelSpot: nonNegative('shadowTexelsPerPixelSpot', 2.54648),
    /** The same for a rectangle light (1.27324, the default). Takes a finite number of at least 0.
     *  @defaultValue 1.27324 */
    shadowTexelsPerPixelRect: nonNegative('shadowTexelsPerPixelRect', 1.27324),
    /** The one gate every light passes, the sun's included, from 0 to 5 (5, the default): 0 turns
     *  every shadow off — no shadow map, page, trace or pool is made, the lit passes read none and
     *  drop their shadow code, and the maps held are freed or kept as shadowDynamicDeallocationMode
     *  says —, 1 to 5 shadow every light the same way, these maps having a single method. Takes a
     *  whole number from 0 to 5. @defaultValue 5 */
    shadowQuality: integer('shadowQuality', 5, [0, 5]),
    /** How a translucent surface reads the shadow of a light, 0 or 1 (0, the default; decided when
     *  the world opens — a write after it is refused by name, the value left —, no quality level
     *  writes it): 0 takes one sample of the light's shadow map at the surface's point, cheap
     *  enough for every layer of a blend; 1 runs the full trace the opaque surfaces get — rays
     *  across the light's disk, a screen ray for contact — for every translucent pixel, at a high
     *  cost, and also asks the sun's shadow pages for the nearest translucent surface the image
     *  before drew in front of each pixel, which the opaque pixels' pages do not cover. Takes a
     *  whole number from 0 to 1. @defaultValue 0 */
    shadowTranslucentQuality: atOpen(integer('shadowTranslucentQuality', 0, [0, 1])),
    /** Whether the shadow of a point, spot or rectangle light reaches a translucent surface (false,
     *  the default; decided when the world opens — a write after it is refused by name, the value
     *  left —, no quality level writes it): off, a shadowed local light lights a translucent
     *  surface unshadowed and the translucent programs hold none of the local lights' shadow code;
     *  on, it reads the shadow as shadowTranslucentQuality says. @defaultValue false */
    shadowTranslucentLocalLights: atOpen(flag('shadowTranslucentLocalLights', false)),
    /** Whether a rectangle light lights a translucent surface as a rectangle (false, the default;
     *  decided when the world opens — a write after it is refused by name, the value left —, no
     *  quality level writes it): off, the surface takes it as a point light at its centre and the
     *  translucent programs hold none of the rectangle shading; opaque surfaces always take the
     *  rectangle. @defaultValue false */
    translucentRectLights: atOpen(flag('translucentRectLights', false)),
    /** The share of the screen a point, spot or rectangle light must span, by its bounding sphere,
     *  to be drawn in a perspective view (0.03, the default): a light of 1.5 m or less is dropped,
     *  its lighting and its shadow, beyond 50 m, a larger one beyond about 33 times its radius.
     *  Takes a finite number of at least 0. @defaultValue 0.03 */
    lightMinScreenRadius: nonNegative('lightMinScreenRadius', 0.03),
    /** The factor on every light's own maxDrawDistance (1, the default): a light past its distance
     *  times this is dropped, in a perspective view. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    lightMaxDrawDistanceScale: nonNegative('lightMaxDrawDistanceScale', 1),
    /** Whether the distance lights are judged at for lightMinScreenRadius scales with the view's
     *  horizontal field of view over 90 degrees (true, the default; a narrower view, a zoom, keeps
     *  small lights nearer the eye longer) or is not scaled (false). @defaultValue true */
    lightDrawRangeFollowsFieldOfView: flag('lightDrawRangeFollowsFieldOfView', true),
  }))()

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
 * | `shadowDynamicResolutionPerPagedShadowBiasHistoryWeight` | 0.9 | |
 * | `shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional` | 99999 | |
 * | `shadowDynamicResolutionMaxComputeResolutionLodBiasLocal` | 99999 | |
 * | `shadowMarchMaxRayAngleFromLight` | 0.03 | |
 * | `shadowMarchExtrapolateMaxSlopeLocal` | 0.05 | |
 * | `shadowMarchExtrapolateMaxSlopeDirectional` | 5 | |
 * | `shadowMarchTexelDitherScaleLocal` | 2 | |
 * | `shadowMarchTexelDitherScaleDirectional` | 2 | |
 * | `shadowMarchMaxSlopeBiasLocal` | 50 | |
 * | `shadowMarchRayLengthScaleDirectional` | 1.5 | |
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
 * | `shadowMaxPoolPages` | 4096 | 512 512 2048 8192 |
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
 * sprite, line, skinned, instanced and first-person rows too (`pagedShadow/render/renderCandidatesWgsl.ts`) —, so the reference's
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
 * `shadowAllowScreenOverflowMessages` lets the shadow stats (`shadowPagedMapOverflowFlags`) report the overflows seen in the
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
 * `shadowDynamicResolutionPerPagedShadowBiasHistoryWeight` (any number, 0.9) is the share of a map's bias the frame before keeps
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
 * The `shadowMarch...` settings shape the shadow trace of a ray: `shadowMarchMaxRayAngleFromLight` is the widest angle, in radians, a local light's ray may span from its light,
 * `shadowMarchExtrapolateMaxSlope...` the steepest slope the march extends an occluder with (0 turns the
 * extrapolation off), `shadowMarchTexelDitherScale...` the dither of a ray's start in the shadow map's texels,
 * `shadowMarchMaxSlopeBiasLocal` the largest receiver-plane bias of a local ray and
 * `shadowMarchRayLengthScaleDirectional` the length of a directional light's ray, in units of the receiver's distance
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
 * `shadowMaxPoolPages` is the most pages the pool takes, rounded up to whole rows of 128 pages
 * (the reference's rule): the rows' 512, 512, 2048, 4096 and 8192. A pool slice is one buffer bound whole, 64 KiB a
 * page, so a device whose binding (`maxStorageBufferBindingSize`, `maxBufferSize`) holds fewer pages
 * draws the largest pool that fits, 4096 pages needing a 256 MiB binding and 8192 a 512 MiB one
 * (`pagedShadow/layoutBytes.ts:pagedShadowPoolPagesBound`). A light traces at most `SHADOW_RAY_COUNT_MAX` (16) rays.
 *
 * The last eleven are the gates a local light's shadow passes (`pagedShadow/localGate.ts`) and its distant
 * mode (`modules/shadows/pagedShadow/distantLights.ts`). A point or rectangle light takes a shadow only where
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
 * `shadowQuality` is the one gate every light passes, the sun's included (`pagedShadow/frame/pagedShadowMapSettings.ts`,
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
  rulesOf({
    ...CLIPMAP_AND_MARKING_RULES,
    ...BIAS_AND_CACHE_RULES,
    ...FILTERING_AND_LOD_RULES,
    ...RAY_AND_RESOLUTION_RULES,
  }))()

/** The fields `SHADOW_MAP_RULES` names. */
export type ShadowMapField = keyof typeof SHADOW_MAP_RULES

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
  shadowMaxPoolPages: 512,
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
  shadowMaxPoolPages: 512,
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
  shadowMaxPoolPages: 2048,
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
  shadowMaxPoolPages: 8192,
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
