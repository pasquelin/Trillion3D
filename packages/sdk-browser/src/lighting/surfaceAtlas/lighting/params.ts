import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { ceilDiv, nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { clipPlanesFromMatrix } from '../../../../../math/src/geometry/frustum/frustum.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  directUpdateTiles,
  hemisphereResolution,
  indirectUpdateTiles,
  lightsPerTile,
  lightTilesPerType,
  litTiles,
  probeSpacing,
  updateFrameFrozen,
} from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { IMPRINT_TILE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import type { SceneTrace, SceneTraceWords } from '../../rays/sceneTrace/sceneTraceResources.ts'
import type { AtlasFormat } from '../../lightPattern/renderWgsl.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { lightWordsOf } from '../../../gpu/core/lightWords.ts'
import {
  IMPRINT_TILE_OFFSET_WORDS,
  contextLayout,
  LIGHT_TILE_WORDS,
  LIGHTING_FLAG,
  LIGHTING_PARAMS,
  tracedShadowWords,
} from './layout.ts'

/**
 * WHAT AN IMAGE'S LIGHTING IS SIZED BY, and the parameters written from it (`LIGHTING_PARAMS`): the settings' numbers made
 * what the kernels read — the tiles each update lights, the lists' capacities and places, the radiosity's spacing and
 * hemisphere —, the frustum the pages' priority is measured against, and the eye. `shapeOf` is what the resources and the
 * programs are made for (`sameShape` says when they must be made again); `writeLightingParams` is the image's.
 */

/** The limits of the device that decide whether the traced rays' buffers fit: the most a storage buffer binds and a buffer holds. */
export type BufferLimits = Pick<GPUSupportedLimits, 'maxStorageBufferBindingSize' | 'maxBufferSize'>

/**
 * Whether every buffer of the rays through the scene's triangles fits a binding and a buffer of `limits`: the scene trace's
 * nodes, triangles and table of placements (`scene`, `sceneTraceWords`), and where the shadows are traced (`lightTiles`
 * light tiles, none where only the radiosity is) their masks in `format`,
 * traces and light tiles (`tracedShadowWords`, the sizes they are made at).
 */
export function tracedRaysFit(
  limits: BufferLimits,
  lightTiles: number,
  scene: SceneTraceWords,
  format: AtlasFormat,
) {
  const most = storageBufferCap(limits)
  const shadows = lightTiles > 0 ? Object.values(tracedShadowWords(lightTiles, format)) : []
  return [...shadows, ...Object.values(scene)].every((words) => words * 4 <= most)
}

/** What the lighting's resources and programs are made for. */
export interface LightingShape {
  readonly side: number
  readonly compressed: boolean
  /** The format the atlas's light, and the radiosity's rays', are stored in. */
  readonly light: LightAtlasFormat
  readonly directTiles: number
  readonly indirectTiles: number
  readonly maxLights: number
  readonly radiosity: boolean
  readonly spacing: number
  readonly hemisphere: number
  /** The radiosity tiles the list holds, the probes in each and the rays of a probe. */
  readonly radiosityTiles: number
  readonly probesPerTile: number
  readonly raysPerProbe: number
  /** Whether the radiosity keeps the distance each of its rays met a surface at, for the probes' occlusion (`probeOcclusionOf`). */
  readonly probeOcclusion: boolean
}

/** A shape written in place (`shapeOf`'s `out`): the one the lighting holds and writes at each image. */
export type HeldShape = { -readonly [K in keyof LightingShape]: LightingShape[K] }

/** A shape of nothing yet, every field of its kind from its making: what `shapeOf` writes into. */
export const blankShape = (): HeldShape => ({
  side: 0,
  compressed: false,
  light: WORD_LIGHT_FORMAT,
  directTiles: 0,
  indirectTiles: 0,
  maxLights: 0,
  radiosity: false,
  spacing: 0,
  hemisphere: 0,
  radiosityTiles: 0,
  probesPerTile: 0,
  raysPerProbe: 0,
  probeOcclusion: false,
})

/**
 * The shape of the lighting of an atlas of `side` texels, `compressed` or not, its light stored in `light`, under `settings`, written
 * into `out` — the lighting's held shape at each image, a new one by default — and returned. It names nothing of the
 * traced shadows: their buffers are a set of their own (`ensureTracedShadows`), so that turning the traced path on or off
 * leaves the lighting's memory, and the radiosity's history, as they were.
 */
export function shapeOf(
  settings: SurfaceAtlasSettings,
  side: number,
  compressed: boolean,
  light: LightAtlasFormat,
  out: HeldShape = blankShape(),
): LightingShape {
  const indirect = indirectUpdateTiles(settings, side)
  const spacing = probeSpacing(
    settings.surfaceAtlasRadiosityProbeSpacing,
    settings.surfaceAtlasLightingQuality,
  )
  const hemisphere = hemisphereResolution(
    settings.surfaceAtlasRadiosityHemisphereProbeResolution,
    settings.surfaceAtlasLightingQuality,
  )
  const tileSize = spacing >= 4 ? spacing : IMPRINT_TILE_SIZE
  const along = IMPRINT_TILE_SIZE / tileSize
  out.side = side
  out.compressed = compressed
  out.light = light
  out.directTiles = directUpdateTiles(settings, side)
  out.indirectTiles = indirect
  out.maxLights = lightsPerTile(settings.surfaceAtlasDirectLightingMaxLightsPerTile)
  out.radiosity = settings.surfaceAtlasRadiosity
  out.spacing = spacing
  out.hemisphere = hemisphere
  out.radiosityTiles = indirect * along * along
  out.probesPerTile = (tileSize / spacing) ** 2
  out.raysPerProbe = hemisphere * hemisphere
  out.probeOcclusion = probeOcclusionOf(settings)
  return out
}

/** Whether `a` and `b` are the same shape, field by field, compared in place: two images of the same shape use the same
 *  resources and programs. */
export const sameShape = (a: LightingShape, b: LightingShape) =>
  a.side === b.side &&
  a.compressed === b.compressed &&
  a.light === b.light &&
  a.directTiles === b.directTiles &&
  a.indirectTiles === b.indirectTiles &&
  a.maxLights === b.maxLights &&
  a.radiosity === b.radiosity &&
  a.spacing === b.spacing &&
  a.hemisphere === b.hemisphere &&
  a.radiosityTiles === b.radiosityTiles &&
  a.probesPerTile === b.probesPerTile &&
  a.raysPerProbe === b.raysPerProbe &&
  a.probeOcclusion === b.probeOcclusion

/** The strength of the probes' occlusion, held from 0 to 1. */
const probeOcclusionStrength = (settings: SurfaceAtlasSettings) =>
  clamp(settings.surfaceAtlasRadiosityProbeOcclusionStrength, 0, 1)

/** Whether the probes' occlusion is asked for: it is on, with a strength over 0, for the radiosity's rays through the scene's triangles
 *  (the rays marched through the field are too imprecise to tell the distance of a hit). */
const probeOcclusionOf = (settings: SurfaceAtlasSettings) =>
  settings.surfaceAtlasRadiosity &&
  settings.surfaceAtlasRadiosityHardwareRayTracing &&
  settings.surfaceAtlasRadiosityProbeOcclusion &&
  probeOcclusionStrength(settings) > 0

/** The words of the context's buffer, the light tiles' lists and the filtered rays of a shape, and its probes' atlas sizes. The light
 *  tiles of the direct list are at most `maxLights` a tile: the culled, the compacted and the tiles' own lists hold as many. */
export function sizesOf(shape: LightingShape) {
  const context = contextLayout(
    shape.directTiles,
    shape.indirectTiles,
    shape.radiosity ? shape.radiosityTiles : 0,
  )
  const probes = ceilDiv(shape.side, shape.spacing)
  return {
    context,
    depthRangeWords: shape.directTiles,
    lightTileWords: shape.directTiles * shape.maxLights * LIGHT_TILE_WORDS,
    imprintTileOffsetWords: shape.directTiles * IMPRINT_TILE_OFFSET_WORDS,
    filteredWords: shape.radiosity
      ? shape.radiosityTiles * shape.probesPerTile * shape.raysPerProbe * lightWordsOf(shape.light)
      : 1,
    probeAtlas: shape.radiosity ? probes : 1,
    traceAtlas: shape.radiosity ? probes * shape.hemisphere : 1,
    hitAtlas: shape.probeOcclusion ? probes * shape.hemisphere : 1,
  }
}

/** The planes of `clipPlanesFromMatrix` `frustumPlanes` writes, in `LIGHTING_PARAMS.frustum`'s order:
 *  the left, right, bottom, top and near. */
const FRUSTUM_SLOTS = [4, 0, 8, 12, 20]
const clip = new Float64Array(24)

/**
 * Writes the five planes of the frustum of the world-to-clip matrix `viewProjection` (column-major, in metres, depth
 * reversed: near at 1) into `out` from word `at`, as `LIGHTING_PARAMS.frustum` holds them: each plane's outward normal and,
 * in the fourth, its distance — a point `q` centimetres from `eye` is that far outside it where `dot(normal, q) + distance` is
 * positive. The planes are the left, right, bottom, top and near.
 */
function frustumPlanes(
  viewProjection: ArrayLike<number>,
  eye: ArrayLike<number>,
  out: Float32Array,
  at: number,
) {
  clipPlanesFromMatrix(clip, viewProjection)
  for (let plane = 0; plane < FRUSTUM_SLOTS.length; plane++) {
    const slot = FRUSTUM_SLOTS[plane],
      word = at + 4 * plane
    const a = clip[slot],
      b = clip[slot + 1],
      c = clip[slot + 2]
    const length = length3(a, b, c) || 1
    const atEye = a * eye[0] + b * eye[1] + c * eye[2] + clip[slot + 3]
    out[word] = -a / length
    out[word + 1] = -b / length
    out[word + 2] = -c / length
    out[word + 3] = (-CM * atEye) / length
  }
}

/** What an image gives the lighting beside the settings. */
export interface LightingImage {
  readonly frame: number
  /** The noise's clock (`noiseFrame`): the dither of the cache's output turns on it, never on the update clock `frame`. */
  readonly noiseFrame: number
  readonly pages: number
  /** The eye, in metres, and the view's world-to-clip matrix. */
  readonly eye: ArrayLike<number>
  readonly viewProjection: ArrayLike<number>
  /** The second view the cache keeps imprints for, if any (`SURFACE_ATLAS_MAX_VIEWS` of the reference is two): its eye, in metres, and
   *  its world-to-clip matrix. The pages' priority is the nearer of the two views' and prioritises a page near either's frustum. */
  readonly other?: { readonly eye: ArrayLike<number>; readonly viewProjection: ArrayLike<number> }
  /** The number the light is kept multiplied by, and the view's pre-exposure. */
  readonly preExposure: number
  readonly viewPreExposure: number
  /** The first clipmap's half side of the global field, in centimetres. */
  readonly firstClipmapExtent: number
  /** The longest a ray of the lighting travels, in metres: the furthest the view's rays look for a surface (`viewProbeMaxTraceDistance`). */
  readonly maxTraceDistance: number
  /** Whether the radiosity's history was lost since the last image. */
  readonly historyLost: boolean
  /** Whether the rays' feedback can prioritise the pages: the feedback's buffer is made and the scene has acceleration
   *  structures, whichever of the rays are cast through them. It does where `surfaceAtlasLightingFeedback` is on. */
  readonly feedback: boolean
  /** Whether the image's radiosity rays go through the scene's triangles, which write the distances the probes' occlusion reads. */
  readonly tracedRadiosity: boolean
  /** Whether the image's shadows are traced through the distance fields: the masks list no trace, and none answers a quad of four texels, the adaptive tracing being the scene's triangles'. */
  readonly fieldShadows?: boolean
  /** The exposure of the view the lights are strengthened under (`lightStrength`): the last image's, as the CPU knows it. */
  readonly exposure: number
  /** Whether the image lights its texels from the lights it picks for each (`surfaceAtlasDirectLightingStochastic`, with its shadows traced), and whether
   *  the history it blends them with was kept since the last image. */
  readonly stochastic?: boolean
  readonly stochasticHistory?: boolean
}

/** The lights picked for each texel: the setting, 3 taken as 4. */
export const stochasticSamplesOf = (
  settings: Pick<SurfaceAtlasSettings, 'surfaceAtlasDirectLightingStochasticSamplePerTexel'>,
) => {
  const samples = settings.surfaceAtlasDirectLightingStochasticSamplePerTexel
  return samples > 2 ? 4 : samples
}

/** Whether the image's rays write the feedback: its buffer is made and the scene has acceleration structures — the scene's
 *  hardware ray tracing as a whole, whichever of the lighting's own rays go through them. */
export const feedbackWritten = (buffer: GPUBuffer | undefined, rayTracing: boolean) =>
  buffer !== undefined && rayTracing

/** The scene trace's view of this image (`SceneTrace.writeParams`): the eye, the cut's tree top, the bounds of a trace and the culling of the
 *  placements, from the settings (centimetres taken to metres), the direction the camera looks along and the instances' draw
 *  distances as the cut tests them: their scale (`viewDistanceFactor`) and whether they are tested (`cutDrawDistanceCulling`). */
export function traceViewOf(
  settings: SurfaceAtlasSettings,
  eye: ArrayLike<number>,
  direction: readonly [number, number, number],
  treeRoot: number,
  instances: { readonly scale: number; readonly culled: boolean },
): Parameters<SceneTrace['writeParams']>[0] {
  return {
    eye: [eye[0], eye[1], eye[2]],
    treeRoot,
    maxIterations: settings.surfaceAtlasHardwareRayTracingMaxIterations,
    skipBackFaceDistance: settings.surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance / CM,
    skipTwoSidedDistance: settings.surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance / CM,
    skipsTranslucentSections: settings.surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest,
    excludesSky: settings.rayTracingExcludeSky,
    culling: {
      mode: settings.rayTracingCulling,
      radius: settings.rayTracingCullingRadius / CM,
      angle: settings.rayTracingCullingAngle,
      useDistanceToBox: settings.rayTracingCullingUseDistanceToBox,
      useMinDrawDistance: settings.rayTracingCullingUseMinDrawDistance,
      direction: [direction[0], direction[1], direction[2]],
      viewDistanceScale: instances.scale,
      instanceDrawDistance: instances.culled,
    },
  }
}

/** The flags of the direct light and of what prioritises the imprints' updates. */
function directFlagsOf(settings: SurfaceAtlasSettings, image: LightingImage) {
  return (
    (settings.surfaceAtlasDirectLighting ? LIGHTING_FLAG.direct : 0) |
    (settings.surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize >= 0
      ? LIGHTING_FLAG.prioritizeFrustum
      : 0) |
    (updateFrameFrozen(settings) ? LIGHTING_FLAG.freezeUpdateFrame : 0) |
    (settings.surfaceAtlasDirectLightingHardwareRayTracingAdaptiveShadowTracing &&
    !image.fieldShadows
      ? LIGHTING_FLAG.adaptiveShadowTracing
      : 0) |
    (image.fieldShadows ? LIGHTING_FLAG.fieldShadows : 0) |
    (settings.surfaceAtlasDirectLightingHardwareRayTracingForceTwoSided
      ? LIGHTING_FLAG.forceTwoSided
      : 0) |
    (image.feedback && settings.surfaceAtlasLightingFeedback ? LIGHTING_FLAG.feedback : 0) |
    (settings.surfaceAtlasDirectLightingCullToTileDepthRange
      ? LIGHTING_FLAG.cullToTileDepthRange
      : 0) |
    (lightTilesPerType(settings.surfaceAtlasDirectLightingBatchShadows)
      ? LIGHTING_FLAG.lightTilesPerType
      : 0)
  )
}

/** The flags of the radiosity and of the history it blends. */
function radiosityFlagsOf(
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  image: LightingImage,
) {
  return (
    (shape.radiosity ? LIGHTING_FLAG.radiosity : 0) |
    (settings.surfaceAtlasRadiositySpatialFilterProbes &&
    settings.surfaceAtlasRadiositySpatialFilterProbesKernelSize > 0
      ? LIGHTING_FLAG.filter
      : 0) |
    (settings.surfaceAtlasRadiosityTemporal ? LIGHTING_FLAG.temporal : 0) |
    (settings.surfaceAtlasRadiosityProbePlaneWeighting ? LIGHTING_FLAG.planeWeighting : 0) |
    (image.historyLost ? 0 : LIGHTING_FLAG.historyValid) |
    (shape.probeOcclusion && image.tracedRadiosity ? LIGHTING_FLAG.probeOcclusion : 0)
  )
}

/** The flags of the stochastic direct light. */
function stochasticFlagsOf(settings: SurfaceAtlasSettings, image: LightingImage) {
  return (
    (image.stochastic ? LIGHTING_FLAG.stochastic : 0) |
    (image.stochastic && settings.surfaceAtlasDirectLightingStochasticTemporal
      ? LIGHTING_FLAG.stochasticTemporal
      : 0) |
    (image.stochastic && image.stochasticHistory ? LIGHTING_FLAG.stochasticHistory : 0)
  )
}

/** The flags word of an image: which of the lighting's passes and options are on. */
function lightingFlagsOf(
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  image: LightingImage,
): number {
  return (
    directFlagsOf(settings, image) |
    radiosityFlagsOf(shape, settings, image) |
    stochasticFlagsOf(settings, image)
  )
}

/** The views of an image's parameters: its words, as floats and as integers. */
interface ParamViews {
  readonly words: Uint32Array
  readonly floats: Float32Array
  readonly ints: Int32Array
}

/** The sizes, the update lists and the exposure of an image's parameters. */
function writeLightingLayout(
  { words, floats }: ParamViews,
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  image: LightingImage,
) {
  const at = LIGHTING_PARAMS.at
  const { context } = sizesOf(shape)
  words[at.atlasSide] = shape.side
  words[at.frame] = image.frame
  words[at.noiseFrame] = image.noiseFrame
  words[at.pages] = image.pages
  words[at.flags] = lightingFlagsOf(shape, settings, image)
  words[at.directTiles] = litTiles(settings, shape.directTiles)
  words[at.indirectTiles] = litTiles(settings, shape.indirectTiles)
  words[at.directAt] = context.directAt
  words[at.indirectAt] = context.indirectAt
  words[at.radiosityAt] = context.radiosityAt
  words[at.directPagesAt] = context.directPagesAt
  words[at.indirectPagesAt] = context.indirectPagesAt
  words[at.radiosityTiles] = shape.radiosity ? shape.radiosityTiles : 0
  floats[at.firstClipmapRcp] = 1 / image.firstClipmapExtent
  floats[at.frustumDistance] = settings.surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize
  floats[at.preExposure] = image.preExposure
  floats[at.shadowBias] = settings.surfaceAtlasDirectLightingGlobalSdfShadowRayBias
  floats[at.maxTrace] = image.maxTraceDistance * CM
}

/** The radiosity's probes, filter, accumulation and biases of an image's parameters. */
function writeLightingRadiosity(
  { words, floats, ints }: ParamViews,
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  image: LightingImage,
) {
  const at = LIGHTING_PARAMS.at
  words[at.spacing] = shape.spacing
  words[at.spacingShift] = Math.log2(nextPow2(shape.spacing))
  words[at.hemisphere] = shape.hemisphere
  words[at.filterKernel] = settings.surfaceAtlasRadiositySpatialFilterProbesKernelSize
  floats[at.planeDepthScale] = settings.surfaceAtlasRadiosityProbePlaneWeightingDepthScale
  words[at.maxFrames] = settings.surfaceAtlasRadiosityTemporal
    ? settings.surfaceAtlasRadiosityTemporalMaxFramesAccumulated
    : 1
  ints[at.fixedJitter] = settings.surfaceAtlasRadiosityTemporalFixedJitterIndex
  floats[at.maxRayIntensity] = settings.surfaceAtlasRadiosityMaxRayIntensity / image.viewPreExposure
  floats[at.surfaceBias] = settings.surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias
  floats[at.minTrace] = settings.surfaceAtlasRadiosityDistanceFieldSurfaceBias
  floats[at.traceRayBias] = settings.surfaceAtlasDirectLightingHardwareRayTracingShadowRayBias
  floats[at.traceEndBias] = settings.surfaceAtlasDirectLightingHardwareRayTracingEndBias
  floats[at.radiosityRayBias] = settings.surfaceAtlasRadiosityHardwareRayTracingBias
  floats[at.radiosityNormalBias] = settings.surfaceAtlasRadiosityHardwareRayTracingNormalBias
  floats[at.imprintDepthBias] = settings.surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias
  floats[at.imprintMinDistance] =
    settings.surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas
  words[at.selfIntersections] = settings.surfaceAtlasHardwareRayTracingAvoidSelfIntersections
  floats[at.probeOcclusionStrength] = probeOcclusionStrength(settings)
}

/** Writes the parameters of an image into `words`, `LIGHTING_PARAMS.words` long. */
export function writeLightingParams(
  words: Uint32Array,
  shape: LightingShape,
  settings: SurfaceAtlasSettings,
  image: LightingImage,
) {
  const views = {
    words,
    floats: new Float32Array(words.buffer, words.byteOffset, words.length),
    ints: new Int32Array(words.buffer, words.byteOffset, words.length),
  }
  const { floats } = views
  const at = LIGHTING_PARAMS.at
  words.fill(0)
  writeLightingLayout(views, shape, settings, image)
  writeLightingRadiosity(views, shape, settings, image)
  floats[at.exposure] = image.exposure
  words[at.stochasticSamples] = stochasticSamplesOf(settings)
  floats[at.stochasticMinWeight] = settings.surfaceAtlasDirectLightingStochasticMinWeight
  floats[at.stochasticMaxFrames] =
    settings.surfaceAtlasDirectLightingStochasticTemporalMaxFramesAccumulated
  floats[at.stochasticClampScale] =
    settings.surfaceAtlasDirectLightingStochasticTemporalNeighborhoodClampScale
  for (let k = 0; k < 3; k++) {
    floats[at.camera + k] = image.eye[k] * CM
    floats[at.eye + k] = image.eye[k]
  }
  frustumPlanes(image.viewProjection, image.eye, floats, at.frustum)
  if (!image.other) return
  for (let k = 0; k < 3; k++) floats[at.otherEye + k] = image.other.eye[k] * CM
  floats[at.otherEye + 3] = 1
  frustumPlanes(image.other.viewProjection, image.other.eye, floats, at.otherFrustum)
}
