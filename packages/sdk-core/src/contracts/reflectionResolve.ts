import { clamp } from '../../../math/src/scalar/reals.ts'
import { DEG2RAD } from '../../../math/src/constants.ts'
import { CENTIMETRES_PER_METRE } from '../page/format.ts'
import type { ViewProbeSettings } from '../bounce/viewProbeOptions.ts'
import { defaultViewProbes } from '../bounce/viewProbeResolve.ts'
import { resolveSettings } from './settingRules.ts'
import { hitShadingOf } from './hitShadingOptions.ts'
import {
  DEFAULT_REFLECTION_LEVEL,
  REFLECTION_LEVEL_KNOBS,
  type ReflectionKnobs,
} from './reflectionLevels.ts'
import {
  REFLECTION_RULES,
  type ReflectionSettings,
  type ReflectionValues,
  type WaterFrontSettings,
} from './reflectionOptions.ts'

/**
 * THE REFLECTIONS RESOLVED: the numbers a view's reflection rays are spent on, made from the values
 * of their settings (`./reflectionOptions.ts`) over the view probes' resolved
 * (`../bounce/viewProbeResolve.ts`) as each image reads them. Apart from the rules, which every
 * world validates at `createWorld`: only the code that traces the reflections reads these, so a
 * page downloads them with it, not with the core.
 */

/** The most neighbours the bilateral filter reads, whatever the setting asks. */
const BILATERAL_SAMPLES_MAX = 1024
/** The least the first-person stand-ins' hand-off distance is held to, in centimetres: a zero distance would hand the ray off inside the surface it left. */
const LEAST_FIRST_PERSON_HIT_DISTANCE = 1e-8

/** Whether the reflections cast their mirror rays through the scene's triangles where the scene has acceleration structures: asked
 *  (`reflectionHardwareRayTracing`), and marched through the field first, the scene stage taking the rays the march leaves. */
export const castsSceneRays = (
  settings: Pick<ReflectionSettings, 'hardwareTraces' | 'marchesField'>,
) => settings.hardwareTraces && settings.marchesField

type Density = ReturnType<typeof densityOf>

/** The blocks of pixels a ray is traced for, across and down, and the neighbours' rays the reconstruction reads at most: the level's
 *  row, its block doubled (two at most) by a quality scale of 0.25 or less, its height kept at one pixel by the checkerboard,
 *  its count raised by the scale, from the level's own up to 64. */
function densityOf(values: ReflectionValues, knobs: ReflectionKnobs) {
  const scale = values.reflectionQualityScale
  const block = clamp(knobs.downsample * (scale <= 0.25 ? 2 : 1), 1, 2)
  return {
    block,
    blockY: values.reflectionCheckerHalf ? 1 : block,
    samples: clamp(
      Math.round(scale * knobs.reconstructionSamples),
      knobs.reconstructionSamples,
      64,
    ),
  }
}

/** The channels of the skylight leaking a hit takes: its strength times its tint. */
function skylightLeakColorOf(values: ReflectionValues): readonly [number, number, number] {
  const strength = values.reflectionSkylightLeaking
  return [
    strength * values.reflectionSkylightLeakingTintRed,
    strength * values.reflectionSkylightLeakingTintGreen,
    strength * values.reflectionSkylightLeakingTintBlue,
  ]
}

type FrontLayerSettings = Pick<
  ReflectionSettings,
  | 'frontLayer'
  | 'frontBlock'
  | 'frontReconstruction'
  | 'frontTemporal'
  | 'frontBilateral'
  | 'frontSceneTraces'
  | 'frontDistantTraces'
>

/** The settings of the front layer: the level's knobs, over which the water's own side and settings win. Its blocks are the opaque
 *  trace's (`density`): the front layer is traced at the factor of the opaque pass, its quality scale and its checkerboard included. */
function frontLayerOf(
  values: ReflectionValues,
  probes: ViewProbeSettings,
  enabled: boolean,
  knobs: ReflectionKnobs,
  density: Density,
  water?: WaterFrontSettings,
): FrontLayerSettings {
  return {
    frontLayer:
      enabled &&
      (!!water ||
        (knobs.frontLayerAllowed && (knobs.frontLayerTraced || values.reflectionFrontLayer))),
    frontBlock: water
      ? water.block
      : values.reflectionFrontLayerDownsample > 1
        ? [
            density.block * values.reflectionFrontLayerDownsample,
            density.block * values.reflectionFrontLayerDownsample,
          ]
        : [density.block, density.blockY],
    frontReconstruction: values.reflectionReconstruction && (water?.reconstruction ?? true),
    frontTemporal: values.reflectionTemporal && (water?.temporal ?? true),
    // The translucent surfaces' denoiser runs its spatial filter whatever its temporal pass does, unlike the opaque one's.
    frontBilateral: values.reflectionBilateralFilter && (water?.bilateral ?? true),
    frontSceneTraces:
      probes.values.viewProbeSceneTraces && knobs.sceneTraces && (water?.sceneTraces ?? true),
    frontDistantTraces:
      values.reflectionDistantScreenTraces &&
      values.reflectionScreenTraces &&
      knobs.sceneTraces &&
      (water?.distantTraces ?? true),
  }
}

