import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { chainReady } from '../../lighting/deferred/fullscreen.ts'
import { denoisePipelinesOf } from './denoisePipelines.ts'
import { drawPathTracingDisplay } from './display.ts'
import { drawDenoiseViews } from './drawDenoiseViews.ts'
import { denoiseGpuOf, denoiseNeedsOf, encodeDenoise } from './encodeDenoise.ts'
import {
  planPathTracingFrame,
  type PathTracingFrame,
  type PathTracingSettings,
} from './framePlan.ts'
import type { SettledImage } from './frameRun.ts'
import { encodeErrorMips, encodeNormalSpace } from './imageStages.ts'
import { advanced } from './restart.ts'

/** What a path-traced image leaves for the lit image to be drawn with. */
export interface PathTracedImage {
  /** Whether only the right of the view is the tracer's, the frame's own lighting drawn first (`pathTracingWiperMode`). */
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
 *  off —, and the stages the plan runs (`planPathTracingFrame`). */
export function planOf(
  device: GPUDevice,
  { state, settings, size }: SettledImage,
): Omit<TracedPlan, 'traced'> {
  const denoiser =
    settings.pathTracingDenoiser && chainReady(...denoisePipelinesOf(device).all)
      ? denoiseGpuOf(device, state.denoise, size, denoiseNeedsOf(settings))
      : undefined
  const planned = denoiser ? settings : { ...settings, pathTracingDenoiser: false }
  const progress = { ...state.counters, hasHistory: state.denoise.last !== undefined }
  return { denoiser, planned, frame: planPathTracingFrame(planned, progress, size) }
}

/**
 * The latest accumulation of `image` made ready to be shown: its error chain where samples were traced under adaptive sampling, its
 * normals in the camera's space where the denoiser asks them, denoised where the denoiser runs; the counters advanced. Returns how to
 * draw it, and the denoiser's views, once the lit image is drawn.
 */
export function shownImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  { state, gpu, settings, pipelines }: SettledImage,
  { denoiser, planned, frame, traced }: TracedPlan,
): PathTracedImage {
  const { counters } = state
  const run = state.run!,
    image = state.latest!
  if (frame.adaptive && traced !== undefined)
    encodeErrorMips(device, encoder, pipelines, gpu, image)
  if (frame.stages.includes('normalSpace'))
    encodeNormalSpace(device, encoder, pipelines, gpu, image, cam.world)
  const denoised = denoiser
    ? encodeDenoise({
        device,
        encoder,
        pipelines: denoisePipelinesOf(device),
        gpu,
        dgpu: denoiser,
        state: state.denoise,
        settings,
        frame,
        iteration: counters.iteration,
        image,
        exposure: preExposureOf(rt).now / run.baseExposure,
      })
    : undefined
  // The display counts the sample just traced itself (its shader adds one to the sample it is given), as the reference passes the index before it moves.
  const display = {
    iteration: counters.iteration,
    baseExposure: run.baseExposure,
    preExposure: preExposureOf(rt).now,
    image,
    shown: denoised?.shown,
  }
  state.counters = advanced(counters, traced !== undefined, planned.pathTracingDenoiser ? 1 : 0)
  state.accumulating = frame.needsMoreRays || frame.denoise
  return {
    wiper: settings.pathTracingWiperMode,
    draw: (target, depth) => {
      drawPathTracingDisplay(device, encoder, pipelines, gpu, settings, display, target, depth)
      if (denoised?.views && denoiser)
        drawDenoiseViews(
          device,
          encoder,
          denoisePipelinesOf(device),
          denoiser,
          settings,
          denoised.views,
          display.preExposure / display.baseExposure,
          target,
        )
    },
  }
}
