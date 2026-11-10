// What a truth image is drawn with (#1553): the highest quality preset, the maxima of the shadows
// and the reflections below, and the engine's reference mode at 16 samples a pixel. The table is
// data, printed in every truth's record: change a value here and the next truth says so.

/** The quality preset a truth is drawn at: the highest. */
const TRUTH_PRESET = 'cinematic'

/** Samples a pixel and axis: 4 gives the 16 samples of a truth. */
const TRUTH_FACTOR = 4

/** The most frames and seconds a truth waits for the view to hold its image: the engine refuses
 *  the camera by name past either (`REFERENCE_NOT_HELD`). A truth is drawn offline, its time no
 *  target but on a light scene: on a heavy one a frame at the truth's settings takes seconds
 *  (long-district at 4112 × 2294: 2.6 s), and its hold hundreds of them. */
const TRUTH_HOLD_FRAMES = 1200
const TRUTH_HOLD_SECONDS = 1800

/** The most seconds a truth's samples take once the view holds, beside its hold: the engine refuses
 *  the camera by name past it (`REFERENCE_SAMPLE_NOT_DRAWN`), and the play's timeout grants it to
 *  each camera (`truthTimeoutS`), sixteen frames of seconds each and their reads. */
const TRUTH_SAMPLES_SECONDS = 600

/**
 * The maxima of the shadows and the reflections over the preset, each a setting of its group
 * (`world.shadows`, `world.reflections`; names, ranges and defaults in
 * `packages/sdk-core/src/contracts/shadowOptions.ts`, `shadowMapOptions.ts`,
 * `reflectionOptions.ts`). The reflections' level `cinematic` already traces a ray a pixel.
 */
const TRUTH_MAXIMA = {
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
    // The page pool the finer maps fill: the most the device binds (`vsmPoolPagesBound`), so the
    // pool's pressure raises no resolution bias, which would refuse the truth
    // (`REFERENCE_SHADOWS_REDUCED`).
    shadowMaxPhysicalPages: 16384,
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
  holdSeconds: TRUTH_HOLD_SECONDS,
  samplesSeconds: TRUTH_SAMPLES_SECONDS,
  maxima: TRUTH_MAXIMA,
} as const

/** The seconds a truth play may take: the run's own `timeout` for the page's load, warm-up and
 *  segments, and for each camera it captures (`shots`) the most its hold and its samples take — so a
 *  view that never holds ends as the engine's refusal (`REFERENCE_NOT_HELD`), never as the play's
 *  timeout. */
export const truthTimeoutS = (timeoutS: number, shots: number) =>
  timeoutS + shots * (TRUTH_HOLD_SECONDS + TRUTH_SAMPLES_SECONDS)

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
  env.BENCH_REFERENCE = JSON.stringify({
    factor: TRUTH_FACTOR,
    holdFrames: TRUTH_HOLD_FRAMES,
    holdSeconds: TRUTH_HOLD_SECONDS,
    samplesSeconds: TRUTH_SAMPLES_SECONDS,
  })
  env.BENCH_QUALITY = TRUTH_PRESET
  env.BENCH_WORLD = JSON.stringify(truthGroups(env.BENCH_WORLD))
}
