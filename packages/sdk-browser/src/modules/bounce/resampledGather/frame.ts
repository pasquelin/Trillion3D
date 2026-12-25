import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { followsLast } from '../../../frame/loop/imageNumber.ts'
import {
  isPending,
  isStarted,
  type MaskHold,
} from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { bounceLitImage } from '../../../lighting/bounce/screen/cast.ts'
import { NEVER_SEEN } from '../../../frame/backend/state/previousCamera.ts'
import { dagReadGroupEntries, dagReadResourcesAt } from '../../../geometry/dag/shader/bindings.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { ledgerAdmitted } from '../../../gpu/core/deviceLedger.ts'
import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { blueNoiseNow } from '../../../gpu/noise/blueNoiseTextures.ts'
import { exposureChange, preExposureOf } from '../../../post/exposure/pre.ts'
import { vectorsReach } from '../../../lighting/reflections/litImage.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { surfaceAtlasLightOf } from '../../../lighting/surfaceAtlas/light.ts'
import {
  surfaceHitImprintsEntries,
  type SurfaceHitReads,
} from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import { surfaceHitReads } from '../../../lighting/surfaceAtlas/frame.ts'
import { sceneRaysOf } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { reflectionGroupOf } from '../translucentBounce/image.ts'
import { NORMALS_VIEW } from '../diffuseGrid/pixels.ts'
import { encodeReservoirOcclusion } from '../viewProbes/frame.ts'
import { viewProbeVectors } from '../../../lighting/bounce/screen/vectorSource.ts'
import {
  writeIndirectWords,
  type IndirectSource,
} from '../../../lighting/bounce/screen/indirectWords.ts'
import { viewProbeSettingsOf } from '../../../lighting/bounce/screen/settingsOf.ts'
import {
  TRACE_TRACED_HIT,
  TRACE_TRACED_SCENE,
} from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import { RESERVOIR_BINDINGS } from './commonWgsl.ts'
import { IMAGE_ENTRIES } from './imageWgsl.ts'
import { imageKernel, resampleKernel, traceKernel, traceMaker } from './kernels.ts'
import {
  createParamBlock,
  PARAM_SLOT,
  PARAM_SLOT_BYTES,
  RESERVOIR_SET,
  UPSAMPLE_METHODS,
  wordOf,
} from './params.ts'
import { RESAMPLE_ENTRIES } from './resampleWgsl.ts'
import {
  createReservoirResources,
  reservoirBytes,
  reservoirPoolsFit,
  type LightSet,
  type ReservoirResources,
} from './resources.ts'
import { RESERVOIR_TRACE_ENTRY } from './traceWgsl.ts'
import { viewState } from '../../../frame/backend/state/viewState.ts'

const B = RESERVOIR_BINDINGS
/** The images the gather's resources are kept for after the final gather method moved off the reservoirs. */
const KEEP_IMAGES = 120
/** The settings of the view probes, which hold the resampled gather's. */
type ReservoirValues = ViewProbeSettings['values']
/** The words of one slot of the parameters. */
const SLOT_WORDS = PARAM_SLOT_BYTES / 4

type SceneRays = NonNullable<ReturnType<typeof sceneRaysOf>>
type Surfaces = NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>
type Reflection = NonNullable<WebgpuPagesRuntime['gpu']['reflection']>

/** The passes over the pixels, each with a group of its own (two: the sets they read take turns), and their groups' labels. */
type PixelPass = 'upsample' | 'accumulate' | 'bilateral'
const PIXEL_LABELS: Readonly<Record<PixelPass, string>> = {
  upsample: 'Trillion3D reservoir pixels upsample',
  accumulate: 'Trillion3D reservoir pixels accumulate',
  bilateral: 'Trillion3D reservoir pixels bilateral',
}

/** The groups of the chain a view keeps, made anew with its resources. */
const newGroups = () => ({
  trace: createCachedGroup(),
  resample: createCachedGroup(),
  upsample: createCachedGroup(2),
  accumulate: createCachedGroup(2),
  bilateral: createCachedGroup(2),
})

/** What the image reads, its kernels compiled and its resources made (`gatherReady`), and what its slots plan (`planSlots`): written over at each
 *  image, nothing made. */
interface Ready {
  values: ReservoirValues
  surfaces: Surfaces
  reflection: Reflection
  reflectionGroup: GPUBindGroup
  rays: SceneRays
  noise: GPUTextureView
  light: LightAtlasFormat
  resample: ReturnType<typeof resampleKernel>
  pixels: ReturnType<typeof imageKernel>
  trace: ReturnType<typeof traceKernel>
  resources: ReservoirResources
  validates: boolean
  temporal: boolean
  historyOk: boolean
  /** The spatial passes the settings run. */
  spatialPasses: number
  accumulates: boolean
  currentLight: LightSet
  previousLight: LightSet
  /** The pre-exposure of the image. */
  pre: number
}

