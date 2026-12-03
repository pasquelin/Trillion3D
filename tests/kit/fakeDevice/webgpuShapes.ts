// How a device takes each argument of each call the kit wraps: a table a dictionary of
// `@webgpu/types` and an entry a call, held to WebGPU's typing by the compiler
// (`webgpuTyping.ts`). `takenArgs.ts` takes the arguments by them.
import { BYTES, KEPT, LIST, RECORD, kept, type Calls, type Table } from './webgpuTyping.ts'

// The dictionaries the kit's calls take, a table each; one table serves the dictionaries of one
// shape (an extent and its strict twin, a render and a compute pass's timestamps).
const labelled: Table<GPUObjectDescriptorBase> = { label: KEPT }
const timestamps: Table<GPURenderPassTimestampWrites> = {
  querySet: KEPT,
  beginningOfPassWriteIndex: KEPT,
  endOfPassWriteIndex: KEPT,
}
const colour: Table<GPUColorDict> = { r: KEPT, g: KEPT, b: KEPT, a: KEPT }
const renderPass: Table<GPURenderPassDescriptor> = {
  label: KEPT,
  colorAttachments: {
    view: KEPT,
    depthSlice: KEPT,
    resolveTarget: KEPT,
    clearValue: colour,
    loadOp: KEPT,
    storeOp: KEPT,
  },
  depthStencilAttachment: {
    view: KEPT,
    depthClearValue: KEPT,
    depthLoadOp: KEPT,
    depthStoreOp: KEPT,
    depthReadOnly: KEPT,
    stencilClearValue: KEPT,
    stencilLoadOp: KEPT,
    stencilStoreOp: KEPT,
    stencilReadOnly: KEPT,
  },
  occlusionQuerySet: KEPT,
  timestampWrites: timestamps,
  maxDrawCount: KEPT,
}
const computePass: Table<GPUComputePassDescriptor> = { label: KEPT, timestampWrites: timestamps }
const origin2: Table<GPUOrigin2DDict> = { x: KEPT, y: KEPT }
const origin3: Table<GPUOrigin3DDict> = { x: KEPT, y: KEPT, z: KEPT }
const extent: Table<GPUExtent3DDict> = { width: KEPT, height: KEPT, depthOrArrayLayers: KEPT }
const layout: Table<GPUTexelCopyBufferLayout> = {
  offset: KEPT,
  bytesPerRow: KEPT,
  rowsPerImage: KEPT,
}
const bufferSide: Table<GPUTexelCopyBufferInfo> = { ...layout, buffer: KEPT }
const textureSide: Table<GPUTexelCopyTextureInfo> = {
  texture: KEPT,
  mipLevel: KEPT,
  origin: origin3,
  aspect: KEPT,
}
const image: Table<GPUCopyExternalImageSourceInfo> = { source: KEPT, origin: origin2, flipY: KEPT }
const imageSide: Table<GPUCopyExternalImageDestInfo> = {
  ...textureSide,
  colorSpace: KEPT,
  premultipliedAlpha: KEPT,
}
const groupLayout: Table<GPUBindGroupLayoutDescriptor> = {
  label: KEPT,
  entries: {
    binding: KEPT,
    visibility: KEPT,
    buffer: { type: KEPT, hasDynamicOffset: KEPT, minBindingSize: KEPT },
    sampler: { type: KEPT },
    texture: { sampleType: KEPT, viewDimension: KEPT, multisampled: KEPT },
    storageTexture: { access: KEPT, format: KEPT, viewDimension: KEPT },
    externalTexture: {},
  },
}
const pipelineLayout: Table<GPUPipelineLayoutDescriptor> = {
  label: KEPT,
  bindGroupLayouts: KEPT,
  immediateSize: KEPT,
}
const bufferBinding: Table<GPUBufferBinding> = { buffer: KEPT, offset: KEPT, size: KEPT }
const group: Table<GPUBindGroupDescriptor> = {
  label: KEPT,
  layout: KEPT,
  entries: { binding: KEPT, resource: [bufferBinding, 'buffer'] },
}
const stage: Table<GPUProgrammableStage> = { module: KEPT, entryPoint: KEPT, constants: RECORD }
const blend: Table<GPUBlendComponent> = { operation: KEPT, srcFactor: KEPT, dstFactor: KEPT }
const face: Table<GPUStencilFaceState> = {
  compare: KEPT,
  failOp: KEPT,
  depthFailOp: KEPT,
  passOp: KEPT,
}
const renderPipeline: Table<GPURenderPipelineDescriptor> = {
  label: KEPT,
  layout: KEPT,
  vertex: {
    ...stage,
    buffers: {
      arrayStride: KEPT,
      stepMode: KEPT,
      attributes: { format: KEPT, offset: KEPT, shaderLocation: KEPT },
    },
  },
  primitive: {
    topology: KEPT,
    stripIndexFormat: KEPT,
    frontFace: KEPT,
    cullMode: KEPT,
    unclippedDepth: KEPT,
  },
  depthStencil: {
    format: KEPT,
    depthWriteEnabled: KEPT,
    depthCompare: KEPT,
    stencilFront: face,
    stencilBack: face,
    stencilReadMask: KEPT,
    stencilWriteMask: KEPT,
    depthBias: KEPT,
    depthBiasSlopeScale: KEPT,
    depthBiasClamp: KEPT,
  },
  multisample: { count: KEPT, mask: KEPT, alphaToCoverageEnabled: KEPT },
  fragment: {
    ...stage,
    targets: { format: KEPT, blend: { color: blend, alpha: blend }, writeMask: KEPT },
  },
}
const compute: Table<GPUComputePipelineDescriptor> = { label: KEPT, layout: KEPT, compute: stage }
const texture: Table<GPUTextureDescriptor> = {
  label: KEPT,
  size: extent,
  mipLevelCount: KEPT,
  sampleCount: KEPT,
  dimension: KEPT,
  format: KEPT,
  usage: KEPT,
  viewFormats: KEPT,
  textureBindingViewDimension: KEPT,
}
const querySet: Table<GPUQuerySetDescriptor> = { label: KEPT, type: KEPT, count: KEPT }
const buffer: Table<GPUBufferDescriptor> = {
  label: KEPT,
  size: KEPT,
  usage: KEPT,
  mappedAtCreation: KEPT,
}
const bundle: Table<GPURenderBundleEncoderDescriptor> = {
  label: KEPT,
  colorFormats: KEPT,
  depthStencilFormat: KEPT,
  sampleCount: KEPT,
  depthReadOnly: KEPT,
  stencilReadOnly: KEPT,
}
const shaderModule: Table<GPUShaderModuleDescriptor> = {
  label: KEPT,
  code: KEPT,
  compilationHints: { entryPoint: KEPT, layout: KEPT },
}
const sampler: Table<GPUSamplerDescriptor> = {
  label: KEPT,
  addressModeU: KEPT,
  addressModeV: KEPT,
  addressModeW: KEPT,
  magFilter: KEPT,
  minFilter: KEPT,
  mipmapFilter: KEPT,
  lodMinClamp: KEPT,
  lodMaxClamp: KEPT,
  compare: KEPT,
  maxAnisotropy: KEPT,
}
const view: Table<GPUTextureViewDescriptor> = {
  label: KEPT,
  format: KEPT,
  dimension: KEPT,
  usage: KEPT,
  aspect: KEPT,
  baseMipLevel: KEPT,
  mipLevelCount: KEPT,
  baseArrayLayer: KEPT,
  arrayLayerCount: KEPT,
  swizzle: KEPT,
}

