import type { DenoiseGpu } from './denoiseGpu.ts'
import type { DenoiseViews } from './encodeDenoise.ts'
import type { DenoisePipelines } from './denoisePipelines.ts'
import type { PathTracingSettings } from './framePlan.ts'
import { loadedView } from '../../lighting/deferred/fullscreen.ts'

/**
 * THE DENOISER'S VIEWS drawn over the lit image `target` after the display (a full-screen triangle each, loaded and replaced): the motion the temporal stage found
 * (`pathTracingHistoryDenoiseMotionView`: a colour wheel by direction and length, arrows on a grid, the wheel's key in the corner) and the history warped by it
 * (`pathTracingHistoryDenoiseVisualizeWarp`). In the wiper mode they cover the left of the view, where the display does not draw.
 */
export function drawDenoiseViews(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: DenoisePipelines,
  dgpu: DenoiseGpu,
  settings: PathTracingSettings,
  views: DenoiseViews,
  exposure: number,
  target: GPUTextureView,
) {
  const motion = settings.pathTracingHistoryDenoiseMotionView
  const warp = settings.pathTracingHistoryDenoiseVisualizeWarp !== 0
  if (!motion && !warp) return
  const width = dgpu.size[0],
    height = dgpu.size[1]
  VIEW_BLOCK[0] = width
  VIEW_BLOCK[1] = height
  VIEW_BLOCK[4] = exposure
  device.queue.writeBuffer(dgpu.view, 0, VIEW_BLOCK)
  const group = viewGroup(device, pipelines, dgpu, views)
  const wiper = settings.pathTracingSweepMode
  if (motion)
    drawView(encoder, pipelines.motionView.get(), MOTION_LABEL, target, group, width, height, wiper)
  if (warp)
    drawView(encoder, pipelines.warpView.get(), WARP_LABEL, target, group, width, height, wiper)
}

/** The views' block, written in place by each image: the size, then the exposure. */
const VIEW_BLOCK = new Float32Array(8)

const MOTION_LABEL = 'Trillion3D path tracer denoiser motion view'
const WARP_LABEL = 'Trillion3D path tracer denoiser warp view'

/** The views' group last made for each denoiser, with what it names: the same while they stand. */
const viewGroups = new WeakMap<
  DenoiseGpu,
  {
    layout: GPUBindGroupLayout
    motion: GPUTextureView
    history: GPUTextureView
    group: GPUBindGroup
  }
>()

function viewGroup(
  device: GPUDevice,
  pipelines: DenoisePipelines,
  dgpu: DenoiseGpu,
  views: DenoiseViews,
) {
  const layout = pipelines.visualLayout
  const kept = viewGroups.get(dgpu)
  if (kept?.layout === layout && kept.motion === views.motion && kept.history === views.history)
    return kept.group
  const group = device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: dgpu.view } },
      { binding: 1, resource: views.motion },
      { binding: 2, resource: views.history },
    ],
  })
  viewGroups.set(dgpu, { layout, motion: views.motion, history: views.history, group })
  return group
}

/** One of the views drawn over `target`, where its program is compiled. */
function drawView(
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline | undefined,
  label: string,
  target: GPUTextureView,
  group: GPUBindGroup,
  width: number,
  height: number,
  wiper: unknown,
) {
  if (!pipeline) return
  const pass = encoder.beginRenderPass({
    label,
    colorAttachments: [loadedView(target)],
  })
  pass.setViewport(0, 0, width, height, 0, 1)
  if (wiper) pass.setScissorRect(0, 0, Math.floor(width / 2), height)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.draw(3)
  pass.end()
}
