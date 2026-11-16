import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { VIEW_PROBE_CONSTANTS as C } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { packDoubles } from '../../../../../math/src/float/splitDouble.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { writeChanged } from '../../../gpu/core/writeChanged.ts'
import {
  VIEW_PROBE_PARAMS as P,
  type ViewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { type ViewProbeImage, viewProbeFlags } from './modeFlags.ts'

/** The most a ray's intensity may be held to: the composite quantises it to a whole number, so a larger bound would only coarsen the step. */
const MAX_RAY_INTENSITY_CEILING = 100000

/** @internal The images the probes' radiance history holds at most for the history weight `weight` (`viewProbeTemporalFilterProbesHistoryWeight`, the share
 *  of its history a settled filter keeps): the engine's accumulation keeps `(most − 1) / most` of a settled history, so `most` is `1 / (1 − weight)`,
 *  a whole number from one (the new radiance alone) to the most a half float counts exactly (`probeHistoryMostFrames`, a weight of one or more). */
export const probeHistoryMost = (weight: number) =>
  weight < 1
    ? clamp(Math.round(1 / (1 - weight)), 1, C.probeHistoryMostFrames)
    : C.probeHistoryMostFrames

/** The words of the parameters that are the image's and the probes' shapes: the size, the grid, the mode, the counts. */
function putWords(
  words: Uint32Array,
  geometry: ViewProbeGeometry,
  settings: ViewProbeSettings,
  image: ViewProbeImage,
) {
  const at = P.at
  const { values } = settings
  // The passes drawn at the view's frame index take it. A fixed index moves three families apart, each with a word of `frames`:
  // the probes' gather state (the probes' screen trace, the near occlusion, the light's last blend: the fixed state frame index, over
  // which the stochastic lighting's wins), the probes' jitter (the fixed jitter index, else the stochastic lighting's, else the fixed state
  // frame index: also the tile jitter and the ray directions' turn) and the stochastic lighting's (the history test, the occlusion texel).
  const view = image.frame
  const { viewProbeFixedJitterIndex: jitterIndex, viewProbeFixedStateFrameIndex: stateIndex } =
    values
  const lighting = values.stochasticLightingFixedStateFrameIndex
  let fixed = lighting >= 0 ? lighting : stateIndex
  if (jitterIndex >= 0) fixed = jitterIndex
  const jitter = fixed >= 0 ? fixed : view
  putVec4(words, at.size, geometry.width, geometry.height, geometry.tile, view)
  putVec4(
    words,
    at.frames,
    lighting >= 0 ? lighting : stateIndex >= 0 ? stateIndex : view,
    jitter,
    lighting >= 0 ? lighting : view,
    values.viewProbeScreenTracesMinimumOccupancy,
  )
  putVec4(words, at.grid, geometry.tilesX, geometry.tilesY, geometry.rows, geometry.maxAdaptive)
  putVec4(words, at.lit, image.hitLight ?? 0, 0, 0, 0)
  putVec4(
    words,
    at.mode,
    jitter % C.tileJitters,
    (fixed >= 0 ? fixed : image.previousFrame) % C.tileJitters,
    viewProbeFlags(settings, image),
    jitter % values.viewProbeMaxRayDirections,
  )
  putVec4(
    words,
    at.counts,
    settings.maxFramesAccumulated,
    geometry.uniform,
    values.viewProbeMaxIterations,
    geometry.gather,
  )
}

/** The numbers of the parameters the settings give: the weights, the filter's, the occlusion's and the scene trace's. */
function putWeights(staged: Float32Array, settings: ViewProbeSettings) {
  const at = P.at
  const { values: v } = settings
  putVec4(
    staged,
    at.weights,
    C.depthWeightScale * v.viewProbeInterpolationDepthWeight,
    C.depthWeightScale * v.viewProbeInterpolationDepthWeightFallback,
    v.viewProbeMinPdfToTrace,
    Math.min(v.viewProbeMaxRayIntensity, MAX_RAY_INTENSITY_CEILING),
  )
  putVec4(
    staged,
    at.spatial,
    v.viewProbeSpatialFilterPositionWeightScale,
    v.viewProbeSpatialFilterMaxHitAngle * DEG2RAD,
    settings.jitterWidth,
    v.viewProbeMaxTraceDistance,
  )
  putVec4(
    staged,
    at.occlusion,
    settings.occlusionSlices,
    v.viewProbeOcclusionSteps,
    v.viewProbeOcclusionForegroundFraction,
    v.viewProbeOcclusionClampScale,
  )
  staged[at.scene] = v.viewProbeSurfaceBias
  staged[at.scene + 1] = v.viewProbeHistoryDistanceThreshold
  staged[at.scene + 2] = Math.cos(v.viewProbeNormalThreshold * DEG2RAD)
  staged[at.scene + 3] = v.viewProbeHistoryDistanceThresholdForFoliage
}

/** The numbers of the parameters the settings give: the probe cache's, the motion's and the thicknesses'. */
function putMotion(staged: Float32Array, settings: ViewProbeSettings, image: ViewProbeImage) {
  const at = P.at
  const { values: v } = settings
  putVec4(
    staged,
    at.cache,
    v.viewProbeProbeCacheReprojectionRadiusScale,
    settings.cache.resolution,
    settings.cache.mipmaps,
    1 / Math.min(v.viewProbeFullSkylightLeakingDistance, v.viewProbeMaxTraceDistance),
  )
  putVec4(
    staged,
    at.motion,
    v.viewProbeRelativeSpeedThreshold,
    settings.fastUpdateInverseFraction,
    v.viewProbeMaxFastUpdate,
    v.viewProbeMinTraceDistance,
  )
  putVec4(
    staged,
    at.tuning,
    v.viewProbeDisocclusionMaxFrames,
    v.viewProbeDisocclusionFraction,
    image.historyThickness,
    image.relativeThickness,
  )
  putVec4(
    staged,
    at.trace,
    image.rays ? 1 : v.viewProbeThicknessScaleWithoutField,
    settings.thicknessCertaintySteps,
    v.viewProbeMaxRoughnessToEvaluateRoughSpecular,
    image.roughSpecularFoliage,
  )
  putVec4(
    staged,
    at.foliage,
    settings.occlusionFoliageStrength,
    v.viewProbeOcclusionIntensity,
    C.depthWeightScale * v.viewProbeInterpolationDepthWeightForFoliage,
    v.viewProbeOcclusionMaxAlbedo,
  )
  putVec4(
    staged,
    at.screen,
    v.viewProbeScreenTracesHairBias,
    probeHistoryMost(v.viewProbeTemporalFilterProbesHistoryWeight),
    v.viewProbeExtraAmbientOcclusionMaxDistance,
    v.viewProbeExtraAmbientOcclusionExponent,
  )
  const [red, green, blue] = image.skylightLeak
  putVec4(staged, at.leak, red, green, blue, v.viewProbeSkylightLeakingRoughness)
}

/** The numbers of the rays cast through the scene's triangles: the biases, the pull-back, and what the scene trace the image holds says of a hit
 *  (`image.rays`, centimetres and metres) and of the way a ray avoids the geometry it starts on; zero where the image holds none. */
function putTraced(staged: Float32Array, settings: ViewProbeSettings, image: ViewProbeImage) {
  const at = P.at
  const { values: v } = settings
  const { rays } = image
  putVec4(
    staged,
    at.traced,
    v.viewProbeHardwareRayTracingBias,
    v.viewProbeHardwareRayTracingNormalBias,
    v.viewProbeHardwareRayTracingHairBias,
    v.hardwareRayTracingPullbackBias,
  )
  putVec4(
    staged,
    at.tracedHit,
    rays?.depthBias ?? 0,
    rays?.minHitDistance ?? 0,
    rays?.selfIntersections ?? 0,
  )
  putVec4(staged, at.projection, image.depthThicknessScale, 0, 0, 0)
  // The exposure the hit shading's lights are strengthened under, in the unused word of the mode word of the hit shading (`lit.y`, read as a float).
  staged[at.lit + 1] = image.exposure ?? 1
}

/** The short-range global illumination's numbers: its furthest reach as a share of the image's width (the reference's fraction of the screen, never under the occlusion's two tiles, never over
 *  one) and the steps a slice takes to reach it (the occlusion's, over the square root of the two reaches). */
function putGi(staged: Float32Array, geometry: ViewProbeGeometry, settings: ViewProbeSettings) {
  const { values: v } = settings
  const aoFraction = (2 * geometry.tile) / geometry.width
  const fraction = clamp(v.viewProbeNearBounceMaxScreenFraction, aoFraction, 1)
  putVec4(
    staged,
    P.at.gi,
    fraction,
    Math.ceil(v.viewProbeOcclusionSteps * Math.sqrt(fraction / aoFraction)),
    v.viewProbeNearBounceMaxRayIntensity,
    v.viewProbeNearBounceHistoryDepthTestRelativeThickness,
  )
}

/**
 * The writer of the parameters' uniform: the image's size, tile and rank; the probes' shapes; the mode (this
 * image's tile jitter and the last's, the flags, the ray directions' turn); the history's longest, the uniform probes,
 * the screen trace's iterations and the texels a side of the gather; the weights of the interpolation (the plane's depth weight and the
 * fallback's, in the exponent, the foliage's with the foliage numbers), the probability under which a ray is not drawn and the intensity a ray is held to; the
 * filter's numbers, the jitter of the probes a pixel reads and the furthest a ray looks; the occlusion's search; the scene
 * trace's and the history's numbers, the probe cache's, the motion's numbers; the disocclusion's and the screen trace's thicknesses and the roughnesses of the rough specular and the foliage's occlusion strength; the last
 * view-projection's inverse and the eye's doubles; the rays cast through the scene's triangles' numbers. The words that differ from those it sent go up (`writeChanged`); nothing is allocated by a call.
 */
export function createViewProbeParams(device: GPUDevice, buffer: GPUBuffer) {
  const { f: staged, u: words } = wordViews(new ArrayBuffer(P.words * 4))
  return (
    geometry: ViewProbeGeometry,
    settings: ViewProbeSettings,
    image: ViewProbeImage,
  ) => {
    putWords(words, geometry, settings, image)
    putWeights(staged, settings)
    putMotion(staged, settings, image)
    putTraced(staged, settings, image)
    putGi(staged, geometry, settings)
    staged.set(image.previousInverse, P.at.previous)
    packDoubles(words, P.at.eyeXY, image.eye)
    writeChanged(device, buffer, words, 0, P.words)
  }
}
