import { CENTIMETRES_PER_METRE } from '../page/format.ts'
import {
  AMBIENT_OCCLUSION_HORIZON_RULES,
  resolveHorizon,
  type AmbientOcclusionMethod,
  type HorizonSettings,
} from './ambientOcclusionHorizon.ts'
import {
  RAY_TRACED_AMBIENT_OCCLUSION_RULES,
  resolveRayTracedAmbientOcclusion,
  type RayTracedAmbientOcclusionSettings,
} from './rayTracedAmbientOcclusionOptions.ts'
import {
  atLeast,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The screen-space ambient occlusion of a view: the contact shadow that the light reaching a crease,
 * a corner or the foot of a wall loses, found in the depth the image drew. Each pixel searches the
 * depth round it for what rises above its surface — a few samples of a disc, at a handful of
 * distances, read from the depth's furthest-depth pyramid (`modules/ambientOcclusion/`) —, and keeps the share of
 * the sky it still sees. The search runs at the image's size and at its half and quarter sizes, the
 * coarse results blended into the finer ones, so that a wide, soft occlusion and a fine one meet in one
 * texture of one byte a pixel; the image's own jitter turns the samples from image to image.
 *
 * Where it applies. The texture occludes what the base pass left in the picture and the sky light's
 * diffuse, the light that comes from all round and from nowhere in particular; never the declared lights,
 * which have their own shadows. It runs only where no diffuse global illumination is on (the bounce
 * off): with it on, the probes carry their own short-range occlusion (`screenProbeShortRangeOcclusion`),
 * and the two never meet, unless `ambientOcclusionWithScreenProbes` is on and that occlusion is off, when it
 * occludes the probes' light and nothing else (`ambientOcclusionMode`).
 *
 * The four settings the quality levels write (the resolutions, the ceiling, the climb and the radius scale) default to the row of
 * the reference's default quality level — the fourth of its five, the one its engine starts at —, not to the value its own
 * variable holds before any level is applied (a climb of 0.5): the top level of ours, `max`, then writes nothing.
 *
 * Lengths are in metres, the reference's centimetres over a hundred; a setting that is a share of the
 * depth (the bias) or of the image keeps its own number. Run-time settings, as `./settingRules.ts`
 * says: read again at each image, never written in a manifest.
 */

/** The reference's lengths are in centimetres: one metre of ours is this many. */
const CM = CENTIMETRES_PER_METRE

/**
 * The settings by field, each with the reference's default:
 * - `ambientOcclusion` (on): the master switch; off, no occlusion is drawn;
 * - `ambientOcclusionIntensity` (0.5), from 0 to 1: how much of the occlusion shows; 0 is off;
 * - `ambientOcclusionStaticFraction` (1), from 0 to 1: the share of what the base pass left in the
 *   picture — a surface's emission — that the occlusion darkens;
 * - `ambientOcclusionRadius` (2 m): how far from a point a surface may be and occlude it; in the
 *   default view-space mode it is the radius at 4 m from the eye and grows with the distance, so that
 *   its share of the image holds; with `ambientOcclusionRadiusInWorldSpace` (off) it is the radius in
 *   the world, at any distance;
 * - `ambientOcclusionFadeDistance` (80 m) and `ambientOcclusionFadeRadius` (50 m): the occlusion
 *   fades to nothing over the last `radius` metres before `distance`, from the eye;
 * - `ambientOcclusionPower` (2) and `ambientOcclusionBias` (3): the exponent the occlusion is raised
 *   to, from 0.1, and how far the point is lifted off its surface along the normal, in thousandths of its depth;
 * - `ambientOcclusionQuality` (50), from 0 up, 100 the usual best: how many resolutions the search runs at and how
 *   many samples it takes (`ambientOcclusionLevels`, `ambientOcclusionMaxQuality` hold it down or up);
 * - `ambientOcclusionMipBlend` (0.6), `ambientOcclusionMipScale` (1.7) and
 *   `ambientOcclusionMipThreshold` (0.01): how much of the coarser result is blended into the finer,
 *   how the radius grows over the coarser resolutions, and the depth step (per centimetre, over the
 *   resolution) under which the neighbours of the setup's halving count as one surface;
 * - `ambientOcclusionLevels` (-1): the resolutions searched, 1 to 3, 0 none; -1 follows the quality;
 * - `ambientOcclusionMaxQuality` (100): a ceiling on the quality — a negative value forces the quality
 *   it names, its absolute value, whatever the setting says;
 * - `ambientOcclusionMipLevelFactor` (0.4): how fast the samples move to the coarser levels of the depth
 *   pyramid along the search; 0 always reads the finest;
 * - `ambientOcclusionRadiusScale` (1): a scale on the radius;
 * - `ambientOcclusionWithScreenProbes` (off): occlude the screen probes' light too, when their own
 *   short-range occlusion is off;
 * - `ambientOcclusionCompute` (0), 0 to 3: how the pass is made, 0 the pixel passes of the quality's resolutions; 1 to 3 the single
 *   compute pass — one resolution, the normals the depth gives, no blur among a quad of pixels —, 2 and 3 naming an
 *   asynchronous queue that the device lacks, so that all three make the same pass;
 * - `ambientOcclusionComputeSmooth` (on): where the compute pass is made and the image does not accumulate in time, a
 *   smoothing pass over its result (a box of four taps two texels apart), the noise's grid otherwise showing;
 * - the method (`ambientOcclusionMethod`, `'disc'`) and the settings of the second, `'horizon'` (`ambientOcclusionHorizon…`):
 *   `./ambientOcclusionHorizon.ts`;
 * - the ray-traced occlusion (`rayTracedAmbientOcclusion…`), which takes the place of the method where it is on:
 *   `./rayTracedAmbientOcclusionOptions.ts`.
 */
export const AMBIENT_OCCLUSION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The master switch of the screen-space ambient occlusion: the contact shadow a crease, a
     *  corner or the foot of a wall casts on the light that comes from all round, found in the
     *  depth the image drew. @defaultValue true */
    ambientOcclusion: flag('ambientOcclusion', true),
    /** How much of the occlusion shows, from 0 (none: off) to 1 (all of it). Takes a number from 0
     *  to 1. @defaultValue 0.5 */
    ambientOcclusionIntensity: number('ambientOcclusionIntensity', 0.5, [0, 1]),
    /** The share of what the base pass left in the picture — a surface's emission — that the
     *  occlusion darkens, from 0 to 1. Takes a number from 0 to 1. @defaultValue 1 */
    ambientOcclusionStaticFraction: number('ambientOcclusionStaticFraction', 1, [0, 1]),
    /** How far from a point, in metres, a surface may be and occlude it. Takes a number of at least
     *  0.001. @defaultValue 2 */
    ambientOcclusionRadius: number('ambientOcclusionRadius', 200 / CM, atLeast(0.1 / CM)),
    /** Whether the radius is the world's, in metres, rather than the view's, which is the radius at
     *  4 m from the eye and grows with the distance. @defaultValue false */
    ambientOcclusionRadiusInWorldSpace: flag('ambientOcclusionRadiusInWorldSpace', false),
    /** The distance from the eye, in metres, where the occlusion has faded to nothing, so that far
     *  surfaces take none. Takes a finite number of at least 0. @defaultValue 80 */
    ambientOcclusionFadeDistance: nonNegative('ambientOcclusionFadeDistance', 8000 / CM),
    /** How many metres before ambientOcclusionFadeDistance the occlusion starts to fade. Takes a
     *  finite number of at least 0. @defaultValue 50 */
    ambientOcclusionFadeRadius: nonNegative('ambientOcclusionFadeRadius', 5000 / CM),
    /** The exponent the occlusion is raised to: more makes the occluded corners darker and the rest
     *  lighter. Takes a number of at least 0.1. @defaultValue 2 */
    ambientOcclusionPower: number('ambientOcclusionPower', 2, atLeast(0.1)),
    /** How far a point is lifted off its surface along its normal before the search, in thousandths
     *  of its depth: more avoids self-occlusion on slopes and shows less of a crease. Takes a
     *  finite number of at least 0. @defaultValue 3 */
    ambientOcclusionBias: nonNegative('ambientOcclusionBias', 3),
    /** The quality the search runs at, used from 0 to 100 (the ceiling ambientOcclusionMaxQuality,
     *  100 at most, holds a higher value down): it picks how many resolutions the disc search runs
     *  at (1 below 35, 2 below 70, 3 over) and how many samples a pixel takes, the steps of the
     *  horizon search's directions. Takes a number of at least 0. @defaultValue 50 */
    ambientOcclusionQuality: number('ambientOcclusionQuality', 50, atLeast(0)),
    /** How much of the coarser resolution is blended into the finer one, from 0.1 to 1 (a value
     *  above 1 is used as written and extrapolates past the coarser result). Takes a number of at
     *  least 0.1. @defaultValue 0.6 */
    ambientOcclusionMipBlend: number('ambientOcclusionMipBlend', 0.6, atLeast(0.1)),
    /** How the radius grows over each coarser resolution, a factor of at least 0.5; larger spreads
     *  the occlusion wider at the coarser levels. Takes a number of at least 0.5. @defaultValue
     *  1.7 */
    ambientOcclusionMipScale: number('ambientOcclusionMipScale', 1.7, atLeast(0.5)),
    /** The depth step, per centimetre and over the resolution, under which the neighbours that the
     *  coarser levels' setup halves count as one surface. Takes a finite number of at least 0.
     *  @defaultValue 0.01 */
    ambientOcclusionMipThreshold: nonNegative('ambientOcclusionMipThreshold', 0.01),
    /** The resolutions the search runs at: 1 to 3, 0 none (no occlusion); -1 follows the quality.
     *  Takes a whole number from -1 to 3. @defaultValue -1 */
    ambientOcclusionLevels: integer('ambientOcclusionLevels', -1, [-1, 3]),
    /** A ceiling on the quality, from -100 to 100; 100 holds none, and a negative value forces the
     *  quality its absolute value names. Takes a number from -100 to 100. @defaultValue 100 */
    ambientOcclusionMaxQuality: number('ambientOcclusionMaxQuality', 100, [-100, 100]),
    /** How fast the samples of the search climb the depth pyramid's coarser levels along the
     *  search; 0 reads the finest level only, and 1 or less never leaves it. Takes a number from 0
     *  to 100. @defaultValue 0.4 */
    ambientOcclusionMipLevelFactor: number('ambientOcclusionMipLevelFactor', 0.4, [0, 100]),
    /** A scale on the radius, from 0.1 to 15. Takes a number from 0.1 to 15. @defaultValue 1 */
    ambientOcclusionRadiusScale: number('ambientOcclusionRadiusScale', 1, [0.1, 15]),
    /** Whether the occlusion is also drawn where the bounce lights the pixels (the world's probes
     *  and the screen probes), occluding their light: it applies only when the screen probes' own
     *  short-range occlusion (screenProbeShortRangeOcclusion) is off; false by default, the probes'
     *  occlusion alone is used. @defaultValue false */
    ambientOcclusionWithScreenProbes: flag('ambientOcclusionWithScreenProbes', false),
    /** How the disc search is made, from 0 to 3: 0 the pixel passes of the quality's resolutions
     *  (the default); 1 to 3 the single compute pass, which makes one resolution at most, takes the
     *  normals the depth gives rather than the surfaces' own and blurs nothing among a quad of
     *  pixels. Takes a whole number from 0 to 3. @defaultValue 0 */
    ambientOcclusionCompute: integer('ambientOcclusionCompute', 0, [0, 3]),
    /** Whether the compute pass is smoothed, a box of four taps two texels apart, in an image that
     *  does not accumulate in time (the noise it leaves would show); true by default. @defaultValue
     *  true */
    ambientOcclusionComputeSmooth: flag('ambientOcclusionComputeSmooth', true),
    ...AMBIENT_OCCLUSION_HORIZON_RULES,
    ...RAY_TRACED_AMBIENT_OCCLUSION_RULES,
  }))()
