/**
 * THE REFLECTIONS' LEVELS: the values each quality level holds (`REFLECTION_LEVEL_KNOBS`), apart from the settings
 * that read them (`./reflectionOptions.ts`).
 */

/** The levels, `'off'` first, then from the coarsest to the finest. */
export const REFLECTION_LEVELS = ['off', 'medium', 'high', 'ultra', 'cinematic'] as const
/** A level of the reflections. */
export type ReflectionLevel = (typeof REFLECTION_LEVELS)[number]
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
  /** The roughness past which the view probes read the rough specular of those pixels no more
   *  (`viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage`): the reflections' level sets it with their bar. */
  maxRoughnessEvaluateFoliage: number
  /** Whether the level allows the transparents' front layer to be traced at all, and whether it traces it whatever the
   *  project says: the layer is traced where it is allowed and either the level or the project's setting
   *  (`reflectionFrontLayer`) asks for it. */
  frontLayerAllowed: boolean
  frontLayerTraced: boolean
  /** Whether the level's rays go on past the screen: the scene march (the world field), the far screen trace
   *  and the probe cache. False, the screen's reflections stand alone, and a ray the screen does not answer falls to
   *  what a ray no stage settled is given (the environment through its lobe, the view probes' rough light). */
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
    frontLayerAllowed: true,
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

/**
 *  `medium` stays a level a project may ask for. */
export const REFLECTION_PRESET_LEVELS = {
  smooth: { reflectionQuality: 'off' },
  balanced: { reflectionQuality: 'high' },
  fine: { reflectionQuality: 'high' },
  cinematic: { reflectionQuality: 'cinematic' },
} as const
