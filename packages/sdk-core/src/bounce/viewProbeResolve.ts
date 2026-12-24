import { nextPow2 } from '../../../math/src/scalar/integers.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'
import type { LightDataPacking } from '../contracts/lightDataPackingOptions.ts'
import {
  castsProbes,
  DEFAULT_VIEW_PROBE_LEVEL,
  VIEW_PROBE_CONSTANTS,
  VIEW_PROBE_LEVEL_KNOBS,
  type LevelKnobs,
} from './viewProbeLevels.ts'
import { resolveSettings } from '../contracts/settingRules.ts'
import {
  DIFFUSE_INTEGRAL_METHOD,
  DOWNSAMPLE_RANGE,
  TRACING_RANGE,
  VIEW_PROBE_RULES,
  type DiffuseGridSettings,
  type ProbeCacheSettings,
  type TranslucentMarkSettings,
  type ViewProbeSettings,
  type ViewProbeValues,
} from './viewProbeOptions.ts'

/**
 * THE VIEW PROBES RESOLVED: the numbers a view's view probes run on, made from the values of their
 * settings (`./viewProbeOptions.ts`) and the level's row (`./viewProbeLevels.ts`) as each image
 * reads them. Apart from the rules, which every world validates at `createWorld`: only the code
 * that draws the probes reads these, so a page downloads them with it, not with the core.
 */

/** What the exact mode (`viewProbeExactMode`) takes of the other settings, whatever they say: no importance sampling, no spatial filter, no
 *  probe cache, no near occlusion, and every pixel integrated numerically. */
const REFERENCE_MODE_VALUES = {
  viewProbeImportanceSampling: false,
  viewProbeSpatialFilter: false,
  viewProbeCache: false,
  viewProbeNearOcclusion: false,
  // The numerical integral, a literal held to its name by the type: a property read of the table is code a bundle that reads no setting cannot drop.
  viewProbeDiffuseIntegralMethod: 2 satisfies typeof DIFFUSE_INTEGRAL_METHOD.numerical,
} as const

/** The sides the exact mode fixes: the tile, the rays along a probe's side and the gather's texels. 32 rays along a side is a workgroup of 1024 threads a
 *  probe: a device that grants that many invocations (`maxComputeInvocationsPerWorkgroup`, which the session asks for at the adapter's) runs it; on another the kernels do
 *  not compile and the probes are refused with the reason (`ViewProbeStore.reason`). */
const REFERENCE_MODE_SIDES = { downsample: 16, tracing: 32, gather: 8 } as const

/** The least and the most the occluders in front of a horizon weigh by (`viewProbeOcclusionForegroundPower`). */
const FOREGROUND_POWER_RANGE = [0.1, 10] as const

/** Whether the near occlusion is searched and applied: its switch is on and its strength is above zero. */
const searchesOcclusion = (switchedOn: boolean, intensity: number) => switchedOn && intensity > 0

/** The scales of the update speed the probe cache's budget takes in: the speed is held between them. */
const BUDGET_SPEED_RANGE = [0.5, 4] as const

/** The translucent surfaces' mark, from the settings: the pyramid level its depth test reads is one under the log2 of the downsample (none under the
 *  first), the fade over `invFade`, the inverse of the fade size in probes (the translucent light volume's marks alone, which no fragment fades, take one). */
export function translucentMarkSettings(
  values: ViewProbeValues,
  invFade: number,
): TranslucentMarkSettings {
  const downsample = values.viewProbeTranslucencyReflectionsMarkDownsampleFactor
  return {
    downsample,
    // The pyramid's level 0 is the full image: the mip is one level further than from a half-size first level.
    hizMip: Math.max(Math.floor(Math.log2(downsample)), 1),
    hizTest: values.viewProbeTranslucencyReflectionsHizOcclusionTest,
    invFade,
  }
}

