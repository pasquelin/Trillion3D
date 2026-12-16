/** `GPUShaderStage.COMPUTE`, written in the clear: the bind entries are also read from Node, without that global. */
export const COMPUTE = 4

/** The layout of a buffer binding of `type`, past its number and stage: what a layout table holds
 *  per binding, and what every buffer entry below is made of. */
export const bufferLayout = (type: GPUBufferBindingType) => ({ buffer: { type } })
/** The layout of a sampled texture binding, past its number and stage. */
export const textureLayout = (
  sampleType: GPUTextureSampleType,
  viewDimension: GPUTextureViewDimension = '2d',
) => ({ texture: { sampleType, viewDimension } })

/** A read-only storage texture binding of `format`, read by load alone (`loadOnlyTarget`): none of
 *  the sixteen sampled textures of a stage is spent on it. */
export const storageTextureLayout = (
  format: GPUTextureFormat,
  viewDimension: GPUTextureViewDimension = '2d',
) => ({ storageTexture: { access: 'read-only' as GPUStorageTextureAccess, format, viewDimension } })

/** A buffer binding of `type` at `binding` in a layout, seen by `visibility` (the compute stage by
 *  default): the one writing of the entry every layout of a kernel repeats. */
export const computeBufferEntry = (
  binding: number,
  type: GPUBufferBindingType,
  visibility = COMPUTE,
): GPUBindGroupLayoutEntry => ({ binding, visibility, ...bufferLayout(type) })

/** A storage buffer binding at `binding` in a layout, writable or read-only, seen by the compute stage. */
export const computeStorageEntry = (binding: number, writable: boolean) =>
  computeBufferEntry(binding, writable ? 'storage' : 'read-only-storage')

/** The storage buffer entries of a kernel whose bindings are named by `bindings` (name → binding):
 *  `read` a read-only one and `write` a writable one, by shader name, seen by `stage` (the compute
 *  stage by default). */
export const storageEntries = <Name extends string>(bindings: Record<Name, number>) => ({
  read: (name: Name, stage = COMPUTE) =>
    computeBufferEntry(bindings[name], 'read-only-storage', stage),
  write: (name: Name, stage = COMPUTE) => computeBufferEntry(bindings[name], 'storage', stage),
})

/** A uniform buffer binding at `binding` in a layout, seen by `visibility` (the compute stage by
 *  default): read at a dynamic offset when `hasDynamicOffset`, `minBindingSize` bytes at least. */
export const computeUniformEntry = (
  binding: number,
  {
    hasDynamicOffset,
    minBindingSize,
  }: { hasDynamicOffset?: boolean; minBindingSize?: number } = {},
  visibility = COMPUTE,
): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  buffer: {
    type: 'uniform',
    ...(hasDynamicOffset === undefined ? {} : { hasDynamicOffset }),
    ...(minBindingSize === undefined ? {} : { minBindingSize }),
  },
})

/** A sampled texture binding of `sampleType` and `viewDimension` at `binding` in a layout, seen by
 *  `visibility` (the compute stage by default). */
export const computeTextureEntry = (
  binding: number,
  sampleType: GPUTextureSampleType,
  viewDimension: GPUTextureViewDimension = '2d',
  visibility = COMPUTE,
): GPUBindGroupLayoutEntry => ({ binding, visibility, ...textureLayout(sampleType, viewDimension) })

/** A sampler binding of `type` (filtering by default) at `binding` in a layout, seen by
 *  `visibility` (the compute stage by default). */
export const computeSamplerEntry = (
  binding: number,
  type: GPUSamplerBindingType = 'filtering',
  visibility = COMPUTE,
): GPUBindGroupLayoutEntry => ({ binding, visibility, sampler: { type } })

/** A storage texture binding of `format` at `binding` in a layout, `access` (written only by
 *  default) through a `viewDimension` view, seen by `visibility` (the compute stage by default). */
export const computeStorageTextureEntry = (
  binding: number,
  format: GPUTextureFormat,
  access: GPUStorageTextureAccess = 'write-only',
  viewDimension: GPUTextureViewDimension = '2d',
  visibility = COMPUTE,
): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  storageTexture: { access, format, viewDimension },
})

