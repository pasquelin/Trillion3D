import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { PathTracingGpu } from './gpuState.ts'
import { varianceLevels } from './framePlan.ts'
import type { PathTracingPipelines } from './pipelines.ts'

/** The groups of the error chain's mips of a tracer's resources, by the image of the ping-pong then by level, with the layout they
 *  were made for: made at their first image, the images standing for the resources' life. */
const errorHeld = new WeakMap<
  PathTracingGpu,
  { layout: GPUBindGroupLayout; groups: [GPUBindGroup[], GPUBindGroup[]] }
>()

/** The group of level `level` of the error chain of the image `image` of `gpu`, made once. */
function errorGroup(
  device: GPUDevice,
  pipelines: PathTracingPipelines,
  gpu: PathTracingGpu,
  image: 0 | 1,
  level: number,
) {
  let held = errorHeld.get(gpu)
  if (held?.layout !== pipelines.errorLayout)
    errorHeld.set(gpu, (held = { layout: pipelines.errorLayout, groups: [[], []] }))
  const levels = gpu.images[image].varianceLevels
  return (held.groups[image][level] ??= device.createBindGroup({
    layout: pipelines.errorLayout,
    entries: [
      { binding: 0, resource: { buffer: gpu.errorLevels[level]! } },
      { binding: 1, resource: levels[level]! },
      { binding: 2, resource: levels[level + 1]! },
    ],
  }))
}

const ERROR_PASS: GPUComputePassDescriptor = { label: 'Trillion3D path tracer error mips' }

/**
 * THE ERROR CHAIN'S MIPS (`ptBuildAdaptiveError`, one dispatch a level): each level of the chain that adaptive sampling reads is made from the one above it, from the first level the accumulation
 * wrote, in the image `image` of the ping-pong.
 */
export function encodeErrorMips(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: PathTracingPipelines,
  gpu: PathTracingGpu,
  image: 0 | 1,
) {
  const pipeline = pipelines.error.get()
  if (!pipeline) return
  const levels = varianceLevels(gpu.size)
  const pass = encoder.beginComputePass(ERROR_PASS)
  pass.setPipeline(pipeline)
  for (let level = 0; level < levels - 1; level++) {
    pass.setBindGroup(0, errorGroup(device, pipelines, gpu, image, level))
    pass.dispatchWorkgroups(
      ceilDiv(Math.max(gpu.size[0] >> (level + 1), 1), 8),
      ceilDiv(Math.max(gpu.size[1] >> (level + 1), 1), 8),
    )
  }
  pass.end()
}

/** The block of the normals' turn, written in place by each image: the rotation, column by column, then the view's size. */
const NORMAL_WORDS = new ArrayBuffer(64)
const NORMAL_FLOATS = new Float32Array(NORMAL_WORDS)
const NORMAL_INTS = new Int32Array(NORMAL_WORDS)

/** The groups of the normals' turn of a tracer's resources, by the image of the ping-pong, with the layout they were made for. */
const normalHeld = new WeakMap<
  PathTracingGpu,
  { layout: GPUBindGroupLayout; groups: [GPUBindGroup | undefined, GPUBindGroup | undefined] }
>()

const NORMAL_PASS: GPUComputePassDescriptor = { label: 'Trillion3D path tracer normal space' }

/**
 * THE NORMALS IN THE CAMERA'S SPACE (`ptConvertNormalSpace`), for the denoiser that asks for them (`pathTracingDenoiserNormalSpace` 1): the normals of the image `image` turned by the
 * rotation of the view (the transpose of the camera's world matrix `world`, column-major) into the texture beside.
 */
export function encodeNormalSpace(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: PathTracingPipelines,
  gpu: PathTracingGpu,
  image: 0 | 1,
  world: ArrayLike<number>,
) {
  const pipeline = pipelines.normal.get()
  if (!pipeline) return
  for (let column = 0; column < 3; column++)
    for (let row = 0; row < 3; row++) NORMAL_FLOATS[column * 4 + row] = world[row * 4 + column]!
  NORMAL_INTS[12] = gpu.size[0]
  NORMAL_INTS[13] = gpu.size[1]
  device.queue.writeBuffer(gpu.normalView, 0, NORMAL_WORDS)
  let held = normalHeld.get(gpu)
  if (held?.layout !== pipelines.normalLayout)
    normalHeld.set(gpu, (held = { layout: pipelines.normalLayout, groups: [undefined, undefined] }))
  const group = (held.groups[image] ??= device.createBindGroup({
    layout: pipelines.normalLayout,
    entries: [
      { binding: 0, resource: { buffer: gpu.normalView } },
      { binding: 1, resource: gpu.images[image].normalView },
      { binding: 2, resource: gpu.cameraNormalsView },
    ],
  }))
  const pass = encoder.beginComputePass(NORMAL_PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(ceilDiv(gpu.size[0], 8), ceilDiv(gpu.size[1], 8))
  pass.end()
}
