import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { gcd } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { VIEW_PROBE_CONSTANTS as C } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { packDoubles } from '../../../../../math/src/float/splitDouble.ts'
import { BLUE_NOISE_VOLUME } from '../../../gpu/noise/blueNoiseSource.ts'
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

/** The index the image `view` draws a sequence of `length` at where a probe is traced once in `period` images: the view's own, each period begun
 *  the first step past it that shares no divisor with `length`. A probe meets the sequence once in a period: by the view's index it met the
 *  same few of it for ever wherever the two share one — two directions of eight at a period of four — and a small lamp stood in them or not
 *  (#1663). Every probe traced at every image, the view's index. */
function turnOf(view: number, period: number, length: number) {
  if (period <= 1) return view
  let step = period
  while (gcd(step, length) > 1) step++
  return (view % period) + Math.floor(view / period) * step
}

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
  // the probes' gather state (the probes' screen trace, the near occlusion, the words' dither: the fixed state frame index, over
  // which the stochastic lighting's wins), the probes' jitter (the fixed jitter index, else the stochastic lighting's, else the fixed state
  // frame index: the ray directions' turn) and the stochastic lighting's (the history test, the occlusion texel). The tile's jitter is
  // held, this image's and the last's (`mode.xy`): no history of the pixels' light averages the probes' placement, and a grid that stays
  // where it stood shows a still view still, its probes' memory read where each stood.
  const view = image.frame
  const { viewProbeFixedJitterIndex: jitterIndex, viewProbeFixedStateFrameIndex: stateIndex } =
    values
  const lighting = values.randomLightingFrozenFrame
  let fixed = lighting >= 0 ? lighting : stateIndex
  if (jitterIndex >= 0) fixed = jitterIndex
  const { tracePeriod } = settings
  const directions = values.viewProbeMaxRayDirections
  const jitter = fixed >= 0 ? fixed : turnOf(view, tracePeriod, directions)
  putVec4(words, at.size, geometry.width, geometry.height, geometry.tile, view)
  putVec4(
    words,
    at.frames,
    lighting >= 0
      ? lighting
      : stateIndex >= 0
        ? stateIndex
        : turnOf(view, tracePeriod, BLUE_NOISE_VOLUME.depth),
    // The images the near occlusion is held over where the light's are lengthened for its fewer rays (`settledFrames`): read there alone.
    settings.guidedRays > 0 ? settings.occlusionFramesAccumulated : 0,
    lighting >= 0 ? lighting : view,
    values.viewProbeScreenTracesMinimumOccupancy,
  )
  putVec4(words, at.grid, geometry.tilesX, geometry.tilesY, geometry.rows, geometry.maxAdaptive)
  putVec4(
    words,
    at.lit,
    image.hitLight ?? 0,
    0,
    // No history to reuse: every probe traced. No importance to guide by: no guided ray (`guidedRays`).
    image.history && settings.tracePeriod > 1 ? settings.tracePeriod : 0,
    settings.guidedRays,
  )
  putVec4(words, at.mode, 0, 0, viewProbeFlags(settings, image), jitter % directions)
  putVec4(
    words,
    at.counts,
    settings.maxFramesAccumulated,
    geometry.uniform,
    values.viewProbeMaxIterations,
    geometry.gather,
  )
}

/** The numbers of the parameters the settings give: the weights, the filter's, the occlusion's and the scene trace's. Each
 *  written where it is computed: a number handed to a call the optimiser does not inline is boxed, at each image. */
function putWeights(staged: Float32Array, settings: ViewProbeSettings) {
  const at = P.at
  const { values: v } = settings
  staged[at.weights] = C.depthWeightScale * v.viewProbeInterpolationDepthWeight
  staged[at.weights + 1] = C.depthWeightScale * v.viewProbeInterpolationDepthWeightFallback
  staged[at.weights + 2] = v.viewProbeMinPdfToTrace
  staged[at.weights + 3] = Math.min(v.viewProbeMaxRayIntensity, MAX_RAY_INTENSITY_CEILING)
  staged[at.spatial] = v.viewProbeSpatialFilterPositionWeightScale
  staged[at.spatial + 1] = v.viewProbeSpatialFilterMaxHitAngle * DEG2RAD
  staged[at.spatial + 2] = 0
  staged[at.spatial + 3] = v.viewProbeMaxTraceDistance
  staged[at.occlusion] = settings.occlusionSlices
  staged[at.occlusion + 1] = v.viewProbeOcclusionSteps
  staged[at.occlusion + 2] = v.viewProbeOcclusionForegroundFraction
  staged[at.occlusion + 3] = v.viewProbeOcclusionClampScale
  staged[at.scene] = v.viewProbeSurfaceBias
  staged[at.scene + 1] = v.viewProbeHistoryDistanceThreshold
  staged[at.scene + 2] = Math.cos(v.viewProbeNormalThreshold * DEG2RAD)
  staged[at.scene + 3] = v.viewProbeHistoryDistanceThresholdForFoliage
}