/** The translucent surfaces' mark of the probe cache, none where they do not mark it. */
const translucentMarkOf = (values: ViewProbeValues) =>
  values.viewProbeTranslucencyReflectionsProbeCache
    ? translucentMarkSettings(values, 1 / values.viewProbeTranslucencyReflectionsClipmapFadeSize)
    : undefined

/** The probe cache's settings of a view's view probes, from the settings and the level's row. */
function resolveProbeCache(
  values: ViewProbeValues,
  rows: LevelKnobs,
  light: LightDataPacking,
): ProbeCacheSettings {
  return {
    resolution: rows.radianceProbeResolution,
    budget: Math.round(
      rows.radianceProbeBudget * clamp(values.viewProbeUpdateSpeed, ...BUDGET_SPEED_RANGE),
    ),
    tiles: values.viewProbeCacheTraceTiles,
    framesToKeepProbes: values.viewProbeCacheFramesToKeepProbes,
    temporaryAtlasDownsample: values.viewProbeCacheTemporaryAtlasDownsampleFactor,
    markDownsample: values.viewProbeMarkDownsampleFactor,
    interpolateDownsample: values.viewProbeInterpolateDownsampleFactor,
    translucentMark: translucentMarkOf(values),
    sortTiles: values.viewProbeCacheSortTraceTiles,
    tileThreshold: values.viewProbeCacheSupersampleTileBrdfThreshold,
    filter: values.viewProbeCacheSpatialFilter,
    filterAngle: values.viewProbeCacheFilterHitAngle,
    downsampleSq: values.viewProbeCacheDownsampleDistance ** 2,
    supersampleSq: Math.max(values.viewProbeCacheSupersampleDistance, 0) ** 2,
    mipmaps: values.viewProbeCacheMipmaps,
    skyVisibility: values.viewProbeCacheSkyVisibility,
    light,
    minTraceScale: VIEW_PROBE_CONSTANTS.radianceProbeMinTraceScale,
    calculatesIrradiance: false,
    skylightLeakingRoughness: values.viewProbeSkylightLeakingRoughness,
    skylightLeakingInverseDistance:
      1 / Math.min(values.viewProbeFullSkylightLeakingDistance, values.viewProbeMaxTraceDistance),
    skylightLeak: [0, 0, 0],
  }
}

/** A setting that names the level's row by a negative value: its value where it is one, else the row's. */
const namedOr = (asked: number, row: number) => (asked < 0 ? row : asked)

/** The reduction the near occlusion is searched at, as asked: the setting's, from 1 to 2, else the level's row (the level's value of the setting). */
const requestedOcclusionDownsample = (values: ViewProbeValues, level: number) => {
  const asked = values.viewProbeNearOcclusionDownsampleFactor
  return asked < 0 ? level : clamp(asked, 1, 2)
}

/** The reduction the integration is asked to run at (`viewProbeIntegrateDownsampleFactor`), from 1 to 2; 1 where its tiles are not classified
 *  (`viewProbeIntegrationTileClassification`). */
const requestedIntegrateDownsample = (values: ViewProbeValues) =>
  values.viewProbeIntegrationTileClassification
    ? clamp(values.viewProbeIntegrateDownsampleFactor, 1, 2)
    : 1

/** The reduction the near occlusion is searched at: the one asked, else 1 where the occlusion is applied during the integration and
 *  the integration is not asked to run at that same reduction (the integration then reads the occlusion texel of its own pixel), or where it
 *  has no temporal pass to filter the fewer texels. */
function occlusionDownsampleOf(values: ViewProbeValues, level: number) {
  const requested = requestedOcclusionDownsample(values, level)
  if (values.viewProbeNearOcclusionApplyDuringIntegration)
    return requested === requestedIntegrateDownsample(values) ? requested : 1
  return values.viewProbeOcclusionTemporal ? requested : 1
}

/** The reduction the integration of the probes runs at: a pixel in this many along each side of the image, the others rebuilt by the temporal
 *  pass from the four texels round them. The one asked, else 1 where the level is off, or where the occlusion is searched and applied during
 *  the integration at another reduction. */