/** What the chain's groups bind besides their kernel's own: the slots' parameters, the blue noise, the two pools and the image's normals,
 *  its vectors where they reach the last image, the imprints' hit the rays read, the scene trace's tables, and the light sets of the pass
 *  over the pixels being bound. Written over at each image; the resources each group names (`*Deps`) and the entries it is made from
 *  are kept, the entries read only when a group is made again. */
interface Binds {
  resources: ReservoirResources
  noise: GPUTextureView
  normals: GPUTextureView
  vectors: GPUTextureView
  readonly reads: SurfaceHitReads
  rays: SceneRays
  pixelReads: LightSet
  pixelWrites: LightSet
  previousLight: LightSet
  currentLight: LightSet
  readonly traceDeps: unknown[]
  readonly resampleDeps: unknown[]
  readonly pixelDeps: unknown[]
  readonly traceEntries: () => GPUBindGroupEntry[]
  readonly resampleEntries: () => GPUBindGroupEntry[]
  readonly pixelEntries: () => GPUBindGroupEntry[]
}

/** What the gather holds of a view between images. */
export interface Held {
  resources?: ReservoirResources
  /** The image's size and the reduction asked the resources were made for (the reduction made may be larger): -1 where none is. */
  width: number
  height: number
  factor: number
  /** The image number the last reservoirs and accumulation were made at, and the parity of the set they were written to. */
  lastImage: number
  /** The image the last reservoirs, then the last accumulated light, were written at (a pass switched off leaves its history behind). */
  temporalImage: number
  accumulateImage: number
  /** Whether the reset of the temporal resampling was on at the last image, and one is still to be done. */
  resetAsked: boolean
  resetPending: boolean
  turn: 0 | 1
  idle: number
  /** The inverse of the view-projection the last lit image was drawn with, rewritten each image. */
  readonly inverse: Float64Array
  readonly params: ReturnType<typeof createParamBlock>
  groups: ReturnType<typeof newGroups>
  sceneBinder?: ReturnType<typeof sceneTraceGroupBinder>
  readonly ready: Ready
  readonly binds: Binds
  /** The groups the rays, the resampling and a pass over the pixels dispatch with, written over at each image. */
  readonly traceGroups: GPUBindGroup[]
  readonly resampleGroups: GPUBindGroup[]
  readonly pixelGroups: GPUBindGroup[]
  /** What the gather hands the lighting's words (`writeIndirectWords`), written over at each image. */
  readonly words: IndirectSource
}

/** The resampled gather's resources of a view let go with it (retired by `dispose`), counted in the view's bytes. */
const held = viewState<Held>(
  (state) => state.resources?.dispose(),
  (state) => state.resources?.bytes ?? 0,
)

/** The binds of a view, its closures made once: they read the record as it stands when a group is made. */
function newBinds(): Binds {
  const binds: Binds = {
    resources: undefined!,
    noise: undefined!,
    normals: undefined!,
    vectors: undefined!,
    reads: {} as SurfaceHitReads,
    rays: undefined!,
    pixelReads: undefined!,
    pixelWrites: undefined!,
    previousLight: undefined!,
    currentLight: undefined!,
    traceDeps: [],
    resampleDeps: [],
    pixelDeps: [],
    traceEntries: () => [
      ...sharedEntries(binds),
      ...dagReadGroupEntries(binds.rays.views),
      ...surfaceHitImprintsEntries(TRACE_TRACED_HIT, binds.reads.hit),
    ],
    resampleEntries: () => [
      ...sharedEntries(binds),
      { binding: B.vectors, resource: binds.vectors },
    ],
    pixelEntries: () => [
      ...sharedEntries(binds),
      { binding: B.vectors, resource: binds.vectors },
      ...lightEntries(B.lightIn, B.restIn, binds.pixelReads),
      ...lightEntries(B.historyLight, B.historyRest, binds.previousLight, B.historyFrames),
      ...lightEntries(
        B.lightOut,
        B.restOut,
        binds.pixelWrites,
        B.framesOut,
        binds.currentLight.frames,
      ),
    ],
  }
  return binds
}

/** The number of a history no image wrote: -2, which no frame follows (`followsLast`) — not
 *  `NEVER_SEEN`, -1, the frame before a new view's first, its 0. */
const NONE_WRITTEN = -2