/**
 * The reflections' settings `values` over the view probes' `probes` — the scene trace's switch, the bias a ray
 * leaves a surface by is the probes' own shared one —: the numbers the
 * trace reads. The one derivation of the level's row: a level that traces holds its block, its reconstruction's
 * samples and weight; `'off'` casts no ray (a lobe rougher than zero traces nothing), the default row's values
 * standing in the numbers the view still reads. `water`: the scene holds thin water whose reflection
 * the front layer carries (`thinWaterReflection`): the front layer is then traced at every level that
 * traces, whatever `reflectionFrontLayer` says, in blocks of the water's own side, with the
 * reconstruction, the denoising and the scene trace the water's settings leave on (`frontBlock`,
 * `frontReconstruction`, `frontTemporal`, `frontBilateral`, `frontSceneTraces`, `frontDistantTraces`).
 */
export function resolveReflections(
  values: ReflectionValues,
  probes: ViewProbeSettings,
  water?: WaterFrontSettings,
): ReflectionSettings {
  const level = values.reflectionQuality
  const enabled = level !== 'off'
  const knobs = REFLECTION_LEVEL_KNOBS[enabled ? level : DEFAULT_REFLECTION_LEVEL]
  const density = densityOf(values, knobs)
  const hit = hitShadingOf(values)
  return {
    traced: values,
    hit,
    level,
    enabled,
    block: density.block,
    blockY: density.blockY,
    reconstructionSamples: density.samples,
    reconstructionMinWeight: knobs.reconstructionMinWeight,
    ...frontLayerOf(values, probes, enabled, knobs, density, water),
    ...marchOf(values, probes, knobs),
    // The hit shading lights the triangles these rays meet: asking it asks them.
    hardwareTraces: values.reflectionHardwareRayTracing || hit.on,
    marchesField: enabled && probes.values.viewProbeSceneTraces && knobs.sceneTraces,
    ...denoiserOf(values),
    ...lobeOf(values, probes, knobs, enabled),
  }
}

/** The settings of the rays' march: the screen's, the scene's and the far trace's budgets and tolerances, what a hit takes of the lit
 *  image, the hardware rays' biases (in metres) and the fog and the ceiling a ray's radiance is held to. */
function marchOf(values: ReflectionValues, probes: ViewProbeSettings, knobs: ReflectionKnobs) {
  const screenTraces = values.reflectionScreenTraces
  const sample = values.reflectionSampleSceneColor
  const cache = probeCacheOf(values, probes, knobs)
  return {
    screenSteps: values.reflectionScreenSteps,
    screenMinimumOccupancy: values.reflectionScreenMinimumOccupancy,
    distantSteps: values.reflectionDistantScreenSteps,
    screenTraces,
    screenFieldlessOnly: values.reflectionScreenFieldlessOnly,
    // A level that stops at the screen (`knobs.sceneTraces`) marches no scene, looks at no far screen and reads no cache.
    sceneTraces: probes.values.viewProbeSceneTraces && knobs.sceneTraces,
    // The cache on or off: the rays that read it cast no far trace, which the trace tells ray by ray (`reflectionCached`, `seen.ts`).
    distantTraces: values.reflectionDistantScreenTraces && screenTraces && knobs.sceneTraces,
    sampleSceneColor: sample === 2 || (sample === 1 && screenTraces),
    heightFog: values.reflectionHeightFog,
    hiResSurface: values.reflectionHiResSurface,
    hardwareBias: values.reflectionHardwareRayTracingBias / CENTIMETRES_PER_METRE,
    hardwareNormalBias: values.reflectionHardwareRayTracingNormalBias / CENTIMETRES_PER_METRE,
    hardwarePullbackBias: probes.values.hardwareTraceBackoffBias,
    firstPersonMinimumHitDistance:
      Math.max(
        values.reflectionHardwareRayTracingFirstPersonMinimumHitDistance,
        LEAST_FIRST_PERSON_HIT_DISTANCE,
      ) / CENTIMETRES_PER_METRE,
    surfaceBias: probes.values.viewProbeSurfaceBias,
    distantDistance: values.reflectionDistantScreenDistance,
    relativeThickness: values.reflectionRelativeDepthThickness,
    historyDepthThickness: values.reflectionHistoryDepthTestRelativeThickness,
    distantTolerance: values.reflectionDistantScreenDepthThreshold,
    distantOffsetBias: values.reflectionDistantScreenOffsetBias,
    ...cache,
    translucencyCache: values.reflectionTranslucencyProbeCache && probes.probeCache,
    translucencyScreenQuality: values.reflectionTranslucencyScreenQuality,
    traceDistance: values.reflectionMaxTraceDistance,
    maxRayIntensity: values.reflectionMaxRayIntensity,
    sampleDepthThickness: values.reflectionSampleSceneColorDepthThickness,
    sampleFacing: Math.cos(values.reflectionSampleSceneColorNormalThreshold * DEG2RAD),
    fogSkyDistance: values.reflectionMinDistanceForFoggingSky,
  }
}

