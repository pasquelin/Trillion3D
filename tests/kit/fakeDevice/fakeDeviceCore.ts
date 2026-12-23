import { bytesOf, installGpuGlobals } from './globals.ts'
import {
  numbersOf,
  windowOf,
  type FakeDeviceOptions,
  type FakeTexture,
  type FakeTextureWrite,
  type FakeWrite,
} from './fakeRecords.ts'
import { bundleMaker } from './fakeBundles.ts'
import { deviceLimits } from './limitRules.ts'
import { asWebgpuDevice, type ErrorScope } from './fakeWebgpuDevice.ts'
import { refusing, texture, textureWindow, withGroups, writeTexels } from './fakeResources.ts'
import { fakeBuffers } from './fakeBuffers.ts'
import { createFakeCommandEncoderFactory, type EncoderRecords } from './fakeEncoder.ts'
import '../../../packages/sdk-browser/src/gpu/noise/blueNoise.fixture.ts'
import '../../../packages/sdk-browser/src/modules/sky/clouds/kit.fixture.ts'

/**
 * THE GPU DEVICE OF THE TESTS, in Node (the SDK module left to the caller: `./fakeDevice.ts` loads
 * it on the main thread first), as WebGPU writes one (`asWebgpuDevice`: an event target,
 * error scopes, loss, `this` checks, validation). Every creation, write, command, bundle and
 * destroy succeeds, recorded in call order; buffers and integer textures hold their bytes, copies
 * and clears move them, a compute dispatch runs its kernel's CPU double (`fakeCompute.ts`).
 * Options (`FakeDeviceOptions`): limits, features, allocations, mappings or compute pipelines that
 * fail, pipelines built at the call alone, the DAG the selection reads, and the injected failures.
 */
/** Each fake device's own `createTexture`, as it was made: what a page's canvas makes its textures
 *  by, never the one a session's ledger follows from its open, however late the canvas is made
 *  (`canvasOf`). */
export const ownTextureMakers = new WeakMap<
  object,
  (descriptor: GPUTextureDescriptor) => GPUTexture
>()