/** @internal The gather's state of the view `rt` draws, made at its first ask. */
export const heldOf = (rt: Pick<WebgpuPagesRuntime, 'gpu'>): Held => {
  let state = held.get(rt.gpu)
  if (!state) {
    state = {
      width: -1,
      height: -1,
      factor: -1,
      lastImage: NONE_WRITTEN,
      temporalImage: NONE_WRITTEN,
      accumulateImage: NONE_WRITTEN,
      resetAsked: false,
      resetPending: false,
      turn: 0,
      idle: 0,
      inverse: new Float64Array(16),
      params: createParamBlock(),
      groups: newGroups(),
      ready: {} as Ready,
      binds: newBinds(),
      traceGroups: [],
      resampleGroups: [],
      pixelGroups: [],
      words: {
        light: undefined!,
        rough: undefined!,
        open: undefined!,
        reduction: 1,
        alphaAnswers: true,
        openTexture: false,
        openReduction: 0,
        openBent: false,
        preExposure: 1,
        appliesOcclusion: false,
      },
    }
    held.set(rt.gpu, state)
  }
  return state
}

/** Writes the limits of the reuse over space, of the upsampling, of the accumulation and of the blurs in the first rays' slot (`writeCommon`),
 *  `rw` the reduced image's width. */
function writeFilters(floats: Float32Array, values: ReservoirValues, rw: number) {
  const slot = PARAM_SLOT.rays
  let at = wordOf(slot, 'spatial')
  floats[at] = values.resampledGatherSpatialResamplingKernelRadius * rw
  floats[at + 1] = values.resampledGatherSpatialResamplingOcclusionScreenTraceDistance
  floats[at + 2] = values.resampledGatherSpatialResamplingNumSamples
  floats[at + 3] = 0
  at = wordOf(slot, 'upsample')
  floats[at] = UPSAMPLE_METHODS.indexOf(values.resampledGatherUpsampleMethod)
  floats[at + 1] = values.resampledGatherUpsampleKernelSize
  floats[at + 2] = values.resampledGatherUpsampleNumSamples
  // The passthrough computes no variance of its own: only the disocclusions the accumulation finds are blurred.
  floats[at + 3] = values.resampledGatherBilateralFilter ? 1 : 0
  const speed = 1 / Math.sqrt(clamp(values.viewProbeUpdateSpeed, 0.5, 8))
  at = wordOf(slot, 'accumulate')
  floats[at] = Math.max(1, Math.round(values.resampledGatherTemporalMaxFramesAccumulated * speed))
  floats[at + 1] = values.resampledGatherTemporalDistanceThreshold
  floats[at + 2] = 0
  floats[at + 3] = 0
  at = wordOf(slot, 'bilateral')
  floats[at] = values.resampledGatherBilateralFilterSpatialKernelRadius
  floats[at + 1] = values.resampledGatherBilateralFilterNumSamples
  floats[at + 2] = values.resampledGatherBilateralFilterDepthWeightScale
  floats[at + 3] = values.resampledGatherBilateralFilterNormalAngleThresholdScale
  at = wordOf(slot, 'strong')
  floats[at] = values.resampledGatherBilateralFilterStrongBlurVarianceThreshold
  floats[at + 1] = 0
  floats[at + 2] = 0
  floats[at + 3] = 0
}

/**
 * Writes the fields every dispatch's slot shares in the slot of the first rays, the one every image dispatches, which the other slots the
 * image dispatches copy (`copyCommon`): the reservoir view, the image, the exposure, the limits, the imprints' sampling, the sky light that leaks;
 * the fields a pass owns left neutral, each pass's written after (`planSlots`). `frame` is the number the reservoirs of this image are placed
 * with, `last` the one of the last image, `pre` and `previous` the pre-exposure of this image and of the last. By index: nothing made.
 */
function writeCommon(
  state: Held,
  resources: ReservoirResources,
  values: ReservoirValues,
  frame: number,
  last: number,
  pre: number,
  previous: number,
  rays: SceneRays,
) {
  const { floats, words } = state.params
  const slot = PARAM_SLOT.rays
  const rw = resources.reduced[0]
  const maxTrace = values.viewProbeMaxTraceDistance
  const leakDistance = Math.min(values.viewProbeFullSkylightLeakingDistance, maxTrace)
  let at = wordOf(slot, 'size')
  words[at] = rw
  words[at + 1] = resources.reduced[1]
  words[at + 2] = resources.factor
  words[at + 3] = frame
  at = wordOf(slot, 'image')
  words[at] = resources.size[0]
  words[at + 1] = resources.size[1]
  words[at + 2] = last
  words[at + 3] = 0
  at = wordOf(slot, 'sets')
  words.fill(0, at, at + 4)
  at = wordOf(slot, 'exposure')
  floats[at] = pre
  floats[at + 1] = exposureChange(pre, previous)
  floats[at + 2] = values.resampledGatherMaxRayIntensity
  floats[at + 3] = maxTrace
  at = wordOf(slot, 'threshold')
  floats[at] = values.resampledGatherResamplingDepthErrorThreshold
  floats[at + 1] = Math.cos(values.resampledGatherResamplingAngleThreshold * DEG2RAD)
  floats[at + 2] = 0
  floats[at + 3] = 0
  writeFilters(floats, values, rw)
  at = wordOf(slot, 'trace')
  floats[at] = rays.depthBias
  floats[at + 1] = rays.minHitDistance
  floats[at + 2] = rays.selfIntersections
  floats[at + 3] = 0
  at = wordOf(slot, 'leak')
  floats[at] = values.viewProbeSkylightLeakingRoughness
  floats[at + 1] = 1 / Math.max(leakDistance, 1e-6)
  floats[at + 2] = 0
  floats[at + 3] = 0
  floats.set(state.inverse, wordOf(slot, 'previousInverse'))
}