/** The probe cache the rough reflections read, held on its numbers: the roughness it ends at not under the one it begins at, the
 *  longest ray not past the probes' longest (`viewProbeMaxTraceDistance`), the shortest not past the longest. */
function probeCacheOf(values: ReflectionValues, probes: ViewProbeSettings, knobs: ReflectionKnobs) {
  const least = values.reflectionProbeCacheMinRoughness
  const longest = Math.min(
    values.reflectionProbeCacheMaxTraceDistance / CENTIMETRES_PER_METRE,
    probes.values.viewProbeMaxTraceDistance,
  )
  return {
    probeCache: values.reflectionProbeCache && probes.probeCache && knobs.sceneTraces,
    probeCacheStochastic: values.reflectionProbeCacheStochasticInterpolation,
    probeCacheMinRoughness: least,
    probeCacheMaxRoughness: Math.max(values.reflectionProbeCacheMaxRoughness, least),
    probeCacheFade: values.reflectionProbeCacheRoughnessFadeLength,
    probeCacheMaxDistance: longest,
    probeCacheMinDistance: Math.min(
      values.reflectionProbeCacheMinTraceDistance / CENTIMETRES_PER_METRE,
      longest,
    ),
    probeCacheRadiusScale: values.reflectionProbeCacheReprojectionRadiusScale,
  }
}

/** The settings of the denoiser: its three passes, the history it keeps and the radii, taps and weights of its filters. */
function denoiserOf(values: ReflectionValues) {
  return {
    temporal: values.reflectionTemporal,
    reconstruction: values.reflectionReconstruction,
    bilateral: values.reflectionTemporal && values.reflectionBilateralFilter,
    historyFrames: values.reflectionMaxFramesAccumulated,
    clampScale: values.reflectionNeighborhoodClampScale,
    rayDirections: values.reflectionMaxRayDirections,
    fixedStateFrameIndex: values.reflectionFixedStateFrameIndex,
    historyDistance: values.reflectionHistoryDistanceThreshold,
    tonemapRange: values.reflectionDenoiserTonemapRange,
    reconstructionRadius: values.reflectionReconstructionRadius,
    reconstructionRoughnessScale: values.reflectionReconstructionRoughnessScale,
    bilateralRadius: values.reflectionBilateralRadius,
    bilateralSamples: Math.min(values.reflectionBilateralSamples, BILATERAL_SAMPLES_MAX),
    disocclusionFrames: Math.min(
      values.reflectionBilateralDisocclusionFrames,
      values.reflectionMaxFramesAccumulated,
    ),
    bilateralDepthScale: values.reflectionBilateralDepthWeightScale,
  }
}

/** The settings of the lobes a ray is cast for: the roughness past which one casts none (the foliage's bar a setting names, else the level's
 *  row), the fade to it, the sampling's and the smooth bias and the skylight leaking. */
function lobeOf(
  values: ReflectionValues,
  probes: ViewProbeSettings,
  knobs: ReflectionKnobs,
  enabled: boolean,
) {
  const foliage = values.reflectionMaxRoughnessToTraceForFoliage
  const evaluated = probes.values.viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage
  return {
    maxRoughness: enabled ? values.reflectionMaxRoughnessToTrace : 0,
    maxRoughnessFoliage: enabled ? (foliage >= 0 ? foliage : knobs.maxRoughnessFoliage) : 0,
    maxRoughnessEvaluateFoliage: evaluated >= 0 ? evaluated : knobs.maxRoughnessEvaluateFoliage,
    // Held to a thousandth up to one, as the width it is divided by.
    roughnessFade: clamp(values.reflectionRoughnessFadeLength, 0.001, 1),
    samplingBias: values.reflectionGGXSamplingBias,
    contrast: values.reflectionContrast,
    specularScale: values.reflectionSpecularScale,
    smoothBias: values.reflectionSmoothBias,
    skylightLeakColor: skylightLeakColorOf(values),
    skylightLeakAlbedo: values.reflectionSkylightLeakingAverageAlbedo,
  }
}

/** The settings of nothing written: every default, the view probes' too, resolved once and
 *  shared — read only, as every resolved settings are; a caller that changes one copies it. */
let defaults: ReflectionSettings | undefined
export const defaultReflections = () =>
  (defaults ??= resolveReflections(resolveSettings(REFLECTION_RULES, {}), defaultViewProbes()))