/** The field of one setting of the ambient occlusion. */
export type AmbientOcclusionField = keyof typeof AMBIENT_OCCLUSION_RULES
/** The settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type AmbientOcclusionOptions = SettingOptions<typeof AMBIENT_OCCLUSION_RULES>
/** The settings with every field set: the defaults for those a host leaves out. */
export type AmbientOcclusionValues = SettingValues<typeof AMBIENT_OCCLUSION_RULES>

/**
 * What each quality level below the top writes: the resolutions, the ceiling of the quality, how fast
 * the samples climb the depth pyramid and the scale of the radius — the reference's own five post-process
 * levels. `smooth` searches none (no occlusion), `balanced` and `fine` follow the quality at the
 * larger radius; `max` writes nothing, the defaults (`runtime/qualityLevels.ts`); `cinematic` writes
 * its fifth row, the defaults again with the horizon search's four directions.
 */
export const AMBIENT_OCCLUSION_PRESET_LEVELS = {
  smooth: {
    ambientOcclusionLevels: 0,
    ambientOcclusionMaxQuality: 0,
    ambientOcclusionMipLevelFactor: 1,
    ambientOcclusionRadiusScale: 1.2,
  },
  balanced: {
    ambientOcclusionLevels: -1,
    ambientOcclusionMaxQuality: 60,
    ambientOcclusionMipLevelFactor: 1,
    ambientOcclusionRadiusScale: 1.5,
  },
  fine: {
    ambientOcclusionLevels: -1,
    ambientOcclusionMaxQuality: 100,
    ambientOcclusionMipLevelFactor: 0.6,
    ambientOcclusionRadiusScale: 1.5,
  },
  cinematic: {
    ambientOcclusionLevels: -1,
    ambientOcclusionMaxQuality: 100,
    ambientOcclusionMipLevelFactor: 0.4,
    ambientOcclusionRadiusScale: 1,
    ambientOcclusionHorizonAngles: 4,
  },
} as const