/** The shared fields of the slot `slot` copied from the first rays' (`writeCommon`), before the pass's own are written. */
function copyCommon(state: Held, slot: number) {
  const from = PARAM_SLOT.rays * SLOT_WORDS
  state.params.words.copyWithin(slot * SLOT_WORDS, from, from + SLOT_WORDS)
}

/** The sets the slot `slot` reads (`read`), writes (`write`) and keeps of the last image (`last`). */
function writeSets(state: Held, slot: number, read: number, write: number, last: number) {
  const { words } = state.params
  const at = wordOf(slot, 'sets')
  words[at] = read
  words[at + 1] = write
  words[at + 2] = last
  words[at + 3] = 0
}

/** The dynamic offset of group 0, written at each dispatch: no list made for it. */
const SLOT_OFFSET = new Uint32Array(1)

/** A dispatch over `x` by `y` workgroups of `pipeline` in `pass`, group 0 read at the parameter slot `slot`, then the reflection group and, where it has one, the scene trace's. */
function dispatch(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  groups: readonly GPUBindGroup[],
  slot: number,
  size: readonly [number, number],
) {
  pass.setPipeline(pipeline)
  SLOT_OFFSET[0] = slot * PARAM_SLOT_BYTES
  pass.setBindGroup(0, groups[0]!, SLOT_OFFSET, 0, 1)
  for (let at = 1; at < groups.length; at++) pass.setBindGroup(at, groups[at]!)
  pass.dispatchWorkgroups(ceilDiv(size[0], 8), ceilDiv(size[1], 8))
}

/** The kernel the reservoirs' rays are cast with, over the graph programs `hold` holds (`MaskHold.use`) for a surface atlas
 *  stored in `light`: the gather's, and the one asked ahead of it (`askResampledGather`). */
const traceOf = (hold: MaskHold, device: GPUDevice, light: LightAtlasFormat) =>
  hold.use('resampled gather', light, traceMaker(device, light), isStarted, isPending)?.kernel

/** Whether a kernel compiled off the frame has answered: compiled, or refused (no compile of its own in flight). */
const answered = (kernel: { readonly ready: boolean; readonly pending: boolean }) =>
  kernel.ready || !kernel.pending

/**
 * The reservoirs' kernels asked of `device` ahead of the image that gathers by them — the session waking for the bounce's code
 * (`askGatherAhead`) —, encoding nothing: the resampling's, the pixels' and the rays' over the graph programs the surface atlas's
 * lighting holds (`maskHold`, which the scene trace the rays are cast through serves), where it is made. Whether they all
 * answered: compiled, or refused.
 */
export function askResampledGather(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const resample = resampleKernel(device)
  const pixels = imageKernel(device)
  const hold = rt.surfaceAtlas?.lighting?.maskHold
  const trace = hold && traceOf(hold, device, surfaceAtlasLightOf(rt, device))
  return answered(resample) && answered(pixels) && (!trace || answered(trace))
}

/** The largest reduction the resources are made at where the pools pass the device's limits. */
const MAX_FACTOR = 8

/** @internal The resources at the size of the image and the reduction asked: the held ones, else made — at a larger reduction where the
 *  pools pass the device's limits, none past `MAX_FACTOR` —, admitted by the device's budget, the held ones' bytes credited
 *  (`ledgerAdmitted`): none where it refuses them, the pixels then take the sky light's irradiance. The history starts over when they are
 *  made. */
export function reservoirResourcesOf(
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
  device: GPUDevice,
  state: Held,
  factor: number,
) {
  const size = rt.gpu.targetSize
  const width = size[0],
    height = size[1]
  if (state.width === width && state.height === height && state.factor === factor)
    return state.resources
  state.width = width
  state.height = height
  state.factor = factor
  // The reduction goes up until the pools fit the device's largest storage buffer.
  let reduction = factor
  while (reduction <= MAX_FACTOR && !reservoirPoolsFit(device, width, height, reduction))
    reduction++
  if (reduction > MAX_FACTOR) {
    state.resources?.dispose()
    state.resources = undefined
  } else
    state.resources = ledgerAdmitted(device, {
      held: state.resources,
      asked: reservoirBytes(width, height, reduction),
      what: 'the resampled gather',
      make: () => createReservoirResources(device, [width, height], reduction),
    }).value
  state.lastImage = NONE_WRITTEN
  state.groups = newGroups()
  return state.resources
}

