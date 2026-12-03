/**
 * The limits a device holds and the per-stage counts a layout takes of them, as the kit's devices
 * check them (`bindRules.ts`, `pipelineRules.ts`): a fake device's limits are those its test granted,
 * WebGPU's defaults otherwise — 16 sampled textures, 8 storage buffers, 4 storage textures a stage,
 * 8 colour targets of 32 bytes a sample, 16 inter-stage variables, 256 invocations a workgroup.
 */

type Entry = GPUBindGroupLayoutEntry

/** Every limit WebGPU grants a device that asks for none, at its default: the specification's
 *  table (WebGPU, Candidate Recommendation Draft of 15 September 2026, § 3.6.2 "Limits"), in its
 *  order. A limit the type of a device's limits names and this table lacks fails the type check. */
export const WEBGPU_DEFAULT_LIMITS = {
  maxTextureDimension1D: 8192,
  maxTextureDimension2D: 8192,
  maxTextureDimension3D: 2048,
  maxTextureArrayLayers: 256,
  maxBindGroups: 4,
  maxBindGroupsPlusVertexBuffers: 24,
  maxImmediateSize: 64,
  maxBindingsPerBindGroup: 1000,
  maxDynamicUniformBuffersPerPipelineLayout: 8,
  maxDynamicStorageBuffersPerPipelineLayout: 4,
  maxSampledTexturesPerShaderStage: 16,
  maxSamplersPerShaderStage: 16,
  maxStorageBuffersPerShaderStage: 8,
  maxStorageBuffersInVertexStage: 8,
  maxStorageBuffersInFragmentStage: 8,
  maxStorageTexturesPerShaderStage: 4,
  maxStorageTexturesInVertexStage: 4,
  maxStorageTexturesInFragmentStage: 4,
  maxUniformBuffersPerShaderStage: 12,
  maxUniformBufferBindingSize: 65536,
  maxStorageBufferBindingSize: 134_217_728,
  minUniformBufferOffsetAlignment: 256,
  minStorageBufferOffsetAlignment: 256,
  maxVertexBuffers: 8,
  maxBufferSize: 268_435_456,
  maxVertexAttributes: 16,
  maxVertexBufferArrayStride: 2048,
  maxInterStageShaderVariables: 16,
  maxColorAttachments: 8,
  maxColorAttachmentBytesPerSample: 32,
  maxComputeWorkgroupStorageSize: 16384,
  maxComputeInvocationsPerWorkgroup: 256,
  maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupSizeY: 256,
  maxComputeWorkgroupSizeZ: 64,
  maxComputeWorkgroupsPerDimension: 65535,
} satisfies Record<Exclude<keyof GPUSupportedLimits, '__brand'>, number>
export type CountedLimit = keyof typeof WEBGPU_DEFAULT_LIMITS

/**
 * The limits a kit device lists, its test having granted `granted`: every one of WebGPU's, the
 * granted value where there is one, the default otherwise (`WEBGPU_DEFAULT_LIMITS`) — but for those
 * a device holds by the others where they are not granted themselves: a storage binding no larger
 * than the largest buffer, and each stage's own storage counts the shader stages' counts, as a
 * device made with the core features and limits holds them (the specification's device creation).
 */
export function deviceLimits(granted: Readonly<Record<string, number>> = {}) {
  const limits = { ...WEBGPU_DEFAULT_LIMITS, ...granted }
  const held: Record<string, number> = {
    maxStorageBufferBindingSize: Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize),
    maxStorageBuffersInVertexStage: limits.maxStorageBuffersPerShaderStage,
    maxStorageBuffersInFragmentStage: limits.maxStorageBuffersPerShaderStage,
    maxStorageTexturesInVertexStage: limits.maxStorageTexturesPerShaderStage,
    maxStorageTexturesInFragmentStage: limits.maxStorageTexturesPerShaderStage,
  }
  for (const [name, value] of Object.entries(held))
    if (granted[name] === undefined) limits[name as CountedLimit] = value
  return limits
}

/** A limit as the device holds it: the one its test granted, WebGPU's default otherwise. */
export const limitOf = (name: CountedLimit, limits?: Record<string, number>) =>
  limits?.[name] ?? WEBGPU_DEFAULT_LIMITS[name]

/** The per-stage counts an entry takes, with the words a device names them by; an external
 *  texture takes four planes, their sampler and their parameters. */
function stageCounts(entry: Entry): [CountedLimit, string, number][] {
  if (entry.texture) return [['maxSampledTexturesPerShaderStage', 'sampled textures', 1]]
  if (entry.sampler) return [['maxSamplersPerShaderStage', 'samplers', 1]]
  if (entry.storageTexture) return [['maxStorageTexturesPerShaderStage', 'storage textures', 1]]
  if (entry.buffer)
    return (entry.buffer.type ?? 'uniform') === 'uniform'
      ? [['maxUniformBuffersPerShaderStage', 'uniform buffers', 1]]
      : [['maxStorageBuffersPerShaderStage', 'storage buffers', 1]]
  if (entry.externalTexture)
    return [
      ['maxSampledTexturesPerShaderStage', 'sampled textures', 4],
      ['maxSamplersPerShaderStage', 'samplers', 1],
      ['maxUniformBuffersPerShaderStage', 'uniform buffers', 1],
    ]
  return []
}

const STAGES: [GPUShaderStageFlags, string][] = [
  [1, 'Vertex'],
  [2, 'Fragment'],
  [4, 'Compute'],
]

/** Each stage's count of each kind over the groups of a pipeline layout, by limit name. */
export function stageBindingCounts(descriptor: GPUPipelineLayoutDescriptor) {
  const counts = new Map<string, { limit: CountedLimit; kind: string; count: number }>()
  for (const layout of [...descriptor.bindGroupLayouts]) {
    const entries = (layout as unknown as { entries?: Iterable<Entry> } | null)?.entries
    for (const entry of [...(entries ?? [])])
      for (const [limit, kind, count] of stageCounts(entry))
        for (const [bit, stage] of STAGES) {
          if (!(entry.visibility & bit)) continue
          const key = `${limit} ${stage}`
          const held = counts.get(key) ?? { limit, kind: `${kind} in the ${stage}`, count: 0 }
          counts.set(key, { ...held, count: held.count + count })
        }
  }
  return [...counts.values()]
}

/** No stage of `groups` — layouts, or their descriptors — binds more of a kind than the limit. */
export function checkStageLimits(
  where: string,
  groups: Iterable<unknown>,
  limits?: Record<string, number>,
) {
  const bindGroupLayouts = [...groups] as GPUBindGroupLayout[]
  for (const { limit, kind, count } of stageBindingCounts({ bindGroupLayouts })) {
    const max = limitOf(limit, limits)
    if (count > max)
      throw new Error(
        `${where}: the number of ${kind} stage (${count}) exceeds the maximum per-stage limit (${max}).`,
      )
  }
}