/** The smallest radius that draws, in centimetres, once scaled: under it no occlusion is made. */
const LEAST_RADIUS_CM = 0.1

/** What the passes read of the settings: every number in the centimetres the search works in, and the
 *  counts the quality fixes. */
export interface AmbientOcclusionSettings {
  /** Whether the occlusion draws at all: on, with an intensity, a radius and a resolution to search. */
  enabled: boolean
  intensity: number
  staticFraction: number
  /** The radius, scaled, in centimetres, and whether it is the world's rather than the view's. */
  radiusCm: number
  radiusInWorldSpace: boolean
  /** The distance, in centimetres, the occlusion has faded to nothing at, and the fade as a multiplier and an addend of the depth:
   *  `saturate(depth · fadeMultiplier + fadeAddend)` is the share of the way to nothing (the fade radius held to a centimetre). */
  fadeDistanceCm: number
  fadeMultiplier: number
  fadeAddend: number
  power: number
  bias: number
  mipBlend: number
  mipScale: number
  mipThreshold: number
  /** How fast the samples climb the depth pyramid, held from 0 to 100. */
  mipLevelFactor: number
  /** The quality in percent the levels and the samples follow. */
  quality: number
  /** The resolutions searched, 0 to 3, and the samples' count and shape, 0 to 4 (`shaderQuality`). */
  levels: number
  shaderQuality: number
  withScreenProbes: boolean
  /** The method that finds the occlusion, and the horizon search's own numbers (`./ambientOcclusionHorizon.ts`). */
  method: AmbientOcclusionMethod
  horizon: HorizonSettings
  /** The ray-traced occlusion, which replaces the method where `rayTraced.wanted`. */
  rayTraced: RayTracedAmbientOcclusionSettings
  /** Whether the pass is the compute pass (one resolution at most, the depth's normals), and whether it is smoothed in an
   *  image that does not accumulate in time. */
  compute: boolean
  computeSmooth: boolean
}