/** The entries every group of the chain binds: the slots' parameters, the blue noise, the two pools and the image's normals. Made only
 *  when a group is made again. */
const sharedEntries = ({ resources, noise, normals }: Binds): GPUBindGroupEntry[] => [
  { binding: B.params, resource: { buffer: resources.params, size: PARAM_SLOT_BYTES } },
  { binding: B.blue, resource: noise },
  { binding: B.poolA, resource: { buffer: resources.pools[0] } },
  { binding: B.poolB, resource: { buffer: resources.pools[1] } },
  { binding: B.normals, resource: normals },
]

/** The entries that bind a light set's colour at `light` and rough specular at `rest` and, where `framesAt` is given, its frames (`frames`, else the set's own) there. */
const lightEntries = (
  light: number,
  rest: number,
  from: LightSet,
  framesAt?: number,
  frames = from.frames,
): GPUBindGroupEntry[] => [
  { binding: light, resource: from.light },
  { binding: rest, resource: from.rest },
  ...(framesAt !== undefined && frames ? [{ binding: framesAt, resource: frames }] : []),
]

/**
 * THE RESAMPLED GATHER OF THE PIXELS' INDIRECT LIGHT (`finalGatherAlgorithm` 'reservoirs'): the last image's reservoirs validated every N images (their rays traced again),
 * the first rays — one for each texel of the reservoir view, a uniform direction of the hemisphere, traced through the scene's triangles and lit by the imprints the hit meets —, the temporal resampling (or,
 * without history, a cleared history), the spatial passes, the upsampling and integration to the pixels, the temporal accumulation, the bilateral filter, then the one write of the lighting's words
 * (`writeIndirectWords`). Nothing while a kernel compiles or the frame lacks the scene trace of the image, the imprints, the surfaces or the vectors' reach: the lighting then takes the sky light's irradiance. Nothing either, the
 * gather idle, where the bounce does not light the image (`bounceLitImage`): the image of `bounce: false` is the sky light's. An image allocates nothing: what it reads, plans and binds is written over in
 * records the view keeps.
 */
export function encodeResampledGather(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  if (!bounceLitImage(rt)) return idleResampledGather(rt)
  const state = heldOf(rt)
  state.idle = 0
  if (!gatherReady(rt, device, state)) return
  const r = state.ready
  const { resources } = r
  const pre = preExposureOf(rt)
  r.pre = pre.now
  const reach = vectorsReach(r.reflection.lit.held, r.reflection.frame.image ?? NEVER_SEEN)
  const continues = beginGatherImage(rt, state, reach)
  const image = rt.run.viewFrames
  fillImageParams(state, r.values, r.rays, r.reflection.lit.held.viewProjection, image, pre)
  planSlots(state, r.values, image, continues, rt.bounce.historyLost)
  device.queue.writeBuffer(resources.params, 0, state.params.bytes)
  // The textures of light: the history of the last image is read, this image's written (the sets alternate, so a group is kept for each); a pass binds the ones it does not use all the same, clear of the ones it writes.
  r.previousLight = resources.history[state.turn]
  r.currentLight = resources.history[1 - state.turn]
  bindGroups(rt, device, state, reach)
  finish(rt, device, encoder, state)
}

/** @internal Numbers the image the gather begins among the view's own frames (`run.viewFrames`): an image another view drew between two of
 *  its own is none of them, and leaves its histories whole. Whether it continues the history of the image before, the vectors reaching
 *  it (`reach`). */
export function beginGatherImage(rt: Pick<WebgpuPagesRuntime, 'run'>, state: Held, reach: boolean) {
  return followsLast(state.lastImage, rt.run.viewFrames) && reach
}

/** @internal The image gathered: its number kept as the histories' — the reservoirs' where it resampled them, the light's where it
 *  accumulated it. */
export function endGatherImage(rt: Pick<WebgpuPagesRuntime, 'run'>, state: Held) {
  const image = rt.run.viewFrames,
    { ready } = state
  state.lastImage = image
  if (ready.temporal) state.temporalImage = image
  if (ready.accumulates) state.accumulateImage = image
}

/** What the gather reads this image, its kernels compiled and its resources made at the image's size, written in the view's record
 *  (`Held.ready`): whether it has all of it — none while a kernel compiles or the frame lacks the scene trace of the image, the imprints,
 *  the surfaces or the blue noise. */
