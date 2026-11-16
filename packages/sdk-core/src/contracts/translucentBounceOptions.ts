import {
  atLeast,
  choiceSetting as choice,
  countSetting as count,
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

/**
 * The run-time settings of the translucency global illumination volume (`packages/sdk-browser/src/lighting/translucentBounce/`): the
 * indirect light of the see-through surfaces (blend, water, transmission), held in a grid fitted to the view — a cell of
 * `translucentBounceGridPixelSize` pixels a side across the image, its depth slices spaced on a logarithm of the distance from the camera
 * out to `translucentBounceEndDistance` — and read by a surface with one filtered fetch of the cell its point falls in, in place of the gather of the world's probes
 * each of its fragments would make. Each image the cells' light is traced (a cell casts `translucentBounceTracingResolution`² cones: the
 * world field marched, the surface atlas read at the hit, the probe cache read for what the march leaves), filtered
 * in space along the three axes, projected on the two-band harmonics and blended with the volume of the image before. Run-time
 * settings, as `./settingRules.ts` says. Distances are metres, where the reference's are centimetres.
 *
 * The grid is the reference's: a cell's depth slice is `log2(depth · translucentBounceGridDistributionLogZScale +
 * translucentBounceGridDistributionLogZOffset) · translucentBounceGridDistributionZScale`, the slices counting up to the end distance. The probe
 * cache it reads is its own, by default: levels of probes shaped by the `translucentBounceProbeCache*` settings (the first level's reach,
 * the growth of the next, the cells a side, the map of a probe, its levels of detail, the probes traced an image, the pool of probes, the
 * radius the probes' maps are read through), as many levels as cover `translucentBounceEndDistance`, marked by the cells alone at their own
 * points. With `translucentBounceShareProbeCacheWithOpaque` the cells read the world's probes' cache instead and mark the probes they read
 * in it, in a cascade `translucentBounceProbeCacheClipmapBias` coarser than the one that covers them. The quality presets write the cells'
 * side, the march, the filter and the cache (`TRANSLUCENT_BOUNCE_PRESET_LEVELS`).
 */

/** The formats of the cones' light and of the ambient volume, the reference's lighting data format (0 1 2):
 *  `r11g11b10` the 11-11-10 floats (the reference's default), `rgba16` half floats (ours: more precision, on purpose), `rgba32` single floats. */
const TRANSLUCENT_BOUNCE_LIGHTING_DATA_FORMATS = ['global', 'r11g11b10', 'rgba16', 'rgba32'] as const

/** The volume's settings by field, each with the reference's default:
 *  `translucentBounce`, on — the volume is made at all; off, a surface reads the sky light's irradiance alone;
 *  `translucentBounceTraceFromVolume`, on — the cells march the world field before they read the probe cache; off, they read the
 *  cache alone;
 *  `translucentBounceHardwareRayTracing`, on — with `translucentBounceTraceFromVolume`, the cones are cast through the scene's triangles (where the
 *  scene has acceleration structures) in place of the march of the distance field;
 *  `translucentBounceProbeCache`, on — the cells read a probe cache for what the march leaves;
 *  `translucentBounceShareProbeCacheWithOpaque`, off — that cache is the world's probes' (the view probes') instead of one of the volume's own,
 *  which costs less and gives less control over the probes' spacing;
 *  `translucentBounceProbeCacheClipmapBias`, 3 — shared, the cascades the cells' reads and marks go coarser than the cascade that covers them,
 *  so that the cells that fill the view do not take the probes the surfaces need; the volume's own cache has none;
 *  `translucentBounceProbeCacheClipmapWorldExtent`, 25 — metres (2500 cm in the reference), the reach of the volume's own cache from the eye: half the side of its first level;
 *  `translucentBounceProbeCacheClipmapDistributionBase`, 2 — the growth of a level's cells over the level before it;
 *  `translucentBounceProbeCacheGridResolution`, 24 — the cells a side of a level, 1 to 256;
 *  `translucentBounceProbeCacheProbeResolution`, 8 — the texels a side of a probe's map, 8 to 64;
 *  `translucentBounceProbeCacheNumMipmaps`, 3 — the levels of detail of the maps, 1 to 3;
 *  `translucentBounceProbeCacheNumProbesToTraceBudget`, 100 — the probes traced an image, in the cost of a whole map each;
 *  `translucentBounceProbeCacheProbeAtlasResolutionInProbes`, 128 — the probes along a side of the atlas of the maps, 1 to 255, which sets the pool;
 *  `translucentBounceProbeCacheReprojectionRadiusScale`, 10 — the multiple of a probe's nearest ray start that the sphere its map is read through is as wide as;
 *  `translucentBounceLightingDataFormat`, `rgba16` — the format of the cones' light and of the ambient volume the surfaces read
 *  (`TRANSLUCENT_BOUNCE_LIGHTING_DATA_FORMATS`; `global` follows the shared `lightingDataFormat`; the directional volume is always half floats): the half floats keep more precision than the reference's
 *  11-11-10 floats (`r11g11b10`, the reference's default), on purpose; a device without the storage textures of the 11-11-10 format keeps half floats;
 *  `translucentBounceGridPixelSize`, 32 — pixels, the side of a cell across the image (the largest power of two within it is used);
 *  `translucentBounceGridDistributionLogZScale`, 1 — per metre (0.01 per centimetre in the reference), the depth slices' logarithm's scale;
 *  `translucentBounceGridDistributionLogZOffset`, 1 — the logarithm's offset;
 *  `translucentBounceGridDistributionZScale`, 4 — the slices a doubling of the depth holds;
 *  `translucentBounceEndDistance`, 80 — metres, the depth of the last slice, scaled by the scene's view distance (`worldFieldTraceViewDistance`) over
 *  20000 centimetres, the reference's default, the scale held to 0.1 to 1;
 *  `translucentBounceTracingResolution`, 3 — the cones a cell traces along a side of its octahedron;
 *  `translucentBounceMaxRayIntensity`, 20 — the most a cone brings back, in the units of the image's exposure;
 *  `translucentBounceGridCenterOffsetFromDepthBuffer`, 0.5 — cells, how far in front of the depth a cell's trace point is held, negative none;
 *  `translucentBounceOffsetThresholdToAcceptDepthBufferOffset`, 1 — cells, the nearest the point may lie behind the depth to be moved forward;
 *  `translucentBounceSpatialFilter`, on — the cones' light is filtered along the three axes;
 *  `translucentBounceSpatialFilterSampleCount`, 3 — cells either side of the filter's centre;
 *  `translucentBounceSpatialFilterStandardDeviation`, 5 — cells, the filter's Gaussian;
 *  `translucentBounceTemporalReprojection`, on — the volume is blended with the image before's, reprojected;
 *  `translucentBounceTemporalJitter`, on — the point of a cell the light is traced from, and the cone directions, turn from one image to the next;
 *  `translucentBounceTemporalHistoryWeight`, 0.9 — the share of the history kept;
 *  `translucentBounceTemporalMaxRayDirections`, 8 — the turns the cone directions take before they come round. */
export const TRANSLUCENT_BOUNCE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the translucency global illumination volume is made each image: a grid of cells
     *  fitted to the view whose indirect light see-through surfaces (blend, water, transmission)
     *  read with one fetch. true by default. @defaultValue true */
    translucentBounce: flag('translucentBounce', true),
    /** Whether each cell marches the world field before it reads the probe cache; true
     *  by default. @defaultValue true */
    translucentBounceTraceFromVolume: flag('translucentBounceTraceFromVolume', true),
    /** Whether the cones of the cells are cast through the scene's triangles (where the scene has
     *  acceleration structures, once the program is compiled) instead of marched through the world field; true by default. @defaultValue true */
    translucentBounceHardwareRayTracing: gatedFlag(
      'translucentBounceHardwareRayTracing',
      true,
      'rayTracingEnable',
    ),
    /** Whether the cells read a probe cache for the light the march leaves; true by default.
     *  @defaultValue true */
    translucentBounceProbeCache: flag('translucentBounceProbeCache', true),
    /** Whether the volume reads the world's probe cache (the view probes' cache) instead of
     *  one of its own; false by default. @defaultValue false */
    translucentBounceShareProbeCacheWithOpaque: flag(
      'translucentBounceShareProbeCacheWithOpaque',
      false,
    ),
    /** Cascades, a whole number from 0; 3 by default. Takes a whole number of at least 0.
     *  @defaultValue 3 */
    translucentBounceProbeCacheClipmapBias: count('translucentBounceProbeCacheClipmapBias', 3, 0),
    /** Metres, above 0; 25 by default (2500 centimetres in the reference). Takes a finite number
     *  above 0. @defaultValue 25 */
    translucentBounceProbeCacheClipmapWorldExtent: positive(
      'translucentBounceProbeCacheClipmapWorldExtent',
      25,
    ),
    /** From 1; 2 by default. Takes a number of at least 1. @defaultValue 2 */
    translucentBounceProbeCacheClipmapDistributionBase: number(
      'translucentBounceProbeCacheClipmapDistributionBase',
      2,
      atLeast(1),
    ),
    /** Whole number from 1 to 256; 24 by default. Takes a whole number from 1 to 256. @defaultValue
     *  24 */
    translucentBounceProbeCacheGridResolution: integer(
      'translucentBounceProbeCacheGridResolution',
      24,
      [1, 256],
    ),
    /** Whole number from 8 to 64; 8 by default. Takes a whole number from 8 to 64. @defaultValue
     *  8 */
    translucentBounceProbeCacheProbeResolution: integer(
      'translucentBounceProbeCacheProbeResolution',
      8,
      [8, 64],
    ),
    /** Whole number from 1 to 3; 3 by default. Takes a whole number from 1 to 3. @defaultValue 3 */
    translucentBounceProbeCacheNumMipmaps: integer(
      'translucentBounceProbeCacheNumMipmaps',
      3,
      [1, 3],
    ),
    /** Whole number from 1; 100 by default. Takes a whole number of at least 1. @defaultValue
     *  100 */
    translucentBounceProbeCacheNumProbesToTraceBudget: count(
      'translucentBounceProbeCacheNumProbesToTraceBudget',
      100,
      1,
    ),
    /** Whole number from 1 to 255; 128 by default. Takes a whole number from 1 to 255.
     *  @defaultValue 128 */
    translucentBounceProbeCacheProbeAtlasResolutionInProbes: integer(
      'translucentBounceProbeCacheProbeAtlasResolutionInProbes',
      128,
      [1, 255],
    ),
    /** From 0; 10 by default. Takes a finite number of at least 0. @defaultValue 10 */
    translucentBounceProbeCacheReprojectionRadiusScale: nonNegative(
      'translucentBounceProbeCacheReprojectionRadiusScale',
      10,
    ),
    /** One of global, r11g11b10, rgba16 or rgba32; rgba16 by default (global follows
     *  lightingDataFormat). Takes one of 'global', 'r11g11b10', 'rgba16', 'rgba32'. @defaultValue
     *  "rgba16" */
    translucentBounceLightingDataFormat: choice(
      'translucentBounceLightingDataFormat',
      'rgba16',
      TRANSLUCENT_BOUNCE_LIGHTING_DATA_FORMATS,
    ),
    /** Pixels, a whole number from 1 to 1024; 32 by default. Takes a whole number from 1 to 1024.
     *  @defaultValue 32 */
    translucentBounceGridPixelSize: integer('translucentBounceGridPixelSize', 32, [1, 1024]),
    /** Per metre, above 0; 1 by default (0.01 per centimetre). Takes a number of at least 0.000001.
     *  @defaultValue 1 */
    translucentBounceGridDistributionLogZScale: number(
      'translucentBounceGridDistributionLogZScale',
      1,
      atLeast(1e-6),
    ),
    /** From 0; 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    translucentBounceGridDistributionLogZOffset: nonNegative(
      'translucentBounceGridDistributionLogZOffset',
      1,
    ),
    /** Slices per doubling of the depth, above 0; 4 by default. Takes a number of at least 0.01.
     *  @defaultValue 4 */
    translucentBounceGridDistributionZScale: number(
      'translucentBounceGridDistributionZScale',
      4,
      atLeast(0.01),
    ),
    /** Metres from the camera, 0.01 to 1000; 80 by default. Takes a number from 0.01 to 1000.
     *  @defaultValue 80 */
    translucentBounceEndDistance: number('translucentBounceEndDistance', 80, [0.01, 1000]),
    /** Whole number from 1 to 16; 3 by default. Takes a whole number from 1 to 16. @defaultValue
     *  3 */
    translucentBounceTracingResolution: integer('translucentBounceTracingResolution', 3, [1, 16]),
    /** From 0; 20 by default. Takes a finite number of at least 0. @defaultValue 20 */
    translucentBounceMaxRayIntensity: nonNegative('translucentBounceMaxRayIntensity', 20),
    /** Cells, from -1; 0.5 by default. Takes a number of at least -1. @defaultValue 0.5 */
    translucentBounceGridCenterOffsetFromDepthBuffer: number(
      'translucentBounceGridCenterOffsetFromDepthBuffer',
      0.5,
      atLeast(-1),
    ),
    /** Cells, from 0; 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    translucentBounceOffsetThresholdToAcceptDepthBufferOffset: nonNegative(
      'translucentBounceOffsetThresholdToAcceptDepthBufferOffset',
      1,
    ),
    /** Whether the cones light is filtered along the three axes of the grid; true by default.
     *  @defaultValue true */
    translucentBounceSpatialFilter: flag('translucentBounceSpatialFilter', true),
    /** Cells either side of the filter centre, a whole number from 1; 3 by default (a 7 tap
     *  filter). Takes a whole number of at least 1. @defaultValue 3 */
    translucentBounceSpatialFilterSampleCount: count('translucentBounceSpatialFilterSampleCount', 3, 1),
    /** Cells, from 0.1; 5 by default. Takes a number of at least 0.1. @defaultValue 5 */
    translucentBounceSpatialFilterStandardDeviation: number(
      'translucentBounceSpatialFilterStandardDeviation',
      5,
      atLeast(0.1),
    ),
    /** Whether the volume is blended with the volume of the image before, reprojected; true by
     *  default. @defaultValue true */
    translucentBounceTemporalReprojection: flag('translucentBounceTemporalReprojection', true),
    /** Whether the point of a cell the light is traced from, and the cone directions, turn from one
     *  image to the next so the history averages them; true by default. @defaultValue true */
    translucentBounceTemporalJitter: flag('translucentBounceTemporalJitter', true),
    /** Share of the history kept each image, 0 to 1; 0.9 by default. Takes a number from 0 to 1.
     *  @defaultValue 0.9 */
    translucentBounceTemporalHistoryWeight: number('translucentBounceTemporalHistoryWeight', 0.9, [0, 1]),
    /** Whole number from 1; 8 by default. Takes a whole number of at least 1. @defaultValue 8 */
    translucentBounceTemporalMaxRayDirections: count('translucentBounceTemporalMaxRayDirections', 8, 1),
  }))()
