// What the shading analysis grid's proofs share (`analysis-grid-reads.gpu.ts`,
// `analysis-grid-restart.gpu.ts`): a texture filled from bytes, a storage buffer read back, a
// program compiled on an explicit layout and dispatched once, the pass uniform's words. A texture
// is read back by the kit's `readTexture` (`computeReadback.ts`).
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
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

/** The words of a storage buffer of `bytes`, as floats or unsigned words. */
export async function bufferWords(device: GPUDevice, buffer: GPUBuffer, bytes: number) {
  const read = (await readGpuBuffer(device, buffer, bytes))!
  return { f32: new Float32Array(read.buffer), u32: new Uint32Array(read.buffer) }
}

/** `code`'s `entryPoint` on the one group `layout`, its overrides `constants`, the group's
 *  `entries` bound and dispatched over `groups` workgroups, run to its end; the compilation's
 *  errors, none expected. */
export async function dispatchOnce(
  device: GPUDevice,
  code: string,
  layout: GPUBindGroupLayout,
  entries: GPUBindGroupEntry[],
  groups: readonly [number, number],
  constants?: Record<string, number>,
  entryPoint = 'main',
) {
  const module = device.createShaderModule({ code })
  const errors = (await module.getCompilationInfo()).messages
    .filter(({ type }) => type === 'error')
    .map(({ message, lineNum }) => `${lineNum}: ${message}`)
  if (errors.length) return errors
  const pipeline = await device.createComputePipelineAsync({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint, constants },
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, device.createBindGroup({ layout, entries }))
  pass.dispatchWorkgroups(groups[0], groups[1])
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