function gatherReady(rt: WebgpuPagesRuntime, device: GPUDevice, state: Held) {
  const values = viewProbeSettingsOf(rt).values
  const { surfaces } = rt.gpu
  const reflection = rt.gpu.reflection
  const reflectionGroup = reflectionGroupOf(rt)
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  const noise = blueNoiseNow(device)
  const light = surfaceAtlasLightOf(rt, device)
  // The kernels that do not depend on the scene trace compile from the first image, whatever the guard below holds back.
  const resample = resampleKernel(device)
  const pixels = imageKernel(device)
  if (!surfaces || !reflection || !reflectionGroup || !rays || !noise) return false
  const trace = traceOf(rays.sceneTrace.maskHold, device, light)
  // Started, no image held, the first one included (#1677), each whatever the others answer: their landing draws the view again,
  // a page's read waits for them.
  const resampled = resample.started(rt.run.gate),
    lit = pixels.started(rt.run.gate)
  if (!trace?.ready || !resampled || !lit) return false
  const resources = reservoirResourcesOf(rt, device, state, values.resampledGatherDownsampleFactor)
  if (!resources) return false
  const r = state.ready
  r.values = values
  r.surfaces = surfaces
  r.reflection = reflection
  r.reflectionGroup = reflectionGroup
  r.rays = rays
  r.noise = noise.view
  r.light = light
  r.resample = resample
  r.pixels = pixels
  r.trace = trace
  r.resources = resources
  return true
}

/** @internal The image's own words of the slots: the number its reservoirs are placed with and the last image's — the fixed jitter index where the
 *  settings fix one —, the pre-exposure now and before, the inverse of the view and projection the last lit image was drawn with
 *  (`viewProjection`), and the rays' depth bias, shortest hit and self intersections (`writeCommon`). */
export function fillImageParams(
  state: Held,
  values: ReservoirValues,
  rays: SceneRays,
  viewProjection: Parameters<typeof invertMatrix4>[1],
  image: number,
  pre: ReturnType<typeof preExposureOf>,
) {
  const fixed = values.resampledGatherFixedJitterIndex
  const frame = fixed >= 0 ? fixed : image
  const last = fixed >= 0 ? fixed : image - 1
  if (!invertMatrix4(state.inverse, viewProjection)) state.inverse.fill(0)
  writeCommon(state, state.ready.resources, values, frame, last, pre.now, pre.previous, rays)
}

/** @internal The slots of the dispatches the image runs, each the shared fields copied (`copyCommon`) then its own written: the sets each pass reads and
 *  writes, the temporal resampling's history — kept where the last image gathered and no reset is asked — and the passes it validates, the
 *  spatial passes, and whether the accumulation reads its history (`historyLost`, a great change of the lighting, drops it). What the
 *  dispatches run, in the view's record (`Held.ready`). */
export function planSlots(
  state: Held,
  values: ReservoirValues,
  image: number,
  continues: boolean,
  historyLost: boolean,
) {
  const r = state.ready
  const temporal = values.resampledGatherTemporalResampling
  const historyOk = temporalHistoryOk(state, values, image, continues, temporal)
  const currentSet = RESERVOIR_SET.history[1 - state.turn]
  const validates = planTemporal(state, values, image, temporal, historyOk)
  const passes = values.resampledGatherSpatialResampling
    ? values.resampledGatherSpatialResamplingNumPasses
    : 0
  const final = planSpatial(state, temporal && historyOk ? currentSet : RESERVOIR_SET.rays, passes)
  copyCommon(state, PARAM_SLOT.upsample)
  writeSets(state, PARAM_SLOT.upsample, final, 0, 0)
  const accumulates = values.resampledGatherTemporal
  if (accumulates) planAccumulate(state, values, image, continues, historyLost)
  if (values.resampledGatherBilateralFilter) copyCommon(state, PARAM_SLOT.bilateral)
  // The first rays' own fields last: their slot is the one the others copied.
  writeSets(state, PARAM_SLOT.rays, 0, RESERVOIR_SET.rays, 0)
  r.validates = validates
  r.temporal = temporal
  r.historyOk = historyOk
  r.spatialPasses = passes
  r.accumulates = accumulates
}

/** Whether the temporal resampling keeps the last image's history: the view goes on from the image it gathered and no reset waits. A reset is
 *  asked on the setting's rising edge and made by the first temporal resampling that runs, the clearing of its history. */
function temporalHistoryOk(
  state: Held,
  values: ReservoirValues,
  image: number,
  continues: boolean,
  temporal: boolean,
) {
  const resetAsked = values.resampledGatherTemporalResamplingResetHistory
  if (resetAsked && !state.resetAsked) state.resetPending = true
  state.resetAsked = resetAsked
  const historyOk = continues && followsLast(state.temporalImage, image) && !state.resetPending
  // The clearing of the history is the reset made.
  if (temporal) state.resetPending = false
  return historyOk
}

/** The slots of the temporal resampling and of the validation of its reservoirs, the history it reads and the one it writes swapped each image;
 *  whether the validation runs, every so many images where a history is kept. */
