import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { SAMPLED_BINDINGS } from './bindings.ts'
import {
  guideHiddenAt,
  guideRatiosAt,
  ranksAt,
  samplesOfPixel,
  type SampledGeometry,
} from './layout.ts'
import type { SampledLightsSettings } from './parameters.ts'
import { sampledMinSampleWeightEstimate, sampledTransmissionSampleWeight } from './parameters.ts'

/** The words of the uniform of an image of the sampled lighting, in the order `SampledParams` declares them. */
export const SAMPLED_PARAMS_WORDS = 84

/**
 * THE UNIFORM OF THE IMAGE, read by every kernel: the tiles of the view and of the downsampled view, the downsample factor and the samples of
 * a pixel (along x and y), the downsampled view and the samples' size, the words a mode's list holds, the switches (the empty tiles far from a
 * shaded one left out, textured rectangle tiles made, the history guiding the draw, the directional lights joining it, the rays merged, soft
 * shadows), the image's frame, the samples of a pixel in all, the tiles of the guide of the last image, where its hidden sets and its light
 * power ratios start, then the weights: the least a light's estimate must be to be weighed, the least a sample's weight, the share of its
 * weight a hidden light keeps (and on a history miss), the transmission assumed, the directional lights' ratio and their clamping weight, then the
 * view-projection of the image before, which a surface's place in it is found by (`previous`, all zero where there is no image before), the
 * screen trace's distance, thickness and normal bias (`trace`) its switch, iterations and whether hair pixels march (`screenTrace`), then the longest ray toward an unshadowed light for hair (`x`) the first-person stand-ins' least handed-on distance (`y`), the most a sample weighs (`z`) and where its light was hidden (`w`) (`hair`); `screenTrace.w` says the shading confidence is kept; then the temporal filter's history distance, least and longest history and clamp scale (`denoise`), whether it has a history to filter with (`denoiseU.x`) and whether a pixel of several closures is lit as one picked at random (`denoiseU.y`); then the spatial filter's depth weight, radius, disocclusion frames (held to the history's length less one) and the history's deviation threshold (`spatial`), the disocclusion variance scales (`spatialMore`), and whether it runs, its samples and whether the history's variance drives it, and whether the shading keeps the specular light alone (`spatialU`).
 */
/** The uniform's declaration in bind group `group` (0 for the sampled lighting's own kernels, another for a pass that shares a group 0 with the shadow maps). */
export const sampledParamsWgsl = (group: number) =>
  wgslBlock(
    group === 0 ? 'SAMPLED_PARAMS_WGSL' : `SAMPLED_PARAMS_WGSL_${group}`,
    [],
    `struct SampledParams{
 viewTiles:vec2u,downTiles:vec2u,factor:vec2u,samples:vec2u,downView:vec2u,sampleView:vec2u,
 stride:u32,fastClear:u32,textured:u32,guide:u32,
 frame:u32,merge:u32,soft:u32,count1d:u32,
 historyTiles:vec2u,hiddenAt:u32,ratiosAt:u32,
 minEstimate:f32,minWeight:f32,hiddenWeight:f32,hiddenMissWeight:f32,
 transmission:f32,dirRatio:f32,dirMinWeight:f32,directional:u32,
 previous:mat4x4f,
 trace:vec4f,screenTrace:vec4u,hair:vec4f,
 denoise:vec4f,denoiseU:vec4u,spatial:vec4f,spatialMore:vec4f,spatialU:vec4u,
 ranksAt:u32,
}
@group(${group}) @binding(${SAMPLED_BINDINGS.params}) var<uniform> params:SampledParams;`,
  )

export const SAMPLED_PARAMS_WGSL = sampledParamsWgsl(0)

/** What an image gives the uniform besides its geometry and the settings. */
export interface SampledImage {
  /** The image's frame index (the sampling's noise is a function of it). */
  frame: number
  /** Whether the guide of the last image holds anything to guide the draw by. */
  history: boolean
  /** The tiles of that guide (the last image's, which may differ from this image's after a resize). */
  historyTiles: readonly [number, number]
  /** The view-projection (no jitter) of the image before, 16 numbers; zeros for none. */
  previousViewProjection: ArrayLike<number>
  /** Whether a rectangle light textured by an image may reach a tile (the engine has none: false). */
  textured: boolean
  /** Whether the classification leaves out the empty tiles far from a shaded one. */
  fastClear: boolean
  /** Whether an area light's penumbra is sampled. */
  soft: boolean
  /** Whether the shading keeps only the specular light (the nearest translucent layer's `sampledLightsFrontLayerSpecularOnly`). */
  specularOnly: boolean
  /** Whether a pixel of several closures is lit as one closure picked at random (`stochasticClosureLighting`), not as all of them summed (`closurePickWgsl.ts`). Left out, false. */
  stochasticClosures?: boolean
  /** The lights the guide keeps a ratio and a rank of (`guideWords`): the ranks start that far after the ratios. */
  lightCount: number
}

/** The uniform's words of an image, written in place at each image (`writeSampledParams`): its
 *  bytes, read as words and as floats. */
export interface SampledParamsWords {
  readonly buffer: ArrayBuffer
  readonly words: Uint32Array
  readonly floats: Float32Array
}