type Pass = GPURenderPassEncoder

/** Every call the kit takes the arguments of — the device's, a texture's views, the queue's, an
 *  encoder's, a pass's and a bundle encoder's — with the shape of each argument, or none where a
 *  device keeps every one (`kept`). A name is one call on every kit object. */
export const CALLS = {
  ...kept<GPUComputePassEncoder>('dispatchWorkgroups', 'dispatchWorkgroupsIndirect'),
  ...kept<GPUComputePassEncoder>('setPipeline', 'end'),
  ...kept<Pass>('setPipeline', 'setVertexBuffer', 'setIndexBuffer', 'setScissorRect'),
  ...kept<Pass>('draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect', 'setViewport'),
  ...kept<Pass>('pushDebugGroup', 'popDebugGroup', 'insertDebugMarker', 'executeBundles', 'end'),
  ...kept<Pass>('beginOcclusionQuery', 'endOcclusionQuery'),
  ...kept<GPUCommandEncoder>('clearBuffer', 'copyBufferToBuffer', 'resolveQuerySet'),
  ...kept<GPUQueue>('submit', 'onSubmittedWorkDone'),
  ...kept<GPUDevice>('destroy'),
  ...({ setBindGroup: [KEPT, KEPT, LIST, KEPT, KEPT] } satisfies Calls<GPUBindingCommandsMixin>),
  ...({ setBlendConstant: [colour] } satisfies Calls<Pass>),
  ...({
    beginRenderPass: [renderPass],
    beginComputePass: [computePass],
    copyBufferToTexture: [bufferSide, textureSide, extent],
    copyTextureToBuffer: [textureSide, bufferSide, extent],
    copyTextureToTexture: [textureSide, textureSide, extent],
    finish: [labelled],
  } satisfies Calls<GPUCommandEncoder>),
  ...({
    writeBuffer: [KEPT, KEPT, BYTES, KEPT, KEPT],
    writeTexture: [textureSide, BYTES, layout, extent],
    copyExternalImageToTexture: [image, imageSide, extent],
  } satisfies Calls<GPUQueue>),
  ...({ createView: [view] } satisfies Calls<GPUTexture>),
  ...({
    createBuffer: [buffer],
    createTexture: [texture],
    createSampler: [sampler],
    createQuerySet: [querySet],
    createShaderModule: [shaderModule],
    createBindGroupLayout: [groupLayout],
    createPipelineLayout: [pipelineLayout],
    createBindGroup: [group],
    createRenderPipeline: [renderPipeline],
    createRenderPipelineAsync: [renderPipeline],
    createComputePipeline: [compute],
    createComputePipelineAsync: [compute],
    createRenderBundleEncoder: [bundle],
    createCommandEncoder: [labelled],
  } satisfies Calls<GPUDevice>),
}