function planTemporal(
  state: Held,
  values: ReservoirValues,
  image: number,
  temporal: boolean,
  historyOk: boolean,
) {
  const { words, floats } = state.params
  const history = RESERVOIR_SET.history
  const previousSet = history[state.turn]
  const currentSet = history[1 - state.turn]
  const validates =
    temporal &&
    historyOk &&
    values.resampledGatherValidateTemporalReservoirsEveryNFrames > 0 &&
    image % values.resampledGatherValidateTemporalReservoirsEveryNFrames === 0
  if (validates) {
    copyCommon(state, PARAM_SLOT.validate)
    writeSets(state, PARAM_SLOT.validate, 0, 0, previousSet)
    floats[wordOf(PARAM_SLOT.validate, 'trace') + 3] = 1
  }
  if (temporal) {
    copyCommon(state, PARAM_SLOT.temporal)
    writeSets(state, PARAM_SLOT.temporal, RESERVOIR_SET.rays, currentSet, previousSet)
    words[wordOf(PARAM_SLOT.temporal, 'image') + 3] = 1
  }
  return validates
}

/** The slots of the spatial passes the settings run, each reading the set the one before wrote, the first `first` — the temporal resampling's
 *  where it kept a history —; the set the last one wrote, the one the upsampling reads. */
function planSpatial(state: Held, first: number, passes: number) {
  const { floats } = state.params
  let final = first
  for (let pass = 0; pass < passes; pass++) {
    const slot = PARAM_SLOT.spatial + pass
    const out = final === RESERVOIR_SET.rays ? RESERVOIR_SET.spatial : RESERVOIR_SET.rays
    copyCommon(state, slot)
    writeSets(state, slot, final, out, 0)
    floats[wordOf(slot, 'spatial') + 3] = pass
    final = out
  }
  return final
}

/** The accumulation's slot: whether it reads its history — kept where the last image accumulated, no clearing is asked and the lighting did
 *  not change greatly (`historyLost`). */
function planAccumulate(
  state: Held,
  values: ReservoirValues,
  image: number,
  continues: boolean,
  historyLost: boolean,
) {
  const accumulateHistory =
    continues &&
    followsLast(state.accumulateImage, image) &&
    !values.resampledGatherClearHistoryEveryFrame &&
    !historyLost
  copyCommon(state, PARAM_SLOT.accumulate)
  state.params.words[wordOf(PARAM_SLOT.accumulate, 'image') + 3] = accumulateHistory ? 1 : 0
}

/** The groups the chain dispatches with this image (`Held.traceGroups`, `resampleGroups`), what they bind written in the view's record
 *  (`Held.binds`): each made again only where a resource it names moved. */
function bindGroups(rt: WebgpuPagesRuntime, device: GPUDevice, state: Held, reach: boolean) {
  const r = state.ready
  const b = state.binds
  const frames = r.surfaces.views()
  b.resources = r.resources
  b.noise = r.noise
  b.normals = frames[NORMALS_VIEW]!
  b.vectors = (reach && viewProbeVectors(rt)) || r.reflection.noVectors
  b.rays = r.rays
  const hit = surfaceHitReads(rt, device, b.reads, r.light).hit
  b.previousLight = r.previousLight
  b.currentLight = r.currentLight
  const trace = b.traceDeps
  trace[0] = b.resources
  trace[1] = b.noise
  trace[2] = b.normals
  let n = dagReadResourcesAt(r.rays.views, trace, 3)
  trace[n++] = hit.tables
  trace[n++] = hit.depth
  trace[n++] = hit.final
  trace[n] = hit.instances
  state.sceneBinder ??= sceneTraceGroupBinder(device)
  const traceGroups = state.traceGroups
  traceGroups[0] = state.groups.trace(
    device,
    r.trace.layouts[0]!,
    trace,
    b.traceEntries,
    'Trillion3D reservoir rays',
  )
  traceGroups[1] = r.reflectionGroup
  traceGroups[2] = state.sceneBinder(
    r.trace.layouts[TRACE_TRACED_SCENE.group]!,
    r.rays.sceneTrace,
    TRACE_TRACED_SCENE.first,
  )
  const resample = b.resampleDeps
  resample[0] = b.resources
  resample[1] = b.noise
  resample[2] = b.normals
  resample[3] = b.vectors
  state.resampleGroups[0] = state.groups.resample(
    device,
    r.resample.layouts[0]!,
    resample,
    b.resampleEntries,
    'Trillion3D reservoir resampling',
  )
  state.resampleGroups[1] = r.reflectionGroup
}

/** The groups of the pass over the pixels `name`, which reads `reads` and writes `writes`, the last image's light and this image's bound
 *  all the same, in the view's pair (`Held.pixelGroups`). */
function pixelGroups(
  device: GPUDevice,
  state: Held,
  name: PixelPass,
  reads: LightSet,
  writes: LightSet,
) {
  const r = state.ready
  const b = state.binds
  b.pixelReads = reads
  b.pixelWrites = writes
  const deps = b.pixelDeps
  deps[0] = b.resources
  deps[1] = b.noise
  deps[2] = b.normals
  deps[3] = b.vectors
  deps[4] = reads
  deps[5] = writes
  deps[6] = b.previousLight
  deps[7] = b.currentLight
  const pair = state.pixelGroups
  pair[0] = state.groups[name](
    device,
    r.pixels.layouts[0]!,
    deps,
    b.pixelEntries,
    PIXEL_LABELS[name],
  )
  pair[1] = r.reflectionGroup
  return pair
}