function integrateDownsampleOf(
  values: ViewProbeValues,
  level: number,
  casts: boolean,
  occlusion: boolean,
) {
  const requested = requestedIntegrateDownsample(values)
  if (
    !casts ||
    (occlusion &&
      values.viewProbeNearOcclusionApplyDuringIntegration &&
      requestedOcclusionDownsample(values, level) !== requested)
  )
    return 1
  return requested
}

/** The level's row, but for the values the settings name (a negative one names the row's). */
function namedKnobs(values: ViewProbeValues, row: LevelKnobs): LevelKnobs {
  return {
    ...row,
    downsampleFactor: namedOr(values.viewProbeDownsampleFactor, row.downsampleFactor),
    tracingResolution: namedOr(values.viewProbeTracingResolution, row.tracingResolution),
    adaptiveProbes: namedOr(values.viewProbeNumAdaptiveProbes, row.adaptiveProbes),
    occlusionSlices:
      values.viewProbeOcclusionSlices < 1 ? row.occlusionSlices : values.viewProbeOcclusionSlices,
    occlusionForegroundPower:
      values.viewProbeOcclusionForegroundPower < 0
        ? row.occlusionForegroundPower
        : clamp(values.viewProbeOcclusionForegroundPower, ...FOREGROUND_POWER_RANGE),
    occlusionPyramid: namedOr(values.viewProbeOcclusionPyramid, +row.occlusionPyramid) > 0,
  }
}

/** The widest the gather is made, in texels a side: what the conversion's workgroup memory holds
 *  (`MAX_GATHER_SCALE`, `./viewProbeOptions.ts`, says why). */
const MAX_GATHER_SIDE = 16

/** A scale from one up multiplies the tracing's resolution by the whole number nearest it (held to `MAX_GATHER_SIDE`), under one it divides it by the one nearest its inverse. */
const gatherResolutionOf = (scale: number, tracingResolution: number) =>
  scale >= 1
    ? Math.min(tracingResolution * Math.round(scale), MAX_GATHER_SIDE)
    : Math.max(1, Math.trunc(tracingResolution / Math.round(1 / Math.max(scale, 0.1))))

/** The diffuse grid's numbers from the settings. */
function diffuseGridOf(values: ViewProbeValues): DiffuseGridSettings {
  return {
    clipmaps: values.diffuseGridNumClipmaps,
    worldExtent: values.diffuseGridClipmapWorldExtent,
    distributionBase: values.diffuseGridClipmapDistributionBase,
    budget: values.diffuseGridNumProbesToTraceBudget,
    gridResolution: values.diffuseGridResolution,
    probeResolution: values.diffuseGridProbeResolution,
    irradianceResolution: values.diffuseGridIrradianceProbeResolution,
    occlusionResolution: values.diffuseGridOcclusionProbeResolution,
    mipmaps: values.diffuseGridNumMipmaps,
    atlasProbes: values.diffuseGridProbeAtlasResolutionInProbes,
    occlusionBias: values.diffuseGridProbeOcclusionBias,
    nearOcclusionRadius: values.diffuseGridNearOcclusionRadius,
    interpolateDownsample: values.diffuseGridInterpolateDownsampleFactor,
    markDownsample: values.diffuseGridMarkProbesDownsampleFactor,
    adaptivePlacement: values.diffuseGridAdaptivePlacement,
    feedbackTile: values.diffuseGridAdaptivePlacementFeedbackTileSize,
    probeOffsetMode: values.probeCacheIrradianceProbeOffsetMode,
    maxRoughnessToEvaluateRoughSpecular: values.diffuseGridMaxRoughnessToEvaluateRoughSpecular,
  }
}

/** The rays the occlusion casts without the horizon search: four, eight from a quality of 2, sixteen from 6. */
const pixelRaysOf = (values: ViewProbeValues) =>
  values.viewProbeQuality >= 6 ? 16 : values.viewProbeQuality >= 2 ? 8 : 4
