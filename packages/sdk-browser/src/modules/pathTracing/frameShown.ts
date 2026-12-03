import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { listSwapped } from '../../lighting/deferred/fullscreen.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { denoisePipelinesOf } from './denoisePipelines.ts'
import { drawDenoiseViews } from './drawDenoiseViews.ts'
import {
  denoiseGpuOf,
  denoiseNeedsOf,
  encodeDenoise,
  type DenoiseImage,
  type DenoiseViews,
} from './encodeDenoise.ts'
import type { DenoiseGpu } from './denoiseGpu.ts'
import { drawPathTracingDisplay, type PathTracingDisplay } from './display.ts'
import type { PathTracingGpu } from './gpuState.ts'
import type { PathTracingPipelines } from './pipelines.ts'
import {
  planPathTracingFrame,
  type PathTracingFrame,
  type PathTracingSettings,
} from './framePlan.ts'
import type { SettledImage } from './frameRun.ts'
import type { PathTracingState } from './frameState.ts'
import { encodeErrorMips, encodeNormalSpace } from './imageStages.ts'
import { advanceCounters } from './restart.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** What a path-traced image leaves for the lit image to be drawn with. */
export interface PathTracedImage {
  /** Whether only the right of the view is the tracer's, the frame's own lighting drawn first (`pathTracingSweepMode`). */
  readonly wiper: boolean
  /** Draws the tracer's image into `target`, the lit image, and its depth into `depth`, the frame's, on the encoder it was prepared on. */
  draw(target: GPUTextureView, depth: GPUTextureView): void
}

/** What an image's sample was planned and traced with: the denoiser's resources (none while it is off or compiling), the settings the
 *  plan read, the plan, and the image of the ping-pong the sample was accumulated into (none where the image traced none). */
export interface TracedPlan {
  readonly denoiser: ReturnType<typeof denoiseGpuOf> | undefined
  readonly planned: PathTracingSettings
  readonly frame: PathTracingFrame
  readonly traced: 0 | 1 | undefined
}

/** The plan of `image`'s sample: the denoiser's resources where it is on and its pipelines compiled — the plan otherwise reads it
 *  off: its pipelines are swapped in (`listSwapped`), the sample shown undenoised meanwhile, no frame held, their landing told
 *  `gate` —, and the stages the plan runs (`planPathTracingFrame`). */
export function planOf(
  device: GPUDevice,
  gate: LandingGate,
  { state, settings, size }: SettledImage,
): Omit<TracedPlan, 'traced'> {
  const denoiser =
    settings.pathTracingDenoiseKind && listSwapped(device, denoisePipelinesOf(device).all, gate)
      ? denoiseGpuOf(device, state.denoise, size, needsOf(state, settings))
      : undefined
  const planned = denoiser ? settings : denoiserOff(state, settings)
  const { progress, counters } = state
  progress.iteration = counters.iteration
  progress.lastDenoiserMode = counters.lastDenoiserMode
  progress.hasHistory = state.denoise.last !== undefined
  const plan = state.plan
  plan.denoiser = denoiser
  plan.planned = planned
  plan.frame = planPathTracingFrame(planned, progress, size, state.frame)
  return plan
}

/** What `settings` ask of the denoiser (`denoiseNeedsOf`), made again only where the settings moved. */
function needsOf(state: PathTracingState, settings: PathTracingSettings) {
  const held = state.settings
  if (held.needs?.from !== settings)
    held.needs = { from: settings, needs: denoiseNeedsOf(settings) }
  return held.needs.needs
}

/** `settings` with the denoiser off, made again only where the settings moved. */
function denoiserOff(state: PathTracingState, settings: PathTracingSettings) {
  const held = state.settings
  if (held.off?.from !== settings)
    held.off = { from: settings, to: { ...settings, pathTracingDenoiseKind: false } }
  return held.off.to
}