/** A binding of the whole of `buffer`: how a bind group names a buffer. */
export const wholeBuffer = (buffer: GPUBuffer): GPUBufferBinding => ({ buffer })

/** The layout or bind group entries `entries` less those at `left`: what a stage reads of a group it shares the bindings of, for a stage
 *  binds as many as a device allows, unread or not. */
export const withoutBindings = <Entry extends { binding: number }>(
  entries: readonly Entry[],
  left: readonly number[],
) => entries.filter(({ binding }) => !left.includes(binding))

/**
 * Bind-group entries of a group whose bindings are named by `bindings` (name → binding): each
 * resource — a buffer, a view, a sampler — lands at the binding of its shader name, whatever order
 * the caller lists them in; a name the caller leaves out is bound by none.
 */
export const namedEntries = <Name extends string>(
  bindings: Record<Name, number>,
  resources: Partial<Record<Name, GPUBindingResource>>,
): GPUBindGroupEntry[] =>
  (Object.keys(resources) as Name[]).map((name) => ({
    binding: bindings[name],
    resource: resources[name]!,
  }))

/** The bind group of `layout` whose resources land at the bindings `bindings` name (`namedEntries`),
 *  labelled `label` when it is, the entries `first` — a uniform every pass of a family binds — before
 *  them. */
export const namedGroup = <Name extends string>(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  bindings: Record<Name, number>,
  resources: Partial<Record<Name, GPUBindingResource>>,
  label?: string,
  first: GPUBindGroupEntry[] = [],
) =>
  device.createBindGroup({
    ...(label && { label }),
    layout,
    entries: [...first, ...namedEntries(bindings, resources)],
  })

/** Bind-group entries of `resources` in their order, the first at binding `first`, each next one a
 *  binding further: the group of a shader that numbers its bindings as it lists them. */
export const sequentialEntries = (
  resources: readonly GPUBindingResource[],
  first = 0,
): GPUBindGroupEntry[] => resources.map((resource, at) => ({ binding: first + at, resource }))

/** The bind group of `layout` over `resources` in their order from binding 0
 *  (`sequentialEntries`). */
export const sequentialGroup = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  resources: readonly GPUBindingResource[],
) => device.createBindGroup({ layout, entries: sequentialEntries(resources) })

/** The bind group of a pass whose layout the pipeline derives — a screen pass's, or any render or
 *  compute pass's —: `resources` at the bindings 0, 1, 2... of `pipeline`'s group `index`
 *  (`sequentialGroup`). */
export const pipelineGroup = (
  device: GPUDevice,
  pipeline: GPUComputePipeline | GPURenderPipeline,
  resources: readonly GPUBindingResource[],
  index = 0,
) => sequentialGroup(device, pipeline.getBindGroupLayout(index), resources)

/** Layout entries of buffers of `types`, in their order from binding 0, seen by the compute stage:
 *  the layout of a kernel that binds buffers alone and numbers them as it lists them. */
export const computeBufferEntries = (types: readonly GPUBufferBindingType[]) =>
  types.map((type, binding) => computeBufferEntry(binding, type))

/** Bind-group entries of `buffers`, whole, in their order from binding 0: the group of a
 *  `computeBufferEntries` layout. */
export const bufferEntries = (buffers: readonly GPUBuffer[]) =>
  sequentialEntries(buffers.map((buffer) => ({ buffer })))

/** The bind group layout of each program of `layouts`, named `label` and the program's name. */
export const layoutsOf = <Name extends string>(
  device: GPUDevice,
  label: string,
  layouts: Record<Name, readonly GPUBindGroupLayoutEntry[]>,
) =>
  Object.fromEntries(
    Object.entries<readonly GPUBindGroupLayoutEntry[]>(layouts).map(([name, entries]) => [
      name,
      device.createBindGroupLayout({ label: `${label} ${name}`, entries: [...entries] }),
    ]),
  ) as Record<Name, GPUBindGroupLayout>