/** The dispatches of the chain the view's record plans (`Held.ready`), then the lighting's words from the light it ends with. */
function finish(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: Held,
) {
  const r = state.ready
  const pass = encoder.beginComputePass({ label: 'Trillion3D resampled gather' })
  const result = dispatchChain(device, pass, state)
  pass.end()
  endGatherImage(rt, state)
  state.turn = (1 - state.turn) as 0 | 1
  // The near occlusion the spatial filtering lacks (`resampledGatherNearOcclusion`), which the lighting then applies to the light; none where the pass searches none.
  const occlusion = encodeReservoirOcclusion(rt, encoder)
  const words = state.words
  words.light = result.light
  words.rough = result.rest
  words.open = occlusion?.view ?? result.light
  words.openTexture = !!occlusion
  words.openReduction = occlusion?.reduction ?? 0
  words.openBent = occlusion?.bent ?? false
  // The light is traced under the image's pre-exposure (`rs.exposure.x`).
  words.preExposure = r.pre
  words.appliesOcclusion = !!occlusion
  writeIndirectWords(rt, device, encoder, words)
}

/** @internal The dispatches of the chain the view's record plans (`Held.ready`) in `pass`, the groups of the passes over the pixels made
 *  again where what they bind moved (`pixelGroups`): the light set it ends with. Allocation-free (`resampledGatherAlloc.test.ts`). */
export function dispatchChain(device: GPUDevice, pass: GPUComputePassEncoder, state: Held) {
  const r = state.ready
  const { resources } = r
  if (r.validates)
    dispatch(
      pass,
      r.trace.pipeline(RESERVOIR_TRACE_ENTRY),
      state.traceGroups,
      PARAM_SLOT.validate,
      resources.reduced,
    )
  dispatch(
    pass,
    r.trace.pipeline(RESERVOIR_TRACE_ENTRY),
    state.traceGroups,
    PARAM_SLOT.rays,
    resources.reduced,
  )
  if (r.temporal) {
    const entry = r.historyOk ? RESAMPLE_ENTRIES.temporal : RESAMPLE_ENTRIES.clear
    dispatch(
      pass,
      r.resample.pipeline(entry),
      state.resampleGroups,
      PARAM_SLOT.temporal,
      resources.reduced,
    )
  }
  for (let at = 0; at < r.spatialPasses; at++)
    dispatch(
      pass,
      r.resample.pipeline(RESAMPLE_ENTRIES.spatial),
      state.resampleGroups,
      PARAM_SLOT.spatial + at,
      resources.reduced,
    )
  const size = resources.size
  let result: LightSet = resources.upsampled
  // The upsampling reads no light: it binds the last image's, clear of the textures it writes.
  dispatch(
    pass,
    r.pixels.pipeline(IMAGE_ENTRIES.upsample),
    pixelGroups(device, state, 'upsample', r.previousLight, resources.upsampled),
    PARAM_SLOT.upsample,
    size,
  )
  if (r.accumulates) {
    dispatch(
      pass,
      r.pixels.pipeline(IMAGE_ENTRIES.accumulate),
      pixelGroups(device, state, 'accumulate', resources.upsampled, r.currentLight),
      PARAM_SLOT.accumulate,
      size,
    )
    result = r.currentLight
  }
  if (r.values.resampledGatherBilateralFilter) {
    dispatch(
      pass,
      r.pixels.pipeline(IMAGE_ENTRIES.bilateral),
      pixelGroups(device, state, 'bilateral', result, resources.filtered),
      PARAM_SLOT.bilateral,
      size,
    )
    result = resources.filtered
  }
  return result
}

/** The gather's state of the view of `gpu` let go — its resources retired (`ReservoirResources.dispose`) —, the bounce module's
 *  stop (`releaseBounce`): the next image that gathers makes it anew. Whether the view held resources: a state whose resources an idle
 *  gather already gave back (`idleResampledGather`) changes no image. */
export function releaseResampledGather(gpu: { viewKey?: object }) {
  const resources = !!held.get(gpu)?.resources
  held.release(gpu)
  return resources
}

/** An image whose pixels the reservoirs did not gather: the gather's resources are given back after `KEEP_IMAGES` of them. */
export function idleResampledGather(rt: WebgpuPagesRuntime) {
  const state = held.get(rt.gpu)
  if (!state?.resources || ++state.idle < KEEP_IMAGES) return
  state.resources.dispose()
  state.resources = undefined
  state.width = state.height = state.factor = -1
}