/** The quality in percent: the setting under the ceiling; a negative ceiling names it, in absolute value. */
const ambientOcclusionQuality = (quality: number, maxQuality: number) =>
  maxQuality < 0 ? -maxQuality : Math.min(maxQuality, quality)

/** The resolutions a quality searches: the setting (0 to 3) when it is not negative, else one more for each step
 *  of the quality over 35 and over 70; the compute pass makes one at most, and one where the setting leaves it to the quality. */
const ambientOcclusionLevels = (levels: number, quality: number, compute: boolean) =>
  compute
    ? Math.min(levels < 0 ? 1 : levels, 1)
    : levels >= 0
      ? levels
      : 1 + +(quality > 70) + +(quality > 35)

/** The samples' shape a quality picks, 0 (the fewest) to 4: one more for each step over 5, 25, 55 and 75. */
const ambientOcclusionShaderQuality = (quality: number) =>
  +(quality > 75) + +(quality > 55) + +(quality > 25) + +(quality > 5)

/**
 * The numbers the passes run on, from the settings: the radius scaled and in centimetres, the quality
 * the ceiling leaves, the resolutions and the samples it picks, and whether anything draws — on, with an
 * intensity, a radius of at least a tenth of a centimetre and a resolution to search; the other
 * clauses the reference asks of the view (a sky light, reflections, the base pass's share) all hold
 * in every view this engine draws, so none is read.
 */
