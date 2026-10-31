/**
 * THE REFLECTIONS' LEVELS: the values each quality level holds (`REFLECTION_LEVEL_KNOBS`), apart from the settings
 * that read them (`./reflectionOptions.ts`). The levels are the reference's own scalability rows of its reflections:
 * the lowest allows none; the second, `medium`, the screen's reflections alone (the reference's medium row allows no
 * traced reflection and keeps its screen-space ones): the rays march the screen and go no further, with the sampling
 * of the next row; then `high`, which traces one ray in a block of two pixels a side, reads three of the rays
 * around a pixel, filters at least a little, stops the rays of foliage pixels at a roughness of 0.2 (and the screen probes' rough specular
 * of them at 0.4) and traces no ray for the transparents' front layer; `ultra`, the default, which traces a
 * ray a pixel, reads five and filters only where a ray found nothing and allows that front layer to be traced where the
 * project asks for it (`reflectionFrontLayer`); and the cinematic row, which holds the ultra values and traces that layer itself.
 */

/** The levels, `'off'` first, then from the coarsest to the finest. */
export const REFLECTION_LEVELS = ['off', 'medium', 'high', 'ultra', 'cinematic'] as const
/** A level of the reflections. */
export type ReflectionLevel = (typeof REFLECTION_LEVELS)[number]
/** The level of a view that names none: the reference's default row, a ray every pixel. */
export const DEFAULT_REFLECTION_LEVEL = 'ultra' satisfies ReflectionLevel

/** What a level that traces holds. */
export type ReflectionKnobs = {
  /** The side, in pixels, of the blocks of pixels that trace one ray each image. */
  downsample: number
  /** The neighbours' rays the reconstruction reads of a pixel at most. */
  reconstructionSamples: number
  /** The least share of the pixel's own weight the neighbours' rays weigh together, a filter where none is good. */
  reconstructionMinWeight: number
  /** The roughness past which a pixel of the subsurface or two-sided foliage models casts no ray. */
  maxRoughnessFoliage: number
  /** The roughness past which the screen probes read the rough specular of those pixels no more
   *  (`screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage`): the reflections' level sets it with their bar. */
  maxRoughnessEvaluateFoliage: number
  /** Whether the level allows the transparents' front layer to be traced at all, and whether it traces it whatever the
   *  project says: the layer is traced where it is allowed and either the level or the project's setting
   *  (`reflectionFrontLayer`) asks for it. */
  frontLayerAllowed: boolean
  frontLayerTraced: boolean
  /** Whether the level's rays go on past the screen: the scene march (the global distance field), the far screen trace
   *  and the radiance cache. False, the screen's reflections stand alone, and a ray the screen does not answer falls to
   *  what a ray no stage settled is given (the environment through its lobe, the screen probes' rough light). */
  sceneTraces: boolean
}

/** The values of each level that traces. */
export const REFLECTION_LEVEL_KNOBS: Readonly<
  Record<Exclude<ReflectionLevel, 'off'>, ReflectionKnobs>
> = {
  // The screen's reflections alone: the sampling of `high`, no ray past the screen.
  medium: {
    downsample: 2,
    reconstructionSamples: 3,
    reconstructionMinWeight: 1,
    maxRoughnessFoliage: 0.2,
    maxRoughnessEvaluateFoliage: 0.4,
    frontLayerAllowed: false,
    frontLayerTraced: false,
    sceneTraces: false,
  },
  high: {
    downsample: 2,
    reconstructionSamples: 3,
    reconstructionMinWeight: 1,
    maxRoughnessFoliage: 0.2,
    maxRoughnessEvaluateFoliage: 0.4,
    frontLayerAllowed: false,
    frontLayerTraced: false,
    sceneTraces: true,
  },
  ultra: {
    downsample: 1,
    reconstructionSamples: 5,
    reconstructionMinWeight: 0,
    maxRoughnessFoliage: 0.4,
    maxRoughnessEvaluateFoliage: 0.8,
    frontLayerAllowed: true,
    frontLayerTraced: false,
    sceneTraces: true,
  },
  cinematic: {
    downsample: 1,
    reconstructionSamples: 5,
    reconstructionMinWeight: 0,
    maxRoughnessFoliage: 0.4,
    maxRoughnessEvaluateFoliage: 0.8,
    frontLayerAllowed: true,
    frontLayerTraced: true,
    sceneTraces: true,
  },
}

/** What each quality preset below the top writes of the level: the lowest allows no reflection; `balanced` and
 *  `fine` take `high`, every source of reflection (the screen's, then the scene's past it) sampled in blocks of two
 *  pixels — a deliberate step above the reference's medium row, which keeps the screen's reflections alone: past the
 *  screen it costs 0.1 to 0.9 ms (clock, light-that-bounces, from-clay-to-chrome, long-district) and keeps what leaves
 *  the screen reflected (`runtime/qualityLevels.ts`); `max` writes nothing, the default `ultra`; `cinematic` is the
 *  level of its own name, the reference's fifth row. `medium` stays a level a project may ask for. */
export const REFLECTION_PRESET_LEVELS = {
  smooth: { reflectionQuality: 'off' },
  balanced: { reflectionQuality: 'high' },
  fine: { reflectionQuality: 'high' },
  cinematic: { reflectionQuality: 'cinematic' },
} as const
