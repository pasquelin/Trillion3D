import { pipelineGroup } from '../../../../gpu/core/computeBindings.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from '../../../../diagnostic/see/screenPass.ts'
import { CASTER_COLOR_WGSL } from './casterColorWgsl.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'

const PASS = 'Trillion3D shadow caster colours'

const pipelines = new WeakMap<GPUDevice, ReturnType<typeof screenPassPipeline>>()
const params = new WeakMap<GPUDevice, GPUBuffer>()
/** The uniform's words as written each image: the display's size, then two of padding. The queue
 *  copies them at the write, so one list serves every device. */
const words = new Float32Array(4)

/** Gives back what the false colour holds on the device of `rt` — its uniform, retired with the
 *  image that may still name it, and its pipeline —, made again at its next image; whether it held
 *  any. */
export function releaseShadowCasterColor(rt: Pick<WebgpuPagesRuntime, 'gpu'>) {
  const { device } = rt.gpu
  if (!device) return false
  retireOrDestroy(device, params.get(device))
  const piped = pipelines.delete(device)
  return params.delete(device) || piped
}

/**
 * Paints the false colour of the shadow casters view over the display image (before the boxes). Nothing is drawn while the pipeline compiles or a table it reads is missing.
 */
export function encodeShadowCasterColor(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu, vis, lights } = rt
  const roots = lights.rootWords
  if (
    !gpu.displayView ||
    !gpu.depthView ||
    !gpu.deferred ||
    !vis.visView ||
    !vis.pageTable ||
    !roots
  )
    return
  let pipeline = pipelines.get(device)
  if (!pipeline)
    pipelines.set(
      device,
      (pipeline = screenPassPipeline(device, PASS, CASTER_COLOR_WGSL, 'fsCasterColor')),
    )
  const made = screenPassReady(device, pipeline, rt.run.gate)
  if (!made) return
  let block = params.get(device)
  if (!block) params.set(device, (block = uniformBuffer(device, PASS, 16)))
  words[0] = gpu.displaySize[0]
  words[1] = gpu.displaySize[1]
  device.queue.writeBuffer(block, 0, words)
  drawScreenPass(encoder, PASS, made, gpu.displayView, [
    pipelineGroup(device, made, [
      { buffer: block },
      vis.visView,
      { buffer: vis.pageTable },
      { buffer: roots },
      gpu.depthView,
      { buffer: gpu.deferred.uniform },
    ]),
  ])
}