export function resolveAmbientOcclusion(values: AmbientOcclusionValues): AmbientOcclusionSettings {
  const quality = ambientOcclusionQuality(
    values.ambientOcclusionQuality,
    values.ambientOcclusionMaxQuality,
  )
  const compute = values.ambientOcclusionCompute > 0
  const levels = ambientOcclusionLevels(values.ambientOcclusionLevels, quality, compute)
  const radiusCm = values.ambientOcclusionRadius * CM * values.ambientOcclusionRadiusScale
  const fadeDistanceCm = values.ambientOcclusionFadeDistance * CM
  const fadeRadiusCm = Math.max(1, values.ambientOcclusionFadeRadius * CM)
  const fadeMultiplier = 1 / fadeRadiusCm
  return {
    enabled:
      values.ambientOcclusion &&
      values.ambientOcclusionIntensity > 0 &&
      radiusCm >= LEAST_RADIUS_CM &&
      levels > 0,
    intensity: values.ambientOcclusionIntensity,
    staticFraction: values.ambientOcclusionStaticFraction,
    radiusCm,
    radiusInWorldSpace: values.ambientOcclusionRadiusInWorldSpace,
    fadeDistanceCm,
    fadeMultiplier,
    fadeAddend: -(fadeDistanceCm - fadeRadiusCm) * fadeMultiplier,
    power: values.ambientOcclusionPower,
    bias: values.ambientOcclusionBias,
    mipBlend: values.ambientOcclusionMipBlend,
    mipScale: values.ambientOcclusionMipScale,
    mipThreshold: values.ambientOcclusionMipThreshold,
    mipLevelFactor: values.ambientOcclusionMipLevelFactor,
    quality,
    levels,
    shaderQuality: ambientOcclusionShaderQuality(quality),
    withScreenProbes: values.ambientOcclusionWithScreenProbes,
    method: values.ambientOcclusionMethod,
    horizon: resolveHorizon(values),
    rayTraced: resolveRayTracedAmbientOcclusion(values),
    compute,
    computeSmooth: values.ambientOcclusionComputeSmooth,
  }
}

/** How an image applies the occlusion: `none`; `scene`, where no global illumination is on, to the
 *  surfaces' emission and the sky light's diffuse; `probes`, to the probes' light. */
export type AmbientOcclusionMode = 'none' | 'scene' | 'probes'

/** What an image knows of its indirect light: whether the diffuse global illumination is on for it (the bounce asked: the
 *  world's probes, and the screen probes over them, then light the pixels), and the setting `screenProbeShortRangeOcclusion` as
 *  written (the occlusion's strength read apart). */
export interface IndirectLightState {
  bounce: boolean
  shortRange: boolean
}

/**
 * Where, and whether, the image draws the occlusion. With no diffuse global illumination (the bounce off, as the lowest
 * quality level has it) it is drawn for the scene. With it on, at whatever level of the screen probes — the ones that read
 * the world's probes under their short-range occlusion, and a level of none, included — the probes' own occlusion is the one
 * there, and this is drawn only when the host asks for it (`withScreenProbes`) and that one is off, and then it occludes
 * their light alone. Nothing is drawn when the settings draw nothing (`AmbientOcclusionSettings.enabled`). The ray-traced occlusion
 * (`rayTraced.wanted`) is drawn whatever `enabled` says, for the scene, and only where no diffuse global illumination is on.
 */
export function ambientOcclusionMode(
  settings: Pick<AmbientOcclusionSettings, 'enabled' | 'withScreenProbes'> & {
    rayTraced?: Pick<RayTracedAmbientOcclusionSettings, 'wanted'>
  },
  { bounce, shortRange }: IndirectLightState,
): AmbientOcclusionMode {
  if (settings.rayTraced?.wanted) return bounce ? 'none' : 'scene'
  if (!settings.enabled) return 'none'
  if (!bounce) return 'scene'
  return settings.withScreenProbes && !shortRange ? 'probes' : 'none'
}