const occlusionRaysOf = (values: ViewProbeValues) =>
  values.viewProbeOcclusionHorizonSearch ? 0 : pixelRaysOf(values)

/** The settings' switches and numbers that are read off the values alone (the level's row, whether the level casts and the occlusion is searched). */
function switchesOf(
  values: ViewProbeValues,
  knobs: LevelKnobs,
  casts: boolean,
  occlusion: boolean,
) {
  return {
    integralMethod: casts
      ? values.viewProbeDiffuseIntegralMethod
      : DIFFUSE_INTEGRAL_METHOD.preintegrated,
    tileClassification:
      casts &&
      values.viewProbeIntegrationTileClassification &&
      values.viewProbeDiffuseIntegralMethod !== DIFFUSE_INTEGRAL_METHOD.numerical,
    nearBounce:
      values.viewProbeNearBounce &&
      values.viewProbeOcclusionHorizonSearch &&
      !values.viewProbeOcclusionVisibilityBitmask &&
      occlusion,
    occlusionRays: occlusionRaysOf(values),
    occlusionTriangles: values.viewProbeNearOcclusionHardwareRayTracing && occlusion,
    occlusionTriangleRays: pixelRaysOf(values),
    occlusionTriangleBias: values.viewProbeNearOcclusionHardwareRayTracingNormalBias,
    occlusionFoliageStrength: namedOr(
      values.viewProbeOcclusionFoliageStrength,
      knobs.occlusionFoliageStrength,
    ),
    backfaceDiffuse: values.viewProbeTwoSidedFoliageBackfaceDiffuse && knobs.backfaceDiffuse,
    fastUpdateInverseFraction: 1 / Math.max(values.viewProbeFastUpdateFraction, 0.001),
    importanceLighting:
      values.viewProbeImportanceSampling && values.viewProbeImportanceIncomingLighting,
    thicknessCertaintySteps: values.viewProbeSkipFoliageHits
      ? 0
      : values.viewProbeThicknessCertaintySteps,
    extraAo: casts && values.viewProbeExtraAmbientOcclusion,
    gatherMips: casts ? values.viewProbeGatherNumMips : 1,
  }
}

/** The rays a probe of `rays` traces where they are guided (`viewProbeGuidedRays`): the share asked, one at least, with the importance
 *  sampling on and a level that casts; none else. The frames a pixel's history holds rise by `rays` over it (`resolveViewProbes`): the
 *  variance of a pixel's light goes as one over the rays an image times the images held, which the product keeps. */
const guidedRaysOf = (values: ViewProbeValues, casts: boolean, rays: number) =>
  casts && values.viewProbeGuidedRays && values.viewProbeImportanceSampling
    ? clamp(Math.round(values.viewProbeGuidedRayShare * rays), 1, rays)
    : 0

/** The share of the probes an image traces (`tracePeriod`: none of it in the exact reference, whose values turn the importance sampling
 *  off), the rays guided of the `tracing²` a probe owns, and the frames a pixel's history holds at the update speed's `speed`: its
 *  occlusion's as asked, its light's raised by the rays over those guided. The period is held to the light's: a probe is traced at once
 *  while a pixel of its holds fewer images than the period, which a longer one would make every probe, at every image. */
function sharesOf(values: ViewProbeValues, casts: boolean, tracing: number, speed: number) {
  const rays = tracing * tracing
  const guidedRays = guidedRaysOf(values, casts, rays)
  const asked = values.viewProbeMaxFramesAccumulated * speed
  const maxFramesAccumulated = Math.max(1, Math.round((asked * rays) / (guidedRays || rays)))
  const amortized = casts && !values.viewProbeExactMode && values.viewProbeAmortizedTracing
  return {
    maxFramesAccumulated,
    occlusionFramesAccumulated: Math.max(1, Math.round(asked)),
    tracePeriod: amortized
      ? Math.min(values.viewProbeAmortizedTracingPeriod, maxFramesAccumulated)
      : 1,
    guidedRays,
  }
}

