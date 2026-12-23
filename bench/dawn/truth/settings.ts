// What a reference image is drawn with: a truth (#1553) at the highest quality preset, the maxima
// of the shadows and the reflections below, and the engine's reference mode at 16 samples a pixel;
// a ghost's reference (#1598) at the play's own quality and settings, 64 samples a pixel, so that
// what it is held to differs from the live image by the image's memory alone. Each table is data,
// printed in every reference's record: change a value here and the next reference says so.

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
    // A sun's ray stops at this many times the receiver's distance to the eye. At the default 1.5 it misses an occluder
    // further up, whose wide shadow the reference then draws lit or, the far occluder held across the near one's edge, dark: a
    // plate 21 m over a wall seen from 8 m (#1497).
    shadowMarchRayLengthScaleDirectional: 6,
    // The shadow maps' resolution and the levels of detail they take of the geometry.
    shadowCascadeMaxResolution: 8192,
    shadowResolutionLodBiasDirectional: -2,
    shadowResolutionLodBiasLocal: -2,
    shadowGeometryLodBias: 0,
    // The page pool the finer maps fill: the most the device binds (`pagedShadowPoolPagesBound`), so the
    // pool's pressure raises no resolution bias, which would refuse the truth
    // (`REFERENCE_SHADOWS_REDUCED`).
    shadowMaxPoolPages: 16384,
  },
  reflections: {
    // The history a pixel accumulates, the ray directions of the cache and the neighbours read.
    reflectionMaxFramesAccumulated: 32,
    reflectionMaxRayDirections: 4096,
    reflectionBilateralSamples: 8,
  },
} as const

/** What a reference's record says it was drawn with: its kind, the preset (`null`: the play's own,
 *  `BENCH_QUALITY` or the page's), the samples a pixel and axis and a pixel, the bounds of its hold
 *  and of its samples, the maxima over the preset (`null`: the play's own settings). */
export interface ReferenceSettings {
  readonly name: 'truth' | 'ghost'
  readonly preset: string | null
  readonly factor: number
  readonly samples: number
  readonly holdFrames: number
  readonly holdSeconds: number
  readonly samplesSeconds: number
  readonly maxima: typeof TRUTH_MAXIMA | null
}

/** What the record of a truth says it was drawn with. */
export const TRUTH_SETTINGS = {
  name: 'truth',
  preset: TRUTH_PRESET,
  factor: TRUTH_FACTOR,
  samples: TRUTH_FACTOR ** 2,
  holdFrames: TRUTH_HOLD_FRAMES,
  holdSeconds: TRUTH_HOLD_SECONDS,
  samplesSeconds: TRUTH_SAMPLES_SECONDS,
  maxima: TRUTH_MAXIMA,
} as const satisfies ReferenceSettings

/** Samples a pixel and axis of a ghost's reference: 8 gives its 64 samples. */
const GHOST_FACTOR = 8

/** What the record of a ghost's reference says it was drawn with: the play's own quality and
 *  settings, no maxima — a quality the live play does not draw would add its own error to the
 *  image's memory —, 64 samples, the truth's bounds. */
export const GHOST_SETTINGS = {
  name: 'ghost',
  preset: null,
  factor: GHOST_FACTOR,
  samples: GHOST_FACTOR ** 2,
  holdFrames: TRUTH_HOLD_FRAMES,
  holdSeconds: TRUTH_HOLD_SECONDS,
  samplesSeconds: TRUTH_SAMPLES_SECONDS,
  maxima: null,
} as const satisfies ReferenceSettings

/** The seconds a reference play may take: the run's own `timeout` for the page's load, warm-up and
 *  segments, and for each camera it captures (`shots`) the most its hold and its samples take — so a
 *  view that never holds ends as the engine's refusal (`REFERENCE_NOT_HELD`), never as the play's
 *  timeout. The truth's bounds, a ghost's too. */
export const truthTimeoutS = (timeoutS: number, shots: number) =>
  timeoutS + shots * (TRUTH_HOLD_SECONDS + TRUTH_SAMPLES_SECONDS)

/** The groups `BENCH_WORLD` holds, `maxima` over any the run was given. */
function withMaxima(given: string | undefined, maxima: typeof TRUTH_MAXIMA) {
  const groups = JSON.parse(given || '{}') as Record<string, Record<string, unknown>>
  for (const [group, values] of Object.entries(maxima))
    groups[group] = { ...groups[group], ...values }
  return groups
}

/** Puts the world `settings` draws its references with into `env`, where the page's `createWorld`
 *  reads it (`page/page.ts`): the reference mode; the preset and the maxima where it has them, the
 *  run's own where it has none. */
export function referenceEnvironment(env: NodeJS.ProcessEnv, settings: ReferenceSettings) {
  const { factor, holdFrames, holdSeconds, samplesSeconds, preset, maxima } = settings
  env.BENCH_REFERENCE = JSON.stringify({ factor, holdFrames, holdSeconds, samplesSeconds })
  if (preset) env.BENCH_QUALITY = preset
  if (maxima) env.BENCH_WORLD = JSON.stringify(withMaxima(env.BENCH_WORLD, maxima))
}
