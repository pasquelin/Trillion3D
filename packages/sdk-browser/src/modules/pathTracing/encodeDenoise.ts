import { ledgerAdmitted, ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import { DN_FLAG_HAS_VARIANCE, DN_SPATIAL_PASSES } from './denoiseSpatialWgsl.ts'
import { DN_FLAG_RANKED, DN_FLAG_SINGLE_CHANNEL } from './denoisePrepassWgsl.ts'
import {
  DenoiseGpu,
  denoiseBytes,
  denoiseKey,
  type DenoiseMotion,
  type DenoiseNeeds,
} from './denoiseGpu.ts'
import { estimateMotion, fillPyramid, type MotionContext } from './denoiseMotion.ts'
import {
  blendingFactors,
  keepsFeatureHistory,
  sourceIsFusion,
  wantsVarianceMap,
  wantsVarianceTexture,
} from './denoiseParams.ts'
import { DenoisePasses } from './denoisePasses.ts'
import type { DenoisePipelines } from './denoisePipelines.ts'
import type { PathTracingFrame, PathTracingSettings } from './framePlan.ts'
import type { PathTracingGpu } from './gpuState.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** What the denoiser holds of a view between images: its resources, which of the two variance maps is worked on and which holds the last finished run, and which image is the last denoised. */
export interface DenoiseState {
  gpu?: DenoiseGpu
  bytes: number
  refused?: { key: string; room: number }
  working?: 0 | 1
  finished?: 0 | 1
  /** The index of the last denoised image in `DenoiseGpu.frames`, none before the first. */
  last?: number
  /** The dispatches of the denoiser, kept from image to image (`DenoisePasses.reset`). */
  passes?: DenoisePasses
  /** What the last image's denoiser did and what its views draw, rewritten by each (`encodeDenoise`): the view's own, read when its
   *  lit image is drawn, after any other view's image was encoded. */
  readonly views: { motion: GPUTextureView; history: GPUTextureView }
  readonly outcome: {
    denoised: boolean
    views: DenoiseViews | undefined
    shown: GPUTexture | undefined
  }
}

export const newDenoiseState = (): DenoiseState => ({
  bytes: 0,
  views: {
    motion: undefined as unknown as GPUTextureView,
    history: undefined as unknown as GPUTextureView,
  },
  outcome: { denoised: false, views: undefined, shown: undefined },
})

/** The history of the denoiser forgotten: the next denoised image has no earlier one (a restart, a new size). */
export function forgetDenoiseHistory(state: DenoiseState) {
  state.last = undefined
  state.finished = undefined
}

/** The resources the settings ask of the denoiser. */
export const denoiseNeedsOf = (settings: PathTracingSettings): DenoiseNeeds => ({
  temporal: settings.pathTracingHistoryDenoise,
  feature: keepsFeatureHistory(settings),
  fusion:
    settings.pathTracingHistoryDenoise && sourceIsFusion(settings.pathTracingHistoryDenoiseInput),
  patches: settings.pathTracingHistoryDenoise ? settings.pathTracingHistoryDenoiseWindowCount : 1,
})

/** Lets the denoiser's resources go, and its dispatches with what they bound. */
export function releaseDenoise(state: DenoiseState) {
  state.gpu?.destroy()
  state.gpu = undefined
  state.passes = undefined
  state.bytes = 0
  forgetDenoiseHistory(state)
}

/** The denoiser's resources for a view of `size` and these needs: the ones held where they fit, else made again (the history lost) within the device's budget; none where the budget refuses. */
export function denoiseGpuOf(
  device: GPUDevice,
  state: DenoiseState,
  size: readonly [number, number],
  needs: DenoiseNeeds,
) {
  // Resources of another device were let go with the view's state (`stateOn`): those held are this device's. The needs asked
  // again of the same settings are the same record (`needsOf`): no key is made while neither they nor the size moved.
  const kept = state.gpu
  if (kept && kept.needs === needs && kept.size[0] === size[0] && kept.size[1] === size[1])
    return kept
  const key = denoiseKey(size, needs)
  if (kept?.key === key) {
    kept.needs = needs
    return kept
  }
  if (state.refused?.key === key && state.refused.room === ledgerRoom(device)) return undefined
  // Given back with the image that may still name it (`retireDisposable`), its bytes counted as the new one's room.
  const bytes = state.bytes
  const held = kept && {
    bytes,
    dispose: () => retireDisposable(device, { bytes, dispose: () => kept.destroy() }),
  }
  state.gpu = undefined
  forgetDenoiseHistory(state)
  const asked = denoiseBytes(device, size, needs)
  const admitted = ledgerAdmitted(device, {
    held,
    asked,
    what: 'the path tracer denoiser',
    make: () => new DenoiseGpu(device, [size[0], size[1]], needs),
  })
  if (!admitted.value) {
    state.refused = { key, room: ledgerRoom(device) }
    state.bytes = 0
    return undefined
  }
  state.refused = undefined
  state.gpu = admitted.value
  state.bytes = asked
  return admitted.value
}

/** What the draw of the denoiser's views needs: the motion found and the history it warped. */
export interface DenoiseViews {
  readonly motion: GPUTextureView
  readonly history: GPUTextureView
}

export interface DenoiseImage {
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly pipelines: DenoisePipelines
  readonly gpu: PathTracingGpu
  readonly dgpu: DenoiseGpu
  readonly state: DenoiseState
  readonly settings: PathTracingSettings
  readonly frame: PathTracingFrame
  /** The sample just traced (the index the prepass is at) and the image of the ping-pong that holds the accumulation. */
  readonly iteration: number
  readonly image: 0 | 1
  /** The pre-exposure of the image to the run's: the scale colours are compared at. */
  readonly exposure: number
}

/** What the denoiser did: whether a denoised image was made, and, where the temporal stage ran, what the views draw. */
export interface DenoiseOutcome {
  readonly denoised: boolean
  readonly views: DenoiseViews | undefined
}

function encodePrepass(input: DenoiseImage, passes: DenoisePasses) {
  const { pipelines, dgpu, state, settings, frame, gpu, image, iteration } = input
  if (!wantsVarianceMap(settings)) return undefined
  const images = gpu.images[image]
  const width = dgpu.size[0],
    height = dgpu.size[1]
  let working = state.finished
  if (frame.needsMoreRays) {
    state.working ??= state.finished === 0 ? 1 : 0
    working = state.working
    const single = settings.pathTracingDenoiseKindVarianceType === 1
    passes.params.iteration = iteration
    passes.params.flags =
      (single ? DN_FLAG_SINGLE_CHANNEL : 0) |
      (single && settings.pathTracingDenoiseKindRankedLuminanceVariance ? DN_FLAG_RANKED : 0)
    passes.bind(
      images.radianceView,
      images.albedoView,
      images.normalView,
      dgpu.varianceBindings[working],
    )
    passes.run(pipelines.prepass, width, height)
  }
  if (wantsVarianceTexture(settings) && working !== undefined) {
    passes.params.iteration = Math.min(iteration, frame.maxSamples - 1)
    passes.bind(dgpu.varianceBindings[working], dgpu.varianceView)
    passes.run(pipelines.texture, width, height)
  }
  return working
}

/** The spatial stage: the filter run in `DN_SPATIAL_PASSES` passes, the radiance in, the denoised image `into` (a frame of the
 *  denoiser) out, the scratch between. */
function encodeSpatial(
  input: DenoiseImage,
  passes: DenoisePasses,
  into: number,
  variance: boolean,
) {
  const { pipelines, dgpu, gpu, image, settings } = input
  const images = gpu.images[image]
  const width = dgpu.size[0],
    height = dgpu.size[1]
  const normalView =
    settings.pathTracingDenoiseNormalFrame !== 0 ? gpu.cameraNormalsView : images.normalView
  const flags =
    (variance ? DN_FLAG_HAS_VARIANCE : 0) |
    (settings.pathTracingDenoiseKindVarianceType === 1 ? DN_FLAG_SINGLE_CHANNEL : 0)
  const { scratchView } = dgpu
  const intoView = dgpu.frameViews[into]!
  for (let at = 0; at < DN_SPATIAL_PASSES; at++) {
    passes.params.iteration = at
    passes.params.flags = flags
    passes.bind(
      at === 0 ? images.radianceView : at % 2 === 1 ? scratchView : intoView,
      images.albedoView,
      normalView,
      dgpu.varianceView,
      at % 2 === 0 ? scratchView : intoView,
    )
    passes.run(pipelines.spatial, width, height)
  }
}

/** The views the motion is estimated on: by `...Source`, the last denoised image (the frame `older`) against the new (`newer`), the
 *  normals, the albedo, the raw radiance, or the fusion of the variances; none where they are not held. */
function motionImages(
  input: DenoiseImage,
  passes: DenoisePasses,
  older: number,
  newer: number,
  variance: 0 | 1 | undefined,
): readonly [GPUTextureView, GPUTextureView] | undefined {
  const { dgpu, gpu, image, settings, state, pipelines } = input
  const images = gpu.images[image]
  const { historyViews: history, motion } = dgpu
  const pair = PAIR as [GPUTextureView, GPUTextureView]
  switch (settings.pathTracingHistoryDenoiseInput) {
    case 0:
      pair[0] = dgpu.frameViews[older]!
      pair[1] = dgpu.frameViews[newer]!
      return pair
    case 1:
      if (!history) return undefined
      pair[0] = history.normal
      pair[1] = images.normalView
      return pair
    case 2:
      if (!history) return undefined
      pair[0] = history.albedo
      pair[1] = images.albedoView
      return pair
    case 3:
      if (!history) return undefined
      pair[0] = history.radiance
      pair[1] = images.radianceView
      return pair
    default: {
      const width = dgpu.size[0],
        height = dgpu.size[1]
      const fusedOlder = motion?.views.fusedOlder,
        fusedNewer = motion?.views.fusedNewer
      if (variance === undefined || !fusedOlder || !fusedNewer) return undefined
      passes.bind(
        dgpu.varianceBindings[state.finished ?? variance],
        dgpu.varianceBindings[variance],
        fusedOlder,
        fusedNewer,
      )
      passes.run(pipelines.fusion, width, height)
      pair[0] = fusedOlder
      pair[1] = fusedNewer
      return pair
    }
  }
}

/** The two views the motion is estimated on, written by `motionImages` for the image that reads
 *  them and let go at a session's close. */
const PAIR = frameRecord<[GPUTextureView | undefined, GPUTextureView | undefined]>([
  undefined,
  undefined,
])

/** The temporal stage: the motion from the last denoised image (the frame `older`) to the frame `newer`, then the blend of the warped
 *  history into `newer`, patch by patch, into the frame `final`. */
function encodeTemporal(
  input: DenoiseImage,
  passes: DenoisePasses,
  older: number,
  newer: number,
  final: number,
  variance: 0 | 1 | undefined,
): DenoiseViews | undefined {
  const { dgpu, settings, pipelines } = input
  const motion = dgpu.motion
  if (!motion) return undefined
  const sources = motionImages(input, passes, older, newer, variance)
  if (!sources) return undefined
  const context = contextOf(passes, pipelines, dgpu, motion, settings)
  fillPyramid(context, motion.views.older, sources[0])
  fillPyramid(context, motion.views.newer, sources[1])
  const { kappa, eta, alpha } = blendingFactors(settings, FACTORS)
  const cutoff = Math.max(1, settings.pathTracingHistoryDenoiseColourGapDetail)
  const patchCount = settings.pathTracingHistoryDenoiseWindowCount
  const width = dgpu.size[0],
    height = dgpu.size[1]
  const at = motion.views.offsets[0]!
  const olderView = dgpu.frameViews[older]!
  const newerView = dgpu.frameViews[newer]!
  const rejectView = motion.views.reject
  let from = newerView
  for (let patchId = 0; patchId < patchCount; patchId++) {
    estimateMotion(context, patchId)
    passes.params.cutoff = cutoff
    passes.bind(at, olderView, newerView, rejectView)
    passes.run(pipelines.reject, width, height)
    const last = patchId + 1 === patchCount
    const into = last ? dgpu.frameViews[final]! : motion.views.sums[patchId % 2]!
    const { params } = passes
    params.patchId = patchId
    params.patchCount = patchCount
    params.kappa = kappa
    params.eta = eta
    params.alpha = alpha
    params.cutoff = cutoff
    passes.bind(at, olderView, from, rejectView, newerView, into)
    passes.run(pipelines.resolve, width, height)
    from = into
  }
  const { views } = input.state
  views.motion = at
  views.history = olderView
  return views
}

/** The temporal stage's blending factors, rewritten by each image that runs it. */
const FACTORS = { kappa: 0, eta: 0, alpha: 0 }

/** What the motion estimate of an image runs with, rewritten by each and let go at a session's
 *  close. */
const CONTEXT = frameRecord({} as { -readonly [K in keyof MotionContext]: MotionContext[K] })
function contextOf(
  passes: DenoisePasses,
  pipelines: DenoisePipelines,
  dgpu: DenoiseGpu,
  motion: DenoiseMotion,
  settings: PathTracingSettings,
): MotionContext {
  CONTEXT.passes = passes
  CONTEXT.pipelines = pipelines
  CONTEXT.dgpu = dgpu
  CONTEXT.motion = motion
  CONTEXT.settings = settings
  return CONTEXT
}

/** The first of the three frames below `count` that is neither the last shown nor `taken`, none where none is. */
function freeFrame(last: number | undefined, taken: number, count: number) {
  for (let at = 0; at < 3; at++) if (at !== last && at !== taken && at < count) return at
  return undefined
}

/** The frame the denoiser last showed, none before its first. */
const lastShown = (state: DenoiseState, frames: readonly GPUTexture[]) =>
  state.last === undefined ? undefined : frames[state.last]

/**
 * THE DENOISER OF AN IMAGE, in the order the reference runs it: the prepass keeps each pixel's mean and variance while samples are gathered; when it is time to denoise (`frame.denoise`), the spatial
 * stage filters the radiance (or the radiance is kept as it is), the temporal stage blends the last denoised image, warped by the motion found between the two, into it where one is held, the features of the image
 * are kept for the next, and the variance run is finished. Returns the image the display shows (the last denoised one, none before the first) and what the views draw.
 */
export function encodeDenoise(
  input: DenoiseImage,
): DenoiseOutcome & { shown: GPUTexture | undefined } {
  const { device, encoder, dgpu, state, settings, frame, gpu, image } = input
  const images = gpu.images[image]
  const frames = dgpu.frames
  const { outcome } = state
  if (!frame.stages.includes('denoiserPrepass')) return undenoised(state, frames)
  const target = freeFrame(state.last, -1, frames.length)!
  const final = freeFrame(state.last, target, frames.length)
  const spatial = settings.pathTracingNeighbourDenoise
  if (frame.denoise && !spatial)
    encoder.copyTextureToTexture(images.radianceCopy, dgpu.frameCopies[target]!, dgpu.size)
  const passes = (state.passes ??= new DenoisePasses())
  passes.reset(device, encoder, dgpu, input.exposure)
  const variance = encodePrepass(input, passes)
  let views: DenoiseViews | undefined
  let shown = target
  if (frame.denoise) {
    if (spatial)
      encodeSpatial(input, passes, target, variance !== undefined && wantsVarianceTexture(settings))
    const older = state.last
    if (frame.stages.includes('temporalDenoiser') && older !== undefined && final !== undefined) {
      views = encodeTemporal(input, passes, older, target, final, variance)
      if (views) shown = final
    }
  }
  passes.finish()
  if (!frame.denoise) return undenoised(state, frames)
  const history = dgpu.historyCopies
  if (history) {
    encoder.copyTextureToTexture(images.radianceCopy, history.radiance, dgpu.size)
    encoder.copyTextureToTexture(images.albedoCopy, history.albedo, dgpu.size)
    encoder.copyTextureToTexture(images.normalCopy, history.normal, dgpu.size)
  }
  state.last = shown
  if (wantsVarianceMap(settings)) {
    state.finished = state.working ?? state.finished
    state.working = undefined
  }
  outcome.denoised = true
  outcome.views = views
  outcome.shown = frames[shown]
  return outcome
}

/** The outcome of an image the denoiser made no denoised image of: the last one shown. */
function undenoised(state: DenoiseState, frames: readonly GPUTexture[]) {
  const { outcome } = state
  outcome.denoised = false
  outcome.views = undefined
  outcome.shown = lastShown(state, frames)
  return outcome
}