/** The view probes' settings of nothing written: every default, resolved once and shared — read
 *  only, as every resolved settings are. */
let defaults: ViewProbeSettings | undefined
export const defaultViewProbes = () =>
  (defaults ??= resolveViewProbes(resolveSettings(VIEW_PROBE_RULES, {})))

/**
 * The numbers a view's view probes run on, from its settings: the level's values, the quality's scales
 * (rays along a side the power of two over the truncated `√quality · tracingResolution`, four to sixteen; the tile
 * halved from a quality of six), the update speed's (the history's frames over `√clamp(speed, ½, 8)`), the gather
 * resolution (the tracing one over the whole number nearest the inverse of the gather scale), and the individual
 * switches. A tile is never under four pixels nor over sixty-four.
 */
export function resolveViewProbes(
  asked: ViewProbeValues,
  light: LightDataPacking = 'r11g11b10',
): ViewProbeSettings {
  const reference = asked.viewProbeExactMode
  const values = reference ? { ...asked, ...REFERENCE_MODE_VALUES } : asked
  const level = values.viewProbes
  const casts = castsProbes(level)
  // The level `'off'` runs no probe: its row is the default level's, which nothing reads.
  const row: LevelKnobs = VIEW_PROBE_LEVEL_KNOBS[casts ? level : DEFAULT_VIEW_PROBE_LEVEL]
  const knobs = namedKnobs(values, row)
  const quality = values.viewProbeQuality
  const rows = VIEW_PROBE_LEVEL_KNOBS[casts ? level : 'high']
  const tracingResolution = clamp(
    nextPow2(Math.trunc(Math.sqrt(quality) * knobs.tracingResolution)),
    ...TRACING_RANGE,
  )
  const speed = 1 / Math.sqrt(clamp(values.viewProbeUpdateSpeed, 0.5, 8))
  const gatherResolution = gatherResolutionOf(values.viewProbeGatherScale, tracingResolution)
  const occlusion = searchesOcclusion(
    values.viewProbeNearOcclusion,
    values.viewProbeOcclusionIntensity,
  )
  const format =
    values.viewProbeIrradianceFormat === 'level'
      ? knobs.irradianceFormat
      : values.viewProbeIrradianceFormat
  const bentNormal = values.viewProbeBentNormal && knobs.bentNormal && occlusion
  return {
    ...knobs,
    values,
    level,
    enabled: casts,
    downsampleFactor: reference
      ? REFERENCE_MODE_SIDES.downsample
      : clamp(knobs.downsampleFactor / (quality >= 6 ? 2 : 1), ...DOWNSAMPLE_RANGE),
    tracingResolution: reference ? REFERENCE_MODE_SIDES.tracing : tracingResolution,
    gatherResolution: reference ? REFERENCE_MODE_SIDES.gather : gatherResolution,
    spatialFilterPasses:
      values.viewProbeSpatialFilter && values.viewProbeSpatialFilterKernel > 0
        ? values.viewProbeSpatialFilterPasses
        : 0,
    ...sharesOf(values, casts, reference ? REFERENCE_MODE_SIDES.tracing : tracingResolution, speed),
    probeCache: values.viewProbeCache && casts,
    cache: resolveProbeCache(values, rows, light),
    occlusion,
    occlusionDownsample: occlusionDownsampleOf(values, knobs.occlusionDownsample),
    integrateDownsample: integrateDownsampleOf(values, knobs.occlusionDownsample, casts, occlusion),
    ...switchesOf(values, knobs, casts, occlusion),
    bentNormal,
    finalGather: values.finalGatherAlgorithm,
    diffuseGrid: diffuseGridOf(values),
    // Only the spherical harmonics turn the normal toward the bent one, so an occlusion applied during the integration with it takes them.
    irradianceFormat:
      bentNormal && values.viewProbeNearOcclusionApplyDuringIntegration ? 'sh3' : format,
  }
}