/** The numbers of the parameters the settings give: the probe cache's, the motion's and the thicknesses'. Each written where
 *  it is read or computed (`putWeights`). */
function putMotion(staged: Float32Array, settings: ViewProbeSettings, image: ViewProbeImage) {
  const at = P.at
  const { values: v } = settings
  staged[at.cache] = v.viewProbeCacheReprojectionRadiusScale
  staged[at.cache + 1] = settings.cache.resolution
  staged[at.cache + 2] = settings.cache.mipmaps
  staged[at.cache + 3] =
    1 / Math.min(v.viewProbeFullSkylightLeakingDistance, v.viewProbeMaxTraceDistance)
  staged[at.motion] = v.viewProbeRelativeSpeedThreshold
  staged[at.motion + 1] = settings.fastUpdateInverseFraction
  staged[at.motion + 2] = v.viewProbeMaxFastUpdate
  staged[at.motion + 3] = v.viewProbeMinTraceDistance
  staged[at.tuning] = v.viewProbeDisocclusionMaxFrames
  staged[at.tuning + 1] = v.viewProbeDisocclusionFraction
  staged[at.tuning + 2] = image.historyThickness
  staged[at.tuning + 3] = image.relativeThickness
  staged[at.trace] = image.rays ? 1 : v.viewProbeThicknessScaleWithoutField
  staged[at.trace + 1] = settings.thicknessCertaintySteps
  staged[at.trace + 2] = v.viewProbeMaxRoughnessToEvaluateRoughSpecular
  staged[at.trace + 3] = image.roughSpecularFoliage
  staged[at.foliage] = settings.occlusionFoliageStrength
  staged[at.foliage + 1] = v.viewProbeOcclusionIntensity
  staged[at.foliage + 2] = C.depthWeightScale * v.viewProbeInterpolationDepthWeightForFoliage
  staged[at.foliage + 3] = v.viewProbeOcclusionMaxAlbedo
  staged[at.screen] = v.viewProbeScreenTracesHairBias
  staged[at.screen + 1] = 0
  staged[at.screen + 2] = v.viewProbeExtraAmbientOcclusionMaxDistance
  staged[at.screen + 3] = v.viewProbeExtraAmbientOcclusionExponent
  // Read by index: a destructuring made an iterator and its three results at each image.
  const leak = image.skylightLeak
  staged[at.leak] = leak[0]
  staged[at.leak + 1] = leak[1]
  staged[at.leak + 2] = leak[2]
  staged[at.leak + 3] = v.viewProbeSkylightLeakingRoughness
}

/** The numbers of the rays cast through the scene's triangles: the biases, the pull-back, and what the scene trace the image holds says of a hit
 *  (`image.rays`, centimetres and metres) and of the way a ray avoids the geometry it starts on; zero where the image holds none. Each written
 *  where it is read (`putWeights`). */
function putTraced(staged: Float32Array, settings: ViewProbeSettings, image: ViewProbeImage) {
  const at = P.at
  const { values: v } = settings
  const { rays } = image
  staged[at.traced] = v.viewProbeHardwareRayTracingBias
  staged[at.traced + 1] = v.viewProbeHardwareRayTracingNormalBias
  staged[at.traced + 2] = v.viewProbeHardwareRayTracingHairBias
  staged[at.traced + 3] = v.hardwareTraceBackoffBias
  staged[at.tracedHit] = rays?.depthBias ?? 0
  staged[at.tracedHit + 1] = rays?.minHitDistance ?? 0
  staged[at.tracedHit + 2] = rays?.selfIntersections ?? 0
  staged[at.tracedHit + 3] = 0
  staged[at.projection] = image.depthThicknessScale
  staged[at.projection + 1] = 0
  staged[at.projection + 2] = 0
  staged[at.projection + 3] = 0
  // The exposure the hit shading's lights are strengthened under, in the unused word of the mode word of the hit shading (`lit.y`, read as a float).
  staged[at.lit + 1] = image.exposure ?? 1
}

/** The short-range global illumination's numbers: its furthest reach as a share of the image's width (never under the occlusion's two tiles, never over
 *  one) and the steps a slice takes to reach it (the occlusion's, over the square root of the two
 *  reaches). Each written where it is computed (`putWeights`), the reach held to its bounds here as `clamp` holds it. */
function putGi(staged: Float32Array, geometry: ViewProbeGeometry, settings: ViewProbeSettings) {
  const { values: v } = settings
  const at = P.at.gi
  const aoFraction = (2 * geometry.tile) / geometry.width
  const fraction = clamp(v.viewProbeNearBounceMaxScreenFraction, aoFraction, 1)
  staged[at] = fraction
  staged[at + 1] = Math.ceil(v.viewProbeOcclusionSteps * Math.sqrt(fraction / aoFraction))
  staged[at + 2] = v.viewProbeNearBounceMaxRayIntensity
  staged[at + 3] = v.viewProbeNearBounceHistoryDepthTestRelativeThickness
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
  return (geometry: ViewProbeGeometry, settings: ViewProbeSettings, image: ViewProbeImage) => {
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