/** The words of one uniform, made once by whoever writes it image after image. */
export function sampledParamsWords(): SampledParamsWords {
  const buffer = new ArrayBuffer(SAMPLED_PARAMS_WORDS * 4)
  return { buffer, words: new Uint32Array(buffer), floats: new Float32Array(buffer) }
}

/** The screen traces' and the shading's words of the uniform. */
function writeTraceWords(
  words: Uint32Array,
  floats: Float32Array,
  settings: SampledLightsSettings,
) {
  floats[48] = settings.sampledLightsScreenTraceDistance
  floats[49] = settings.sampledLightsScreenTraceThickness
  floats[50] = settings.sampledLightsScreenTraceNormalBias
  floats[51] = settings.sampledLightsScreenTraceHairBias
  words[52] = settings.sampledLightsScreenTraces ? 1 : 0
  words[53] = settings.sampledLightsScreenTraceIterations
  words[54] = settings.sampledLightsScreenTraceHair ? 1 : 0
  words[55] = settings.sampledLightsShadingConfidence ? 1 : 0
  floats[56] = settings.sampledLightsHairUnshadowedDistance
  floats[57] = settings.sampledLightsFirstPersonMinimumHit
  floats[58] = settings.sampledLightsMaxShadingWeight
  floats[59] = settings.sampledLightsMaxShadingWeightHidden
}

/** The temporal and spatial denoisers' words of the uniform. */
function writeDenoiserWords(
  words: Uint32Array,
  floats: Float32Array,
  settings: SampledLightsSettings,
  image: SampledImage,
) {
  floats[60] = settings.sampledLightsTemporalHistoryDistance
  floats[61] = Math.min(
    settings.sampledLightsTemporalMinFrames,
    settings.sampledLightsTemporalMaxFrames,
  )
  floats[62] = settings.sampledLightsTemporalMaxFrames
  floats[63] = settings.sampledLightsTemporalClampScale
  words[64] = settings.sampledLightsTemporal && image.history ? 1 : 0
  words[65] = image.stochasticClosures ? 1 : 0
  words[66] = 0
  words[67] = 0
  floats[68] = settings.sampledLightsSpatialDepthWeight
  floats[69] = settings.sampledLightsSpatialRadius
  floats[70] = clampLowWins(
    settings.sampledLightsSpatialDisocclusionFrames,
    0,
    settings.sampledLightsTemporalMaxFrames - 1,
  )
  floats[71] = settings.sampledLightsSpatialHistoryDeviation
  floats[72] = settings.sampledLightsSpatialDisocclusionDiffuseVariance
  floats[73] = settings.sampledLightsSpatialDisocclusionSpecularVariance
  floats[74] = 0
  floats[75] = 0
  words[76] = settings.sampledLightsSpatial ? 1 : 0
  words[77] = settings.sampledLightsSpatialSamples
  words[78] = settings.sampledLightsSpatialHistoryVariance ? 1 : 0
  words[79] = image.specularOnly ? 1 : 0
}

/** Writes the uniform of an image into `out` (`SAMPLED_PARAMS_WORDS` words) and returns it: word by
 *  word, nothing made. */
export function writeSampledParams(
  out: SampledParamsWords,
  g: SampledGeometry,
  settings: SampledLightsSettings,
  image: SampledImage,
) {
  const { words, floats } = out
  words[0] = g.tiles[0]
  words[1] = g.tiles[1]
  words[2] = g.downsampledTiles[0]
  words[3] = g.downsampledTiles[1]
  words[4] = g.downsample[0]
  words[5] = g.downsample[1]
  words[6] = g.samplesPerPixel[0]
  words[7] = g.samplesPerPixel[1]
  words[8] = g.downsampledView[0]
  words[9] = g.downsampledView[1]
  words[10] = g.sampleView[0]
  words[11] = g.sampleView[1]
  words[12] = g.tileListStride
  words[13] = image.fastClear ? 1 : 0
  words[14] = image.textured ? 1 : 0
  words[15] = settings.sampledLightsGuideByHistory && image.history ? 1 : 0
  words[16] = image.frame >>> 0
  words[17] = settings.sampledLightsMergeRays ? 1 : 0
  words[18] = image.soft ? 1 : 0
  words[19] = samplesOfPixel(g)
  words[20] = image.historyTiles[0]
  words[21] = image.historyTiles[1]
  words[22] = guideHiddenAt(g)
  words[23] = guideRatiosAt(g)
  floats[24] = sampledMinSampleWeightEstimate(settings)
  floats[25] = settings.sampledLightsMinSampleWeight
  floats[26] = settings.sampledLightsHiddenWeight
  floats[27] = settings.sampledLightsHiddenWeightOnHistoryMiss
  floats[28] = sampledTransmissionSampleWeight(settings)
  floats[29] = directionalRatio(settings.sampledLightsDirectionalFraction)
  floats[30] = settings.sampledLightsDirectionalMinClampWeight
  words[31] = settings.sampledLightsDirectional ? 1 : 0
  const previous = image.previousViewProjection
  for (let k = 0; k < previous.length; k++) floats[32 + k] = previous[k]
  writeTraceWords(words, floats, settings)
  writeDenoiserWords(words, floats, settings, image)
  words[80] = ranksAt(g, image.lightCount)
  return out
}

/** The most the directional lights may take of the samples, as a ratio of what the others took: `fraction / (1 - fraction)`, none at 1. */
export const directionalRatio = (fraction: number) => (fraction < 1 ? fraction / (1 - fraction) : 0)
