// What the shading analysis grid's proofs share (`analysis-grid-reads.gpu.ts`,
// `analysis-grid-restart.gpu.ts`): a texture filled from bytes, a storage buffer read back, a
// program compiled on an explicit layout and dispatched once, the pass uniform's words.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { alignUp } from '../../../packages/math/src/scalar/integers.ts'
import {
  TAA_VIEW,
  TAA_VIEW_BYTES,
} from '../../../packages/sdk-browser/src/post/taa/bindingsWgsl.ts'

/** A `width × height` texture of `format`, its texels `bytes` (`texel` bytes each, row by row). */
export function filledTexture(
  device: GPUDevice,
  format: GPUTextureFormat,
  width: number,
  height: number,
  bytes: Uint8Array<ArrayBuffer>,
  texel: number,
  usage = GPUTextureUsage.TEXTURE_BINDING,
) {
  const texture = device.createTexture({
    size: { width, height },
    format,
    usage: usage | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture({ texture }, bytes, { bytesPerRow: width * texel }, { width, height })
  return texture
}

/** The bytes of a texture of `width × height` texels of `texel` bytes, read back row by row. */
export async function textureBytes(
  device: GPUDevice,
  texture: GPUTexture,
  width: number,
  height: number,
  texel: number,
) {
  const row = alignUp(width * texel, 256)
  const buffer = device.createBuffer({
    size: row * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, { width, height })
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const mapped = new Uint8Array(buffer.getMappedRange())
  const out = new Uint8Array(width * height * texel)
  for (let y = 0; y < height; y++)
    out.set(mapped.subarray(y * row, y * row + width * texel), y * width * texel)
  buffer.destroy()
  return out
}

/** The words of a storage buffer of `bytes`, as floats or unsigned words. */
export async function bufferWords(device: GPUDevice, buffer: GPUBuffer, bytes: number) {
  const read = (await readGpuBuffer(device, buffer, bytes))!
  return { f32: new Float32Array(read.buffer), u32: new Uint32Array(read.buffer) }
}

/** `code`'s `main` on the layout of `entries`, its overrides `constants`, bound to `resources` in
 *  their order and dispatched over `groups` workgroups; the compilation's errors, none expected. */
export async function dispatchOnce(
  device: GPUDevice,
  code: string,
  entries: GPUBindGroupLayoutEntry[],
  resources: GPUBindingResource[],
  groups: readonly [number, number],
  constants?: Record<string, number>,
  entryPoint = 'main',
) {
  const module = device.createShaderModule({ code })
  const errors = (await module.getCompilationInfo()).messages
    .filter(({ type }) => type === 'error')
    .map(({ message, lineNum }) => `${lineNum}: ${message}`)
  if (errors.length) return errors
  const layout = device.createBindGroupLayout({ entries })
  const pipeline = await device.createComputePipelineAsync({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint, constants },
  })
  const group = device.createBindGroup({
    layout,
    entries: resources.map((resource, binding) => ({ binding, resource })),
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(...groups)
  pass.end()
  device.queue.submit([encoder.finish()])
  await device.queue.onSubmittedWorkDone()
  return []
}

/** The pass uniform's words with the render grid `render` and the render-resolution textures'
 *  `analysisGrid` set, `(width, height, 1/width, 1/height)` each; every other word zero. */
export function viewWords(render: readonly number[], analysisGrid: readonly number[]) {
  const words = new Float32Array(TAA_VIEW_BYTES / 4)
  for (const [at, [width, height]] of [
    [TAA_VIEW.at.render, render],
    [TAA_VIEW.at.analysisGrid, analysisGrid],
  ] as const)
    words.set([width, height, 1 / width, 1 / height], at)
  return words
}
