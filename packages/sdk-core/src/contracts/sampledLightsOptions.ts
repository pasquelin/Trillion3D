import {
  choiceSetting,
  countSetting,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  nonNegativeSetting,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF THE SAMPLED LIGHTING: the lighting that gives every pixel a few stochastic
 * samples among the many lights that reach it, traces one shadow ray per sample and denoises the
 * result over time and space, so that the cost of many shadow casting lights stays fixed. Run-time
 * settings, as `./settingRules.ts` says; the quality levels write none of them.
 *
 * - `sampledLights` (off): whether the view lights with it; off, the other settings are not read;
 * - `sampledLightsDirectional` (off): whether directional lights join it;
 * - `sampledLightsShadowMethod` (`rayTracing`): how a light that names none is shadowed, by traced
 *   rays or by the paged shadow maps;
 * - `sampledLightsDownsample` (2): the pixels of one sampled pixel: 0 one, 1 two (a checkerboard),
 *   2 four; `sampledLightsHairDownsample` (0): the same for the hair strands;
 * - `sampledLightsSamplesPerPixel` (4): the samples of one sampled pixel (1, 2 and 4 are the
 *   layouts; a larger count takes the layout of 4); `sampledLightsHairSamplesPerPixel` (4): the same
 *   for the hair strands;
 * - `sampledLightsMinSampleWeight` (0.001): the weight under which a sample is skipped;
 * - `sampledLightsAttenuationFalloff` (0.18): the base colour luminance the early light culling
 *   assumes; 0 culls nothing early;
 * - `sampledLightsGuideByHistory` (on): whether a light hidden last image is drawn less often;
 * - `sampledLightsHiddenWeight` (0.1) and `sampledLightsHiddenWeightOnHistoryMiss` (0.4): the share of its weight a light
 *   hidden last image keeps in the draw, and where the pixel has no history;
 * - `sampledLightsDirectionalFraction` (0.5) and `sampledLightsDirectionalMinClampWeight` (0.01): the most of the samples
 *   the directional lights may take, and the weight under which they are not held to it;
 * - `sampledLightsMergeRays` (on): whether a ray that repeats another's is skipped;
 * - `sampledLightsPagedShadowMarkPages` (on): whether the paged shadow maps' pages are marked from the samples alone; off, every page the lights of a
 *   pixel's cell might need is marked, as for any shadowed light;
 * - `sampledLightsShadingConfidence` (on), `sampledLightsMaxShadingWeight` (20) and `sampledLightsMaxShadingWeightHidden` (5): whether the filters spare the
 *   pixels the draw sampled well, and the most a sample weighs, where its light was seen and where it was hidden last image (fireflies);
 * - `sampledLightsScreenTraces` (on), `sampledLightsScreenTraceIterations` (50), `sampledLightsScreenTraceDistance` (1 m),
 *   `sampledLightsScreenTraceThickness` (0.005 of the depth) and `sampledLightsScreenTraceNormalBias` (0.0005 m): whether the shadow
 *   rays march the image's depth first, the iterations of that march, how far it goes, the thickness of what it hits and how far its
 *   start is moved along the surface's normal; `sampledLightsScreenTraceHair` (on) and `…HairBias` (1 cm) whether a hair pixel's rays march too and how far
 *   its start moves along itself; `sampledLightsHairUnshadowedDistance` (20 cm) the longest ray a hair pixel casts toward a light that casts no shadow;
 * - `sampledLightsFirstPersonMinimumHit` (4 cm): the least distance, in metres, a ray the screen missed is handed on at when it meets the sphere that
 *   holds the first-person objects' stand-ins;
 * - `sampledLightsTransmission` (on) and `sampledLightsTransmissionSampleWeight` (0.1, 0 to 1): the
 *   subsurface transmission and the value assumed for it when a sample is weighed;
 * - `sampledLightsLightGroups` (on): whether the light groups block the shadowing;
 * - `sampledLightsHairVoxelTraces` (on): whether the surfaces' rays the distance field traces are also marched through the hair strands' voxels, where the view holds hair (the shadow the hair casts on the surfaces);
 * - `sampledLightsHairStrands` (on): whether the hair strands' samples are lit by the sampled lighting (R `HairStrands`);
 * - `sampledLightsFastClear` (off), `sampledLightsHairFastClear` (on), `sampledLightsFrontLayerFastClear` (on):
 *   whether a pass skips its empty tiles and clears only the borders its filters read, for the
 *   surfaces, the hair strands and the nearest translucent layer;
 * - `sampledLightsFrontLayer` (off): whether the nearest translucent layer is lit by the same sampled pass as its own pixels (the pass reads the layer's colour, normal and depth the transparents'
 *   front pass writes) and no more by the lights loop; `sampledLightsFrontLayerSpecularOnly` (off) only its specular light, the diffuse left to the translucent light volume;
 *   `sampledLightsFrontLayerSoftShadows` (on) whether an area light's penumbra is sampled for it; `sampledLightsFrontLayerScreenTraces` (off) whether its rays march the depth;
 *   `sampledLightsFrontLayerTemporal` (on) and `sampledLightsFrontLayerSpatial` (on) its two filters;
 * - `sampledLightsTemporal` (on), `sampledLightsTemporalHistoryDistance` (0.03): the accumulation
 *   over time and the relative distance past which an earlier image is discarded;
 * - `sampledLightsTemporalMinFrames` (4), `sampledLightsTemporalMaxFrames` (12) and `sampledLightsTemporalClampScale` (1): the history's least length after a miss,
 *   its longest, and how permissive the neighbourhood clamp is (higher: more ghosting, less noise);
 * - `sampledLightsGuideByHistoryFilter` (on): whether the sets of the lights each tile saw and did not see are joined with the four neighbouring tiles' before they guide the next image;
 * - `sampledLightsPowerDelta` (on) and `sampledLightsPowerDeltaLightPatterns` (off): whether the change of each light's power since the image before drives the draw, so that a light just
 *   turned on counts as visible at once, and whether the light pattern is in that power (evaluated once, at the light's place);
 * - `sampledLightsSpatial` (on), `sampledLightsSpatialDepthWeight` (10000), `sampledLightsSpatialRadius` (8 px), `sampledLightsSpatialSamples` (4),
 *   `sampledLightsSpatialDisocclusionFrames` (2), `sampledLightsSpatialDisocclusionDiffuseVariance` (2) and `…SpecularVariance` (1),
 *   `sampledLightsSpatialHistoryVariance` (on) and `sampledLightsSpatialHistoryDeviation` (0.15): the filter over the neighbours of a pixel that the history leaves noisy;
 * - `sampledLightsVolumeDownsample` (2, 0 or 2), `sampledLightsVolumeWorldSpaceTraces` (on) and `sampledLightsVolumeGuideByHistory` (on): the cells one drawn cell covers along each axis (the
 *   2 by 2 by 2 cells of a block share their draw), whether the kept lights are shadowed by the world field too, and whether a light hidden in the image before is drawn less;
 * - `sampledLightsVolumeGridPixelSize` (8 px), `sampledLightsVolumeGridSizeZ` (128), `sampledLightsVolumeDepthDistributionScale` (32) and `sampledLightsVolumeHzbOcclusionTest` (on): the froxel grid of the volume
 *   (the pixels of a voxel across, its depth slices, how they spread over the depth) and whether the voxels hidden behind the surfaces are skipped;
 * - `sampledLightsVolumeUnified` (on) and `sampledLightsTranslucentLightVolume` (on): whether the translucent light volume lights its local lights from the samples the fog's volume drew
 *   (the voxels' samples are shared, a light weighing by the larger of its two lights and traced for both), and whether it is lit by the sampled lighting at all;
 * - `sampledLightsTranslucentLightVolumeDownsample` (2, 1 or 2), `…SamplesPerVoxel` (2), `…MinSampleWeight` (0.1) and `…GuideByHistory` (on): where the translucent light volume does not share the fog's samples, the cells
 *   one drawn cell covers along each axis, the samples of a cell, the least a sample weighs and whether a light hidden in the image before is drawn less;
 * - THE DEBUG VIEWS (diagnostic modes `sampled-lights-…`): `sampledLightsVisualize` (0, 1 to 16) the numbered view shown in place of a named mode — 1 the overview of the
 *   shadow casters, 2 the shadow casters, 3 their quality, 4 and 5 the denoiser's overviews, 6 to 16 the denoiser's own images, each view named in `docs/SDK.md` —;
 *   `sampledLightsVisualizeShadowCasterMissingDistance` (0.5 m) and `…PoorDistance` (0.25 m) how far a traced surface may lie from the drawn one before the quality view calls it missing or mismatching;
 *   `sampledLightsHardwareRayTracing` (on, with the project's `rayTracingEnable` switch), `sampledLightsEvaluateMaterialMode` (0, 0 to 2) and `sampledLightsForceTwoSided` (on): whether the two shadow caster views cast one ray a pixel from the eye through the scene's triangles and paint what it meets, whether the rays honour the surfaces' cut-out masks (0 no, 1 and 2 yes), and whether they meet the back of one-sided triangles;
 *   `sampledLightsVisualizeTileClassification` (0, 1 to 6) the tiles of the classification drawn over the image — 1 the surfaces' tiles, 2 the downsampled tiles, 3 and 4 the hair strands', 5 and 6 the nearest
 *   translucent layer's —;
 *   `sampledLightsVisualizeLightComplexity` (0, 1 to 5: the surfaces, the hair strands, the nearest translucent layer, the volume, the translucent light volume) the light complexity view of an input — the cell's lights under the cursor
 *   with their weights, kinds and visibility, drawn to the pixel, and a heat map of the cost of sampling —, which the diagnostic modes `sampled-lights-complexity-…` also choose (the surfaces and the nearest translucent layer are drawn, the hair strands and the volumes not yet);
 *   `…MaxLights` (32) the lights the list shows, `…MaxCost` (32) the cost the heat map's red stands for, `…Freeze` (off) keeps the list and the lines of the image it was on, `…Dump` (off) writes the list to the console,
 *   `…Heatmap` (on) and `…LightColor` (on) the two checkboxes of the view: the heat map, and the lines and symbols of the lights in their colour rather than green;
 *   `sampledLightsDebug` (0, 1 to 5: the surfaces, the volume, the translucent light volume, the hair strands, the nearest layer) which input the debug prints speak of, `sampledLightsDebugTraceStats` (off) the
 *   count of rays each trace method got, and `sampledLightsDebugCursorX` / `…Y` (-1, the middle of the image) the pixel the light list and the prints inspect;
 * - `sampledLightsVolume` (on), `sampledLightsVolumeSamplesPerVoxel` (2) and `sampledLightsVolumeMinSampleWeight` (0.1): whether the local lights lit the volumetric fog's
 *   cells by samples, the samples of a cell (4 or more take 4, less 2) and the least a sample weighs in a cell's light for the lights to be drawn at all. The fog's grid is the volume's
 *   (it has its own cell size, depth law, history and hidden-cell skip).
 */
const SAMPLED_LIGHTS_SHADOW_METHODS = ['rayTracing', 'pagedShadowMap'] as const

export const SAMPLED_LIGHTS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the view lights with the sampled lighting (false, the default): each pixel draws a
     *  few lights among the many that reach it, traces one shadow ray per draw and denoises the
     *  result over time and space, so the cost of many shadow casting lights stays fixed.
     *  @defaultValue false */
    sampledLights: flag('sampledLights', false),
    /** Whether the hair strands’ samples are lit by the sampled lighting, their lights drawn and
     *  traced through the hair voxels (true, the default). @defaultValue true */
    sampledLightsHairStrands: flag('sampledLightsHairStrands', true),
    /** Whether the surfaces’ rays traced through the distance field are also marched through the
     *  hair strands’ voxels, so that hair shades the surfaces (true, the default); only where the
     *  view holds hair. @defaultValue true */
    sampledLightsHairVoxelTraces: flag('sampledLightsHairVoxelTraces', true),
    /** Whether directional lights join the sampled lighting (false, the default). @defaultValue
     *  false */
    sampledLightsDirectional: flag('sampledLightsDirectional', false),
    /** How a light that names no shadow method is shadowed by the sampled lighting: 'rayTracing'
     *  (the default), traced rays, or 'pagedShadowMap', the paged shadow maps. Takes one of
     *  'rayTracing', 'pagedShadowMap'. @defaultValue "rayTracing" */
    sampledLightsShadowMethod: choiceSetting(
      'sampledLightsShadowMethod',
      'rayTracing',
      SAMPLED_LIGHTS_SHADOW_METHODS,
    ),
    /** The pixels one sampled pixel covers: 0 one, 1 two (a checkerboard), 2 four (the default).
     *  Takes a whole number from 0 to 2. @defaultValue 2 */
    sampledLightsDownsample: integer('sampledLightsDownsample', 2, [0, 2]),
    /** The same as sampledLightsDownsample for the hair strands (0, the default). Takes a whole
     *  number from 0 to 2. @defaultValue 0 */
    sampledLightsHairDownsample: integer('sampledLightsHairDownsample', 0, [0, 2]),
    /** The samples of one sampled pixel (4, the default): 4 or more take a 2 by 2 layout, 2 or 3 a
     *  2 by 1, 1 one. Takes a whole number of at least 1. @defaultValue 4 */
    sampledLightsSamplesPerPixel: countSetting('sampledLightsSamplesPerPixel', 4, 1),
    /** The same as sampledLightsSamplesPerPixel for the hair strands (4, the default). Takes a
     *  whole number of at least 1. @defaultValue 4 */
    sampledLightsHairSamplesPerPixel: countSetting('sampledLightsHairSamplesPerPixel', 4, 1),
    /** The weight under which a sample is skipped as too faint to show (0.001, the default). Takes
     *  a finite number of at least 0. @defaultValue 0.001 */
    sampledLightsMinSampleWeight: nonNegativeSetting('sampledLightsMinSampleWeight', 0.001),
    /** The base colour luminance the early light culling assumes (0.18, the default); higher culls
     *  less (the least light weighed is the least sample weight over it), 0 culls nothing early.
     *  Takes a finite number of at least 0. @defaultValue 0.18 */
    sampledLightsAttenuationFalloff: nonNegativeSetting('sampledLightsAttenuationFalloff', 0.18),
    /** Whether a light that was hidden in the last image is drawn less often (true, the default),
     *  which lessens noise where a bright light is shadowed. @defaultValue true */
    sampledLightsGuideByHistory: flag('sampledLightsGuideByHistory', true),
    /** Whether each tile's sets of seen and hidden lights are joined with its four neighbours'
     *  before they guide the next image (true, the default), which spreads what is known of a light
     *  to the tiles beside it; needs sampledLightsGuideByHistory. @defaultValue true */
    sampledLightsGuideByHistoryFilter: flag('sampledLightsGuideByHistoryFilter', true),
    /** The share, from 0 to 1 (0.1, the default), of its weight in the draw that a light hidden in
     *  the last image keeps. Takes a number from 0 to 1. @defaultValue 0.1 */
    sampledLightsHiddenWeight: number('sampledLightsHiddenWeight', 0.1, [0, 1]),
    /** The same share (0.4, the default) for a pixel that has no history. Takes a number from 0 to
     *  1. @defaultValue 0.4 */
    sampledLightsHiddenWeightOnHistoryMiss: number(
      'sampledLightsHiddenWeightOnHistoryMiss',
      0.4,
      [0, 1],
    ),
    /** The most of the samples, from 0 to 1 (0.5, the default), the directional lights may take;
     *  higher makes them better and the local lights worse. Takes a number from 0 to 1.
     *  @defaultValue 0.5 */
    sampledLightsDirectionalFraction: number('sampledLightsDirectionalFraction', 0.5, [0, 1]),
    /** The weight (0.01, the default) under which the directional lights are not held to their
     *  fraction. Takes a finite number of at least 0. @defaultValue 0.01 */
    sampledLightsDirectionalMinClampWeight: nonNegativeSetting(
      'sampledLightsDirectionalMinClampWeight',
      0.01,
    ),
    /** Whether a ray that repeats another is skipped (true, the default): two to the same point
     *  light, or one outside a penumbra. @defaultValue true */
    sampledLightsMergeRays: flag('sampledLightsMergeRays', true),
    /** Whether the paged shadow maps’ pages are marked from the drawn samples alone (true, the
     *  default). @defaultValue true */
    sampledLightsPagedShadowMarkPages: flag('sampledLightsPagedShadowMarkPages', true),
    /** Whether the filters spare the pixels the draw sampled well, passing their signal through
     *  (true, the default). @defaultValue true */
    sampledLightsShadingConfidence: flag('sampledLightsShadingConfidence', true),
    /** The most a sample weighs when it is shaded (20, the default): low-probability samples are
     *  held to it, which lessens fireflies. Takes a finite number of at least 0. @defaultValue
     *  20 */
    sampledLightsMaxShadingWeight: nonNegativeSetting('sampledLightsMaxShadingWeight', 20),
    /** The same limit (5, the default) for a sample of a light that was hidden in the last image
     *  and turns out visible. Takes a finite number of at least 0. @defaultValue 5 */
    sampledLightsMaxShadingWeightHidden: nonNegativeSetting(
      'sampledLightsMaxShadingWeightHidden',
      5,
    ),
    /** Whether the shadow rays of the sampled lighting first march the image depth (true, the
     *  default); what they meet there shadows the sample. @defaultValue true */
    sampledLightsScreenTraces: flag('sampledLightsScreenTraces', true),
    /** The iterations of that march (50, the default). Takes a whole number of at least 1.
     *  @defaultValue 50 */
    sampledLightsScreenTraceIterations: countSetting('sampledLightsScreenTraceIterations', 50, 1),
    /** How far, in metres, the march goes along a ray (1, the default). Takes a finite number of at
     *  least 0. @defaultValue 1 */
    sampledLightsScreenTraceDistance: nonNegativeSetting('sampledLightsScreenTraceDistance', 1),
    /** The thickness of a surface the march hits, as a share of its depth (0.005, the default).
     *  Takes a finite number of at least 0. @defaultValue 0.005 */
    sampledLightsScreenTraceThickness: nonNegativeSetting(
      'sampledLightsScreenTraceThickness',
      0.005,
    ),
    /** How far, in metres, the start of the march is moved along the surface normal (0.0005, the
     *  default). Takes a finite number of at least 0. @defaultValue 0.0005 */
    sampledLightsScreenTraceNormalBias: nonNegativeSetting(
      'sampledLightsScreenTraceNormalBias',
      0.0005,
    ),
    /** Whether a hair pixel’s shadow rays march the image depth too (true, the default).
     *  @defaultValue true */
    sampledLightsScreenTraceHair: flag('sampledLightsScreenTraceHair', true),
    /** How far, in metres, the start of a hair pixel’s ray is moved along the ray (0.01, the
     *  default). Takes a finite number of at least 0. @defaultValue 0.01 */
    sampledLightsScreenTraceHairBias: nonNegativeSetting('sampledLightsScreenTraceHairBias', 0.01),
    /** The longest ray, in metres, a hair pixel casts toward a light that casts no shadow, for the
     *  hair’s self shadowing (0.2, the default); 0 casts none. Takes a finite number of at least 0.
     *  @defaultValue 0.2 */
    sampledLightsHairUnshadowedDistance: nonNegativeSetting(
      'sampledLightsHairUnshadowedDistance',
      0.2,
    ),
    /** The least distance, in metres, a ray the screen missed is handed on at when it meets the
     *  sphere holding the stand-ins of the first-person objects (0.04, the default). Takes a finite
     *  number of at least 0. @defaultValue 0.04 */
    sampledLightsFirstPersonMinimumHit: nonNegativeSetting(
      'sampledLightsFirstPersonMinimumHit',
      0.04,
    ),
    /** Whether the sampled lighting carries the subsurface transmission (true, the default).
     *  @defaultValue true */
    sampledLightsTransmission: flag('sampledLightsTransmission', true),
    /** The transmission assumed, from 0 to 1 (0.1, the default), when a sample is weighed before
     *  the transmission is traced. Takes a number from 0 to 1. @defaultValue 0.1 */
    sampledLightsTransmissionSampleWeight: number(
      'sampledLightsTransmissionSampleWeight',
      0.1,
      [0, 1],
    ),
    /** Whether the light groups block the shadowing (true, the default). @defaultValue true */
    sampledLightsLightGroups: flag('sampledLightsLightGroups', true),
    /** Whether the surfaces pass skips its empty tiles and clears only the borders its filters read
     *  (false, the default). @defaultValue false */
    sampledLightsFastClear: flag('sampledLightsFastClear', false),
    /** The same as sampledLightsFastClear for the hair strands (true, the default). @defaultValue
     *  true */
    sampledLightsHairFastClear: flag('sampledLightsHairFastClear', true),
    /** The same as sampledLightsFastClear for the nearest translucent layer (true, the default).
     *  @defaultValue true */
    sampledLightsFrontLayerFastClear: flag('sampledLightsFrontLayerFastClear', true),
    /** Whether the nearest translucent layer is lit by the sampled lights, in a pass of its own
     *  (false, the default); the lights loop then no longer lights it. @defaultValue false */
    sampledLightsFrontLayer: flag('sampledLightsFrontLayer', false),
    /** Whether the nearest translucent layer takes only the specular light of the sampled pass, its
     *  diffuse light left to the translucent light volume (false, the default). @defaultValue false */
    sampledLightsFrontLayerSpecularOnly: flag('sampledLightsFrontLayerSpecularOnly', false),
    /** Whether an area light casts a soft shadow on the nearest translucent layer (true, the
     *  default). @defaultValue true */
    sampledLightsFrontLayerSoftShadows: flag('sampledLightsFrontLayerSoftShadows', true),
    /** Whether the rays of the nearest translucent layer march the depth image first (false, the
     *  default). @defaultValue false */
    sampledLightsFrontLayerScreenTraces: flag('sampledLightsFrontLayerScreenTraces', false),
    /** Whether the nearest translucent layer accumulates its samples over time (true, the default).
     *  @defaultValue true */
    sampledLightsFrontLayerTemporal: flag('sampledLightsFrontLayerTemporal', true),
    /** Whether the nearest translucent layer is filtered over space (true, the default).
     *  @defaultValue true */
    sampledLightsFrontLayerSpatial: flag('sampledLightsFrontLayerSpatial', true),
    /** Whether the samples accumulate over time (true, the default). @defaultValue true */
    sampledLightsTemporal: flag('sampledLightsTemporal', true),
    /** The relative distance past which an earlier image is discarded (0.03, the default); lower
     *  lessens ghosting and raises flicker. Takes a finite number of at least 0. @defaultValue
     *  0.03 */
    sampledLightsTemporalHistoryDistance: nonNegativeSetting(
      'sampledLightsTemporalHistoryDistance',
      0.03,
    ),
    /** The least length, in images, the history keeps after a history miss (4, the default); higher
     *  softens and slows the transitions. Takes a whole number of at least 1. @defaultValue 4 */
    sampledLightsTemporalMinFrames: countSetting('sampledLightsTemporalMinFrames', 4, 1),
    /** The longest history, in images (12, the default): lower has less ghosting and more noise.
     *  Takes a whole number of at least 1. @defaultValue 12 */
    sampledLightsTemporalMaxFrames: countSetting('sampledLightsTemporalMaxFrames', 12, 1),
    /** How permissive the clamp of the history to its neighbourhood is (1, the default): higher
     *  increases ghosting and lessens noise and instability. Takes a finite number of at least 0.
     *  @defaultValue 1 */
    sampledLightsTemporalClampScale: nonNegativeSetting('sampledLightsTemporalClampScale', 1),
    /** Whether the change of each light’s power since the image before drives the draw (true, the
     *  default): a light just turned on is treated as visible at once. @defaultValue true */
    sampledLightsPowerDelta: flag('sampledLightsPowerDelta', true),
    /** Whether the light pattern is in that power (false, the default); it is evaluated once, at
     *  the light’s place, so it may fail for a function animated unevenly. @defaultValue false */
    sampledLightsPowerDeltaLightPatterns: flag('sampledLightsPowerDeltaLightPatterns', false),
    /** Whether the denoiser filters the light over the neighbours of a pixel (true, the default).
     *  @defaultValue true */
    sampledLightsSpatial: flag('sampledLightsSpatial', true),
    /** The scale of the depth weight of the spatial filter (10000, the default): smaller lets more
     *  samples be reused and blurs unrelated surfaces together. Takes a finite number of at least
     *  0. @defaultValue 10000 */
    sampledLightsSpatialDepthWeight: nonNegativeSetting('sampledLightsSpatialDepthWeight', 10000),
    /** The radius, in pixels, of the spatial filter’s kernel (8, the default). Takes a finite
     *  number of at least 0. @defaultValue 8 */
    sampledLightsSpatialRadius: nonNegativeSetting('sampledLightsSpatialRadius', 8),
    /** The samples of the spatial filter (4, the default); doubled while the history is short.
     *  Takes a whole number of at least 1. @defaultValue 4 */
    sampledLightsSpatialSamples: countSetting('sampledLightsSpatialSamples', 4, 1),
    /** The images after a disocclusion during which the spatial filter is boosted to lessen noise
     *  (2, the default). Takes a finite number of at least 0. @defaultValue 2 */
    sampledLightsSpatialDisocclusionFrames: nonNegativeSetting(
      'sampledLightsSpatialDisocclusionFrames',
      2,
    ),
    /** The scale of the diffuse spatial variance on a disocclusion (2, the default): higher lessens
     *  noise and sharpness. Takes a finite number of at least 0. @defaultValue 2 */
    sampledLightsSpatialDisocclusionDiffuseVariance: nonNegativeSetting(
      'sampledLightsSpatialDisocclusionDiffuseVariance',
      2,
    ),
    /** The scale of the specular spatial variance on a disocclusion (1, the default). Takes a
     *  finite number of at least 0. @defaultValue 1 */
    sampledLightsSpatialDisocclusionSpecularVariance: nonNegativeSetting(
      'sampledLightsSpatialDisocclusionSpecularVariance',
      1,
    ),
    /** Whether the spatial variance of the history drives the spatial filter (true, the default).
     *  @defaultValue true */
    sampledLightsSpatialHistoryVariance: flag('sampledLightsSpatialHistoryVariance', true),
    /** The deviation of the history’s spatial variance above which the spatial filter is applied
     *  (0.15, the default). Takes a number from 0 to 1. @defaultValue 0.15 */
    sampledLightsSpatialHistoryDeviation: number(
      'sampledLightsSpatialHistoryDeviation',
      0.15,
      [0, 1],
    ),
    /** The fog cells one drawn cell covers along each axis: 0 or 1 one, 2 two (the default); the 2
     *  by 2 by 2 cells of a block share their draw. Takes a whole number from 0 to 2. @defaultValue
     *  2 */
    sampledLightsVolumeDownsample: integer('sampledLightsVolumeDownsample', 2, [0, 2]),
    /** Whether the lights kept for a fog cell are also shadowed by the world field (true,
     *  the default); needs the field. @defaultValue true */
    sampledLightsVolumeWorldSpaceTraces: flag('sampledLightsVolumeWorldSpaceTraces', true),
    /** Whether a light hidden from the fog cell in the image before is drawn less (true, the
     *  default). @defaultValue true */
    sampledLightsVolumeGuideByHistory: flag('sampledLightsVolumeGuideByHistory', true),
    /** The pixels one voxel of the fog sampling’s grid covers across (8, the default). Takes a
     *  whole number of at least 1. @defaultValue 8 */
    sampledLightsVolumeGridPixelSize: countSetting('sampledLightsVolumeGridPixelSize', 8, 1),
    /** The depth slices of the fog sampling’s grid (128, the default). Takes a whole number of at
     *  least 1. @defaultValue 128 */
    sampledLightsVolumeGridSizeZ: countSetting('sampledLightsVolumeGridSizeZ', 128, 1),
    /** How the depth slices spread over the depth: higher puts more of them near the eye (32, the
     *  default). Takes a finite number of at least 0. @defaultValue 32 */
    sampledLightsVolumeDepthDistributionScale: nonNegativeSetting(
      'sampledLightsVolumeDepthDistributionScale',
      32,
    ),
    /** Whether the fog sampling skips the voxels hidden behind the surfaces (true, the default).
     *  @defaultValue true */
    sampledLightsVolumeHzbOcclusionTest: flag('sampledLightsVolumeHzbOcclusionTest', true),
    /** Whether the translucent light volume shares the samples the fog’s volume drew (true, the
     *  default). @defaultValue true */
    sampledLightsVolumeUnified: flag('sampledLightsVolumeUnified', true),
    /** Whether the translucent light volume lights its local lights from the sampled lighting
     *  (true, the default). @defaultValue true */
    sampledLightsTranslucentLightVolume: flag('sampledLightsTranslucentLightVolume', true),
    /** Where the translucent light volume has its own samples, the cells one drawn cell covers along
     *  each axis: 1 one, 2 two (the default). Takes a whole number from 1 to 2. @defaultValue 2 */
    sampledLightsTranslucentLightVolumeDownsample: integer(
      'sampledLightsTranslucentLightVolumeDownsample',
      2,
      [1, 2],
    ),
    /** The samples of a cell of the translucent light volume where it has its own (2, the default): 4 or
     *  more take 4, less 2. Takes a whole number of at least 1. @defaultValue 2 */
    sampledLightsTranslucentLightVolumeSamplesPerVoxel: countSetting(
      'sampledLightsTranslucentLightVolumeSamplesPerVoxel',
      2,
      1,
    ),
    /** The least a sample weighs in a translucent light volume cell’s light, where it has its own
     *  samples (0.1, the default). Takes a finite number of at least 0. @defaultValue 0.1 */
    sampledLightsTranslucentLightVolumeMinSampleWeight: nonNegativeSetting(
      'sampledLightsTranslucentLightVolumeMinSampleWeight',
      0.1,
    ),
    /** Whether a light hidden from a translucent light volume cell in the image before is drawn less,
     *  where it has its own samples (true, the default). @defaultValue true */
    sampledLightsTranslucentLightVolumeGuideByHistory: flag(
      'sampledLightsTranslucentLightVolumeGuideByHistory',
      true,
    ),
    /** Whether the local lights light the volumetric fog by samples, in place of every light of the
     *  cell (true, the default). @defaultValue true */
    sampledLightsVolume: flag('sampledLightsVolume', true),
    /** The samples of a fog cell (2, the default): 4 or more take 4, less 2. Takes a whole number
     *  of at least 1. @defaultValue 2 */
    sampledLightsVolumeSamplesPerVoxel: countSetting('sampledLightsVolumeSamplesPerVoxel', 2, 1),
    /** The least a sample weighs in a fog cell’s light, as a share of the cell’s light, for the
     *  cell to be lit by samples at all (0.1, the default). Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    sampledLightsVolumeMinSampleWeight: nonNegativeSetting(
      'sampledLightsVolumeMinSampleWeight',
      0.1,
    ),
    /** The numbered debug view of the sampled lighting shown in place of the image (0, none, the
     *  default): 1 the overview of the shadow casters, 2 the shadow casters, 3 their quality, 4 and
     *  5 the denoiser overviews, 6 the shading confidence, 7 the frames accumulated, 8 the upsample
     *  mask, 9 and 10 the diffuse and specular demodulation, 11 and 12 their deviation, 13 and 14
     *  the history’s spatial deviation, 15 and 16 the history clamp. Takes a whole number from 0 to
     *  16. @defaultValue 0 */
    sampledLightsVisualize: integer('sampledLightsVisualize', 0, [0, 16]),
    /** In the shadow caster quality view, how far in metres the surface the rays hit may lie behind
     *  the drawn one before it is painted missing (0.5, the default), relaxed at a grazing angle.
     *  Takes a finite number of at least 0. @defaultValue 0.5 */
    sampledLightsVisualizeShadowCasterMissingDistance: nonNegativeSetting(
      'sampledLightsVisualizeShadowCasterMissingDistance',
      0.5,
    ),
    /** In the shadow caster quality view, how far in metres the surface the rays hit may lie in
     *  front of the drawn one before it is painted mismatching (0.25, the default), relaxed at a
     *  grazing angle. Takes a finite number of at least 0. @defaultValue 0.25 */
    sampledLightsVisualizeShadowCasterPoorDistance: nonNegativeSetting(
      'sampledLightsVisualizeShadowCasterPoorDistance',
      0.25,
    ),
    /** Whether the shadow caster views (2 and 3, and the overview) cast one ray from the eye
     *  through each pixel against the scene’s triangles and paint what it meets, as the reference
     *  does with its hardware rays (true, the default; off with the project’s rayTracing switch).
     *  @defaultValue true */
    sampledLightsHardwareRayTracing: gatedFlag(
      'sampledLightsHardwareRayTracing',
      true,
      'rayTracingEnable',
    ),
    /** Whether the shadow caster views’ rays honour the surfaces’ cut-out masks (0, none, the
     *  default: the rays meet every triangle whole; 1 and 2 evaluate the masks, the reference’s
     *  any-hit and closest-hit evaluation, which meet the same surface here). Takes a whole number
     *  from 0 to 2. @defaultValue 0 */
    sampledLightsEvaluateMaterialMode: integer('sampledLightsEvaluateMaterialMode', 0, [0, 2]),
    /** Whether the shadow caster views’ rays meet the back of one-sided triangles as well as their
     *  front (true, the default); false culls the backs. @defaultValue true */
    sampledLightsForceTwoSided: flag('sampledLightsForceTwoSided', true),
    /** The tiles of the classification drawn over the image (0, none, the default): 1 the surfaces’
     *  tiles, 2 the downsampled tiles, 3 and 4 the hair strands’, 5 and 6 the nearest translucent
     *  layer’s; each tile type has its colour and a count is written. Takes a whole number from 0
     *  to 6. @defaultValue 0 */
    sampledLightsVisualizeTileClassification: integer(
      'sampledLightsVisualizeTileClassification',
      0,
      [0, 6],
    ),
    /** The light complexity view of one input (0, none, the default): 1 the surfaces, 2 the hair
     *  strands, 3 the nearest translucent layer, 4 the volume, 5 the translucent light volume. Takes a
     *  whole number from 0 to 5. @defaultValue 0 */
    sampledLightsVisualizeLightComplexity: integer(
      'sampledLightsVisualizeLightComplexity',
      0,
      [0, 5],
    ),
    /** The most lights the light complexity list shows (32, the default); the lights are sorted by
     *  weight, the heaviest first. Takes a whole number of at least 0. @defaultValue 32 */
    sampledLightsVisualizeLightComplexityMaxLights: countSetting(
      'sampledLightsVisualizeLightComplexityMaxLights',
      32,
      0,
    ),
    /** The cost the light complexity heat map paints red (32, the default), a lower cost going
     *  through yellow, green and cyan to blue, a pixel with no cost left grey. Takes a finite
     *  number of at least 0. @defaultValue 32 */
    sampledLightsVisualizeLightComplexityMaxCost: nonNegativeSetting(
      'sampledLightsVisualizeLightComplexityMaxCost',
      32,
    ),
    /** Whether the light complexity view keeps the list and the lines it last drew (false, the
     *  default), so that the cursor can leave the pixel and the camera move; the heat map is then
     *  not drawn. @defaultValue false */
    sampledLightsVisualizeLightComplexityFreeze: flag(
      'sampledLightsVisualizeLightComplexityFreeze',
      false,
    ),
    /** Whether the light complexity list is written to the console (false, the default): once each
     *  time the option is turned on, with the name, the weight and its share, the visibility, the
     *  kind and the place of every light. @defaultValue false */
    sampledLightsVisualizeLightComplexityDump: flag(
      'sampledLightsVisualizeLightComplexityDump',
      false,
    ),
    /** Whether the light complexity view paints the heat map of the cost (true, the default), the
     *  image in grey times the colour of the cost; false leaves the image as it is. @defaultValue
     *  true */
    sampledLightsVisualizeLightComplexityHeatmap: flag(
      'sampledLightsVisualizeLightComplexityHeatmap',
      true,
    ),
    /** Whether the lines and symbols of the lights in the light complexity view are in the light’s
     *  own colour, dimmed when it was not seen (true, the default), or green, dark green when not
     *  seen. @defaultValue true */
    sampledLightsVisualizeLightComplexityLightColor: flag(
      'sampledLightsVisualizeLightComplexityLightColor',
      true,
    ),
    /** Which input the sampled lighting’s debug prints speak of (0, none, the default): 1 the
     *  surfaces, 2 the volume, 3 the translucent light volume, 4 the hair strands, 5 the nearest
     *  translucent layer. Takes a whole number from 0 to 5. @defaultValue 0 */
    sampledLightsDebug: integer('sampledLightsDebug', 0, [0, 5]),
    /** Whether the count of rays each trace method got is written on the image (false, the
     *  default); needs sampledLightsDebug. @defaultValue false */
    sampledLightsDebugTraceStats: flag('sampledLightsDebugTraceStats', false),
    /** The pixel column the light list and the prints inspect (-1, the default: the middle of the
     *  image). Takes a whole number from -1 to 65535. @defaultValue -1 */
    sampledLightsDebugCursorX: integer('sampledLightsDebugCursorX', -1, [-1, 65535]),
    /** The pixel row the light list and the prints inspect (-1, the default: the middle of the
     *  image). Takes a whole number from -1 to 65535. @defaultValue -1 */
    sampledLightsDebugCursorY: integer('sampledLightsDebugCursorY', -1, [-1, 65535]),
  }))()

/** The field of one sampled lighting setting of the view. */
export type SampledLightsField = keyof typeof SAMPLED_LIGHTS_RULES
/** The sampled lighting's settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type SampledLightsOptions = SettingOptions<typeof SAMPLED_LIGHTS_RULES>
