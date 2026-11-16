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
 * settings, as `./settingRules.ts` says.
 *
 * The probe
 * cache it reads is its own, by default: levels of probes shaped by the `translucentBounceProbeCache*` settings (the first level's reach,
 * the growth of the next, the cells a side, the map of a probe, its levels of detail, the probes traced an image, the pool of probes, the
 * radius the probes' maps are read through), as many levels as cover `translucentBounceEndDistance`, marked by the cells alone at their own
 * points. With `translucentBounceShareProbeCacheWithOpaque` the cells read the world's probes' cache instead and mark the probes they read
 * in it, in a cascade `translucentBounceProbeCacheClipmapBias` coarser than the one that covers them. The quality presets write the cells'
 * side, the march, the filter and the cache (`TRANSLUCENT_BOUNCE_PRESET_LEVELS`).
 */

const TRANSLUCENT_BOUNCE_LIGHTING_DATA_FORMATS = ['global', 'r11g11b10', 'rgba16', 'rgba32'] as const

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
    /** Metres, above 0; 25 by default. Takes a finite number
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
/**
 *  The coarsest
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