export function fakeDevice(options: FakeDeviceOptions = {}) {
  const { limits, asyncPipelines = true, features = [] } = options
  installGpuGlobals()
  const scopes: ErrorScope[] = [],
    // Every `destroy` call in order, the device's own included: a resource destroyed twice is twice.
    destroyed: Array<{ label?: string }> = [],
    allocate = refusing(options.refuse, scopes)
  const { buffers, createBuffer, destroyedMaps } = fakeBuffers(destroyed, options)
  const textures: FakeTexture[] = [],
    querySets: GPUQuerySetDescriptor[] = [],
    bindGroupLayouts: GPUBindGroupLayoutDescriptor[] = [],
    pipelineLayouts: GPUPipelineLayoutDescriptor[] = [],
    bindGroups: GPUBindGroupDescriptor[] = [],
    renderPipelines: GPURenderPipelineDescriptor[] = [],
    computePipelines: GPUComputePipelineDescriptor[] = [],
    bundles = bundleMaker(),
    writes: FakeWrite[] = [],
    textureWrites: FakeTextureWrite[] = [],
    imageCopies: GPUCopyExternalImageDestInfo[] = [],
    // The queue's writes and submits share one count: a row reaches the GPU before the image that
    // reads it.
    submits: number[] = []
  const records: EncoderRecords = {
    draws: [],
    passes: [],
    computePasses: [],
    passDescriptors: [],
    commands: [],
    dispatches: [],
    copies: [],
    clears: [],
    textureCopies: [],
    textureBufferCopies: [],
    resolves: [],
    images: [],
  }
  let seq = 0,
    fences = 0
  // A render pipeline is its descriptor: a pass that sets it reads its entry points and blend.
  const renderPipeline = (descriptor: GPURenderPipelineDescriptor) => {
    const made = withGroups({ ...descriptor }, descriptor.layout)
    renderPipelines.push(made)
    return made
  }
  // A compute pipeline is its stage and its layout: a pass checks the groups it sets against it.
  const computePipeline = (descriptor: GPUComputePipelineDescriptor) => {
    computePipelines.push(descriptor)
    if (options.failCompute) throw new Error('NO_COMPUTE')
    if (options.failBins && descriptor.compute.entryPoint === 'binScatter')
      throw new Error('NO_BINS')
    return withGroups({ ...descriptor.compute, layout: descriptor.layout }, descriptor.layout)
  }
  const members: Record<string, unknown> = {
    label: '',
    features: new Set<string>(features),
    // A device lists every limit: those its test granted, WebGPU's defaults for the rest
    // (`deviceLimits`) — its largest buffer among them, which a buffer grown by the CPU is held to
    // (`grownBufferSize`), its largest storage binding, which a resource sized to fit one
    // (`reservoirPoolsFit`) and a run-time field's kernel cut its voxels to (`createVoxelKernel`) are held to, its array layers, which the cube captures' cube array
    // is sized by, and a texture's side, past which a sized texture is never made (`sizedTexture`).
    limits: deviceLimits(limits),
    destroy: () => void destroyed.push(device),
    createBuffer: (descriptor: GPUBufferDescriptor) => (
      allocate(descriptor),
      createBuffer(descriptor)
    ),
    createTexture(descriptor: GPUTextureDescriptor) {
      allocate(descriptor)
      const made = texture(descriptor, destroyed)
      textures.push(made)
      return made
    },
    createQuerySet(descriptor: GPUQuerySetDescriptor) {
      querySets.push(descriptor)
      const set = { ...descriptor, destroy: () => void destroyed.push(set) }
      return set
    },
    createSampler: () => ({}),
    // The program kept: a double that replays a kernel tells programs apart by it.
    createShaderModule: ({ label, code }: GPUShaderModuleDescriptor) => ({
      label,
      code,
      getCompilationInfo: async () => ({
        messages: options.failCompile ? [{ type: 'error' as const, message: 'fail' }] : [],
      }),
    }),
    createBindGroupLayout: (d: GPUBindGroupLayoutDescriptor) => (bindGroupLayouts.push(d), d),
    createPipelineLayout: (d: GPUPipelineLayoutDescriptor) => (pipelineLayouts.push(d), d),
    createRenderPipeline: renderPipeline,
    ...(asyncPipelines && {
      createRenderPipelineAsync: async (d: GPURenderPipelineDescriptor) => renderPipeline(d),
    }),
    createComputePipeline: computePipeline,
    ...(asyncPipelines && {
      createComputePipelineAsync: async (d: GPUComputePipelineDescriptor) => computePipeline(d),
    }),
    createBindGroup: (d: GPUBindGroupDescriptor) => (bindGroups.push(d), d),
    createRenderBundleEncoder: bundles.make,
    createCommandEncoder: createFakeCommandEncoderFactory(records, options),
    queue: {
      writeBuffer(
        buffer: GPUBuffer,
        offset: number,
        data: GPUAllowSharedBufferSource,
        dataOffset = 0,
        size?: number,
      ) {
        // A window past the data is refused as the device refuses it.
        const { length } = numbersOf(data)
        if (dataOffset + (size ?? length - dataOffset) > length)
          throw new RangeError("size + dataOffset is larger than data's size")
        writes.push({
          buffer,
          offset,
          data: windowOf(data, dataOffset, size),
          dataOffset,
          size,
          seq: seq++,
        })
        ;(buffer as { data?: Uint8Array } | undefined)?.data?.set(
          bytesOf(data, dataOffset, size),
          offset,
        )
      },
      writeTexture(
        destination: GPUTexelCopyTextureInfo,
        data: GPUAllowSharedBufferSource,
        layout: GPUTexelCopyBufferLayout,
        size: GPUExtent3D,
      ) {
        // The device's own copies: the queue takes its arguments at the call (`validation.ts`).
        const source = ArrayBuffer.isView(data) ? data.buffer : data
        const sent = textureWindow(destination.texture, data, layout, size)
        textureWrites.push({ destination, ...sent, size, source, seq: seq++ })
        writeTexels(destination, data, layout, size)
      },
      copyExternalImageToTexture: (_source: unknown, destination: GPUCopyExternalImageDestInfo) =>
        void imageCopies.push(destination),
      // A deferred device's commands run when their buffer is submitted (`fakeEncoder.ts`).
      submit(done: Iterable<{ ops?: Array<() => void> }> = []) {
        for (const { ops = [] } of done) for (const op of ops) op()
        submits.push(seq++)
      },
      onSubmittedWorkDone: async () => void fences++,
    },
  }
  const made = asWebgpuDevice(members, scopes, options)
  const device = made.device
  ownTextureMakers.set(device, device.createTexture.bind(device))
  return {
    ...made,
    ...records,
    buffers,
    textures,
    querySets,
    bindGroupLayouts,
    pipelineLayouts,
    bindGroups,
    renderPipelines,
    computePipelines,
    bundles: bundles.made,
    writes,
    textureWrites,
    imageCopies,
    submits,
    destroyed,
    /** Mappings refused because their buffer was destroyed (`OperationError`). */
    destroyedMaps,
    /** How many times a caller waited for the queue (`onSubmittedWorkDone`). */
    fences: () => fences,
  }
}