/**
 * The latest accumulation of `image` made ready to be shown: its error chain where samples were traced under adaptive sampling, its
 * normals in the camera's space where the denoiser asks them, denoised where the denoiser runs; the counters advanced. Returns how to
 * draw it, and the denoiser's views, once the lit image is drawn: the view's own record (`PathTracingState.shown`), its draw made once
 * and reading what this image wrote there.
 */
export function shownImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  { state, gpu, settings, pipelines }: SettledImage,
  { denoiser, planned, frame }: Omit<TracedPlan, 'traced'>,
  traced: 0 | 1 | undefined,
): PathTracedImage {
  const { counters } = state
  const run = state.run!,
    image = state.latest!
  if (frame.adaptive && traced !== undefined)
    encodeErrorMips(device, encoder, pipelines, gpu, image)
  if (frame.stages.includes('normalSpace'))
    encodeNormalSpace(device, encoder, pipelines, gpu, image, cam.world)
  let denoised: ReturnType<typeof encodeDenoise> | undefined
  if (denoiser) {
    const input = DENOISE_IMAGE
    input.device = device
    input.encoder = encoder
    input.pipelines = denoisePipelinesOf(device)
    input.gpu = gpu
    input.dgpu = denoiser
    input.state = state.denoise
    input.settings = settings
    input.frame = frame
    input.iteration = counters.iteration
    input.image = image
    input.exposure = preExposureOf(rt).now / run.baseExposure
    denoised = encodeDenoise(input)
  }
  // The display counts the sample just traced itself (its shader adds one to the sample it is given).
  const { shown } = state
  const display = shown.display
  display.iteration = counters.iteration
  display.baseExposure = run.baseExposure
  display.preExposure = preExposureOf(rt).now
  display.image = image
  display.shown = denoised?.shown
  shown.device = device
  shown.encoder = encoder
  shown.pipelines = pipelines
  shown.gpu = gpu
  shown.settings = settings
  shown.denoiser = denoiser
  shown.views = denoised?.views
  shown.wiper = settings.pathTracingSweepMode
  advanceCounters(counters, traced !== undefined, planned.pathTracingDenoiseKind ? 1 : 0)
  state.accumulating = frame.needsMoreRays || frame.denoise
  return shown
}

/** What an image's denoiser is encoded from (`DenoiseImage`): one record, written by each image before it encodes, let go at a
 *  session's close. */
const DENOISE_IMAGE = frameRecord({} as { -readonly [K in keyof DenoiseImage]: DenoiseImage[K] })

/** What a view's image draws once its lit image is (`PathTracedImage`), written by each: the display, the denoiser's views. */
export interface ShownImage {
  draw(target: GPUTextureView, depth: GPUTextureView): void
  device: GPUDevice
  encoder: GPUCommandEncoder
  pipelines: PathTracingPipelines
  gpu: PathTracingGpu
  settings: PathTracingSettings
  denoiser: DenoiseGpu | undefined
  views: DenoiseViews | undefined
  wiper: boolean
  readonly display: { -readonly [K in keyof PathTracingDisplay]: PathTracingDisplay[K] }
}

/** A view's record of what its image draws, its draw made once. */
export function newShownImage(): ShownImage {
  const shown: ShownImage = {
    device: undefined as unknown as GPUDevice,
    encoder: undefined as unknown as GPUCommandEncoder,
    pipelines: undefined as unknown as PathTracingPipelines,
    gpu: undefined as unknown as PathTracingGpu,
    settings: undefined as unknown as PathTracingSettings,
    denoiser: undefined,
    views: undefined,
    wiper: false,
    display: { iteration: 0, baseExposure: 1, preExposure: 1, image: 0, shown: undefined },
    draw: (target, depth) => {
      const { device, encoder, pipelines, gpu, settings, display, denoiser, views } = shown
      drawPathTracingDisplay(device, encoder, pipelines, gpu, settings, display, target, depth)
      if (views && denoiser)
        drawDenoiseViews(
          device,
          encoder,
          denoisePipelinesOf(device),
          denoiser,
          settings,
          views,
          display.preExposure / display.baseExposure,
          target,
        )
    },
  }
  return shown
}
