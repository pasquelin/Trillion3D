import type { PathTracingGpu } from './gpuState.ts'
import type { PathTracingSettings } from './framePlan.ts'
import type { PathTracingPipelines } from './pipelines.ts'

/** What the display of an image reads: the sample it is at, the pre-exposure of the run and of the image, the image of the ping-pong that holds the accumulation. */
export interface PathTracingDisplay {
  readonly iteration: number
  readonly baseExposure: number
  readonly preExposure: number
  readonly image: 0 | 1
  /** The denoised radiance the display shows in place of the accumulation's, none without one. */
  readonly shown?: GPUTexture
}

/** The display's block, written in place by each image: its floats, its words and its one signed word. */
const DISPLAY = (() => {
  const words = new ArrayBuffer(48)
  return {
    words,
    floats: new Float32Array(words),
    ints: new Uint32Array(words),
    signed: new Int32Array(words),
  }
})()

/** The display's pass, its target and depth set by each image. */
const DISPLAY_PASS = (() => {
  const attachment: GPURenderPassColorAttachment = {
    view: undefined as never,
    loadOp: 'clear',
    storeOp: 'store',
    clearValue: [0, 0, 0, 0],
  }
  const depthAttachment: GPURenderPassDepthStencilAttachment = {
    view: undefined as never,
    depthLoadOp: 'load',
    depthStoreOp: 'store',
  }
  const descriptor: GPURenderPassDescriptor = {
    label: 'Trillion3D path tracer display',
    colorAttachments: [attachment],
    depthStencilAttachment: depthAttachment,
  }
  return { attachment, depthAttachment, descriptor }
})()

/** The display's group last made for each image of a tracer's ping-pong, with what it names: the same while the layout and the
 *  shown radiance stand, the tracer's images standing for its life. */
interface DisplayHeld {
  layout: GPUBindGroupLayout
  shown: GPUTexture
  group: GPUBindGroup
}
const displayHeld = new WeakMap<PathTracingGpu, [DisplayHeld | undefined, DisplayHeld | undefined]>()

/** The display's group over the image `display.image` of `gpu`, made again where its layout or the radiance it shows moved. */
function displayGroup(
  device: GPUDevice,
  pipelines: PathTracingPipelines,
  gpu: PathTracingGpu,
  display: PathTracingDisplay,
) {
  let held = displayHeld.get(gpu)
  if (!held) displayHeld.set(gpu, (held = [undefined, undefined]))
  const images = gpu.images[display.image]
  const layout = pipelines.displayLayout
  const shown = display.shown ?? images.radiance
  const kept = held[display.image]
  if (kept?.layout === layout && kept.shown === shown) return kept.group
  const group = device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: gpu.display } },
      { binding: 1, resource: shown.createView() },
      { binding: 2, resource: images.variance.createView() },
      { binding: 3, resource: { buffer: gpu.varianceDims } },
      { binding: 4, resource: images.depth.createView() },
    ],
  })
  held[display.image] = { layout, shown, group }
  return group
}

/**
 * THE PATH TRACER'S DISPLAY drawn into the lit image `target` and the frame's depth `depth` (`ptDisplay`): one full-screen triangle that writes each pixel of the first `width` × `height` the accumulated radiance multiplied by the ratio
 * of the image's pre-exposure to the run's, with the error chain's views and the progress bar (`displayWgsl.ts`). It clears the target; in the wiper mode it loads it, and draws only to the right of the middle of the view
 * (the frame's own lighting is left to show to the left).
 */
export function drawPathTracingDisplay(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: PathTracingPipelines,
  gpu: PathTracingGpu,
  settings: PathTracingSettings,
  display: PathTracingDisplay,
  target: GPUTextureView,
  depth: GPUTextureView,
) {
  const pipeline = pipelines.display.get()
  if (!pipeline) return
  const width = gpu.size[0],
    height = gpu.size[1]
  const { floats, ints, signed } = DISPLAY
  floats[0] = floats[4] = width
  floats[1] = floats[5] = height
  floats[2] = floats[3] = 0
  floats[6] = display.preExposure / display.baseExposure
  floats[7] = settings.pathTracingAdaptiveSamplingErrorThreshold
  ints[8] = Math.min(display.iteration, settings.pathTracingSamplesPerPixel)
  ints[9] = settings.pathTracingSamplesPerPixel
  ints[10] = settings.pathTracingProgressDisplay ? 1 : 0
  signed[11] =
    settings.pathTracingExperimental && settings.pathTracingAdaptiveSampling
      ? settings.pathTracingAdaptiveSamplingVisualize
      : 0
  device.queue.writeBuffer(gpu.display, 0, DISPLAY.words)
  const group = displayGroup(device, pipelines, gpu, display)
  const wiper = settings.pathTracingWiperMode
  const { attachment, depthAttachment } = DISPLAY_PASS
  attachment.view = target
  attachment.loadOp = wiper ? 'load' : 'clear'
  depthAttachment.view = depth
  const pass = encoder.beginRenderPass(DISPLAY_PASS.descriptor)
  // No view of the image is held past its draw.
  attachment.view = depthAttachment.view = undefined as never
  pass.setViewport(0, 0, width, height, 0, 1)
  if (wiper) {
    const from = Math.floor(width / 2)
    pass.setScissorRect(from, 0, width - from, height)
  }
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.draw(3)
  pass.end()
}
