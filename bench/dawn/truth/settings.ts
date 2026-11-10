// What a truth image is drawn with (#1553): the highest quality preset, the maxima of the shadows
// and the reflections below, and the engine's reference mode at 16 samples a pixel. The table is
// data, printed in every truth's record: change a value here and the next truth says so.

/** The quality preset a truth is drawn at: the highest. */
export const TRUTH_PRESET = 'cinematic'

/** Samples a pixel and axis: 4 gives the 16 samples of a truth. */
export const TRUTH_FACTOR = 4

/** The most frames a truth waits for the view to hold its image. */
export const TRUTH_HOLD_FRAMES = 1200

/**
 * The maxima of the shadows and the reflections over the preset, each a setting of its group
 * (`world.shadows`, `world.reflections`; names, ranges and defaults in
 * `packages/sdk-core/src/contracts/shadowOptions.ts`, `shadowMapOptions.ts`,
 * `reflectionOptions.ts`). The reflections' level `cinematic` already traces a ray a pixel.
 */
export const TRUTH_MAXIMA = {
  shadows: {
    // Rays and samples per ray of the soft shadows, the sun's and the local lights'.
    shadowRayCountDirectional: 16,
    shadowSamplesPerRayDirectional: 64,
    shadowRayCountLocal: 16,
    shadowSamplesPerRayLocal: 64,
    // The shadow maps' resolution and the levels of detail they take of the geometry.
    shadowMaxCsmResolution: 8192,
    shadowResolutionLodBiasDirectional: -2,
    shadowResolutionLodBiasLocal: -2,
    shadowGeometryLodBias: 0,
  },
  reflections: {
    // The history a pixel accumulates, the ray directions of the cache and the neighbours read.
    reflectionMaxFramesAccumulated: 32,
    reflectionMaxRayDirections: 4096,
    reflectionBilateralSamples: 8,
  },
} as const

/** What the record of a truth says it was drawn with. */
export const TRUTH_SETTINGS = {
  preset: TRUTH_PRESET,
  factor: TRUTH_FACTOR,
  samples: TRUTH_FACTOR ** 2,
  holdFrames: TRUTH_HOLD_FRAMES,
  maxima: TRUTH_MAXIMA,
} as const

/** The groups `BENCH_WORLD` holds, the truth's maxima over any the run was given. */
function truthGroups(given: string | undefined) {
  const groups = JSON.parse(given || '{}') as Record<string, Record<string, unknown>>
  for (const [group, maxima] of Object.entries(TRUTH_MAXIMA))
    groups[group] = { ...groups[group], ...maxima }
  return groups
}

/** Puts the truth's world into `env`, where the page's `createWorld` reads it (`page/page.ts`): the
 *  reference mode, the preset, the maxima. */
export function truthEnvironment(env: NodeJS.ProcessEnv) {
  env.BENCH_REFERENCE = JSON.stringify({ factor: TRUTH_FACTOR, holdFrames: TRUTH_HOLD_FRAMES })
  env.BENCH_QUALITY = TRUTH_PRESET
  env.BENCH_WORLD = JSON.stringify(truthGroups(env.BENCH_WORLD))
}
