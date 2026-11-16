import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import {
  drawScreenPass,
  screenPassGroup,
  screenPassPipeline,
} from '../../../../diagnostic/see/screenPass.ts'
import { chainReady } from '../../../deferred/fullscreen.ts'
import { CASTER_COLOR_WGSL } from './casterColorWgsl.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'

const PASS = 'Trillion3D shadow caster colours'

const pipelines = new WeakMap<GPUDevice, ReturnType<typeof screenPassPipeline>>()
const params = new WeakMap<GPUDevice, GPUBuffer>()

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
  if (!chainReady(pipeline)) return
  let block = params.get(device)
  if (!block)
    params.set(
      device,
      (block = device.createBuffer({
        label: PASS,
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })),
    )
  device.queue.writeBuffer(block, 0, new Float32Array([...gpu.displaySize, 0, 0]))
  const made = pipeline.get()!
  drawScreenPass(encoder, PASS, made, gpu.displayView, [
    screenPassGroup(device, made, [
      { buffer: block },
      vis.visView,
      { buffer: vis.pageTable },
      { buffer: roots },
      gpu.depthView,
      { buffer: gpu.deferred.uniform },
    ]),
  ])
}