/** What each quality preset writes over the defaults, the reference's own scalability rows of this volume: the second level (`balanced`) makes
 *  cells of 128 pixels, marches no distance field from them, filters nothing and shares the world's probes' cache; the third (`fine`) cells of
 *  64 pixels, no march, and a cache of its own of 70 probes traced an image; the fourth (`max`) is the defaults, cells of 32 pixels with the
 *  march and the filter; the cinematic one adds a fourth cone a side, maps of 16 texels a probe and 350 probes traced an image. The coarsest
 *  preset makes no volume (its view probes are off), so it writes nothing (`runtime/qualityLevels.ts`). */
export const TRANSLUCENT_BOUNCE_PRESET_LEVELS = {
  smooth: {},
  balanced: {
    translucentBounceGridPixelSize: 128,
    translucentBounceTraceFromVolume: false,
    translucentBounceShareProbeCacheWithOpaque: true,
    translucentBounceSpatialFilter: false,
    translucentBounceProbeCacheGridResolution: 12,
    translucentBounceProbeCacheNumProbesToTraceBudget: 30,
  },
  fine: {
    translucentBounceGridPixelSize: 64,
    translucentBounceTraceFromVolume: false,
    translucentBounceProbeCacheNumProbesToTraceBudget: 70,
  },
  cinematic: {
    translucentBounceTracingResolution: 4,
    translucentBounceProbeCacheProbeResolution: 16,
    translucentBounceProbeCacheNumProbesToTraceBudget: 350,
  },
} as const satisfies Record<string, Partial<TranslucentBounceValues>>
/** The field of one setting of the volume. */
export type TranslucentBounceField = keyof typeof TRANSLUCENT_BOUNCE_RULES
/** The volume's settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type TranslucentBounceOptions = SettingOptions<typeof TRANSLUCENT_BOUNCE_RULES>
/** The volume's settings with every field set. */
export type TranslucentBounceValues = SettingValues<typeof TRANSLUCENT_BOUNCE_RULES>
