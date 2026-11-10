import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { LentMean } from '../backend/state/viewOverrides.ts'
import { createCheckedShaderModule } from '../../gpu/core/shaderModule.ts'
import { GROUP, REFERENCE_MEAN_WGSL } from './referenceMeanWgsl.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { buildComputePipeline } from '../../lighting/deferred/fullscreen.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { destroyAll, validationScope } from '../../gpu/core/errorScope.ts'

/** The pass's pipeline, one a device, built off the frame. */
const pipelines = new WeakMap<GPUDevice, Promise<GPUComputePipeline>>()
const pipelineOf = (device: GPUDevice) => {
  let made = pipelines.get(device)
  if (!made) {
    const label = 'Trillion3D reference mean'
    made = createCheckedShaderModule(device, REFERENCE_MEAN_WGSL, label).then((module) =>
      buildComputePipeline(device, {
        label,
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      }),
    )
    pipelines.set(device, made)
  }
  return made
}

/** The bytes a pixel of the mean holds: three sums of 4 bytes, the mean's 8. */
const PIXEL_BYTES = 3 * 4 + 8

/** The device could not make the mean's targets: no reference is drawn. */
const tooLarge = (width: number, height: number, error: GPUError) =>
  new EngineError(
    'REFERENCE_TOO_LARGE',
    `The device cannot hold the reference's sums of ${width}×${height} pixels: no reference is drawn`,
    { width, height, bytes: width * height * PIXEL_BYTES, reason: error.message },
  )

/** The mean's targets of `width × height`: the three sums, the mean, and the share uniform. */
function meanTargets(device: GPUDevice, width: number, height: number) {
  const usage = GPUTextureUsage.STORAGE_BINDING
  const sums = ['red', 'green', 'blue'].map((channel) =>
    device.createTexture({
      label: `Trillion3D reference sum ${channel}`,
      size: [width, height],
      format: 'r32float',
      usage,
    }),
  )
  const mean = device.createTexture({
    label: 'Trillion3D reference mean',
    size: [width, height],
    format: HDR_FORMAT,
    usage: usage | GPUTextureUsage.TEXTURE_BINDING,
  })
  const share = device.createBuffer({
    label: 'Trillion3D reference share',
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  return { targets: [...sums, mean], share }
}

/**
 * THE MEAN OF A REFERENCE'S SAMPLES (`ViewOverrides.mean`), made once the view holds (`ReferenceStand.beginSamples`)
 * at the size of the main view's lit target, destroyed at the stand's release: each sample's lit image — linear light
 * at the pre-exposure the samples keep, before any pass that follows the temporal antialiasing — is added to sums of
 * 32-bit floats, and their mean, divided once, is what those passes read in its place (`add`). So the exposure, the
 * bloom, the tone curve and every display pass run on the mean light, not on its samples. A device that cannot make
 * the targets refuses by name (`REFERENCE_TOO_LARGE`); 20 bytes a pixel, 189 MB at 4112 × 2294.
 */
export async function createReferenceMean(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device!,
    { width, height } = rt.gpu.hdrTexture!
  const { value: made, error } = await validationScope(
    device,
    () => meanTargets(device, width, height),
    'out-of-memory',
  )
  const destroy = () => destroyAll([...made.targets, made.share])
  if (error) throw (destroy(), tooLarge(width, height, error))
  const pipeline = await pipelineOf(device).catch((refused: unknown) => {
    throw (destroy(), refused)
  })
  const views = made.targets.map((target) => target.createView())
  const words = new Float32Array(4)
  let count = 0,
    bound: GPUTextureView | undefined,
    group: GPUBindGroup | undefined
  const lent: LentMean & { destroy(): void } = {
    add(encoder, lit) {
      words[0] = 1 / ++count
      device.queue.writeBuffer(made.share, 0, words)
      // Bound again only where the lit image is another target: a depth of field's, a resize's.
      if (lit !== bound) {
        const entries: GPUBindGroupEntry[] = [lit, ...views].map((resource, binding) => ({
          binding,
          resource,
        }))
        entries.push({ binding: 5, resource: { buffer: made.share } })
        group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
        bound = lit
      }
      const pass = encoder.beginComputePass({ label: 'Trillion3D reference mean' })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group!)
      pass.dispatchWorkgroups(ceilDiv(width, GROUP), ceilDiv(height, GROUP))
      pass.end()
      return views[3]!
    },
    destroy,
  }
  return lent
}
