import {
  autoLayoutGroups,
  layoutProblems,
} from '../../../packages/sdk-browser/src/gpu/core/wgslLayoutMatch.fixture.ts'
import { BUFFER, READ_WRITE_FORMATS, TEXTURE, isStorageFormat, type Features } from './formats.ts'
import type { BufferInfo } from './bufferRules.ts'
import type { ViewInfo } from './textureRules.ts'

import { checkStageLimits, limitOf } from './limitRules.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

/**
 * The binding rules a device validates when a layout, a group or a pipeline layout is made, as the
 * kit's devices check them (`validation.ts`): a storage texture's format is one WebGPU stores to,
 * read-write access only on the 32-bit single-channel formats; a group binds every entry of its
 * layout once and no other — a binding its layout lacks named as the device names it —, each
 * with a resource of the entry's kind — a buffer with the entry's usage
 * at an aligned offset, a view with texture or storage binding in its usage (a storage view in the
 * entry's format, one mip), a sampler —; a layout, and a pipeline layout over all its groups,
 * holds no more groups, and no stage more bindings of a kind, than the device's limits: those its
 * test granted, WebGPU's defaults otherwise. A group over a layout that is no descriptor (`{}`),
 * or a resource the kit did not make, is not checked.
 */

type Entry = GPUBindGroupLayoutEntry

/** The features of a device that grants none. */
const NO_FEATURES: Features = { has: () => false }

export function checkLayout(
  descriptor: GPUBindGroupLayoutDescriptor,
  limits?: Record<string, number>,
  features: Features = NO_FEATURES,
) {
  for (const entry of [...(descriptor.entries ?? [])] as Entry[]) {
    const storage = entry.storageTexture
    if (!storage) continue
    const where = `[BindGroupLayout "${descriptor.label ?? ''}"] binding ${entry.binding}`
    if (!isStorageFormat(storage.format, features))
      throw new Error(`${where}: ${storage.format} is not a storage texture format`)
    if (storage.access === 'read-write' && !READ_WRITE_FORMATS.has(storage.format))
      throw new Error(`${where}: ${storage.format} cannot be bound read-write`)
  }
  checkStageLimits(`[BindGroupLayout "${descriptor.label ?? ''}"]`, [descriptor], limits)
}

/** What a group's resource is, when the kit made it: a buffer bound at `offset`, `size` bytes, a
 *  texture view, or a sampler. */
export type Bound =
  | { kind: 'buffer'; info: BufferInfo; offset: number; size?: number }
  | { kind: 'view'; info: ViewInfo }
  | { kind: 'sampler' }

/** The kind of resource a layout entry takes: a texture, storage or external entry takes a view. */
const kindOf = (entry: Entry) => (entry.buffer ? 'buffer' : entry.sampler ? 'sampler' : 'view')

function checkBinding(
  where: string,
  entry: Entry,
  bound: Bound,
  limits?: Record<string, number>,
  features: Features = NO_FEATURES,
) {
  const kind = kindOf(entry)
  if (bound.kind !== kind) throw new Error(`${where}: a ${bound.kind} bound to a ${kind} entry`)
  if (bound.kind === 'buffer') {
    const uniform = (entry.buffer!.type ?? 'uniform') === 'uniform'
    const flag = uniform ? BUFFER.UNIFORM : BUFFER.STORAGE,
      { info, offset } = bound
    if (!(info.usage & flag))
      throw new Error(`${where}: usage ${info.usage} lacks ${uniform ? 'Uniform' : 'Storage'}`)
    const align = uniform
      ? limitOf('minUniformBufferOffsetAlignment', limits)
      : limitOf('minStorageBufferOffsetAlignment', limits)
    if (offset % align) throw new Error(`${where}: offset ${offset} not aligned to ${align}`)
    const size = bound.size ?? info.size - offset
    if (!(size > 0 && offset + size <= info.size))
      throw new Error(`${where}: ${offset}+${size} bytes of a ${info.size}-byte buffer`)
    if (!uniform && size % 4) throw new Error(`${where}: storage binding of ${size} bytes`)
    const max = limitOf('maxUniformBufferBindingSize', limits)
    if (uniform && size > max)
      throw new Error(`${where}: a uniform binding of ${size} > ${max} bytes`)
  } else if (bound.kind === 'view') {
    const { usage, format, mips } = bound.info,
      storage = entry.storageTexture
    const [flag, word] = storage
      ? [TEXTURE.STORAGE_BINDING, 'StorageBinding']
      : [TEXTURE.TEXTURE_BINDING, 'TextureBinding']
    if (!(usage & flag)) throw new Error(`${where}: the view's usage ${usage} lacks ${word}`)
    if (storage && (format !== storage.format || !isStorageFormat(format, features)))
      throw new Error(`${where}: a ${format} view bound as a ${storage.format} storage texture`)
    if (storage && mips !== 1) throw new Error(`${where}: a storage view of ${mips} mips`)
  }
}

export function checkGroup(
  descriptor: GPUBindGroupDescriptor,
  resolve: (resource: unknown) => Bound | undefined = () => undefined,
  limits?: Record<string, number>,
  features: Features = NO_FEATURES,
) {
  const layout = descriptor.layout as unknown as { label?: string; entries?: Entry[] }
  if (!layout?.entries) return
  const where = `[BindGroup over "${layout.label ?? ''}"]`
  const held = new Map(layout.entries.map((entry) => [entry.binding, entry]))
  const entries = [...descriptor.entries],
    given = new Set<number>()
  // In the device's own words and order: a count other than the layout's, then each entry where it
  // stands, when its binding is one the layout lacks or one a previous entry took. As many entries,
  // none of them twice: every binding of the layout is given.
  if (entries.length !== held.size)
    throw new Error(
      `${where}: Number of entries (${entries.length}) did not match the expected number of entries (${held.size})`,
    )
  for (let at = 0; at < entries.length; at++) {
    const { binding, resource } = entries[at]!
    const entry = held.get(binding)
    if (!entry)
      throw new Error(
        `${where}: in entries[${at}], binding index ${binding} not present in the bind group layout`,
      )
    if (given.has(binding))
      throw new Error(
        `${where}: in entries[${at}], binding index ${binding} already used by a previous entry`,
      )
    given.add(binding)
    const bound = resolve(resource)
    if (bound) checkBinding(`${where} binding ${binding}`, entry, bound, limits, features)
  }
}

export function checkPipelineLayout(
  descriptor: GPUPipelineLayoutDescriptor,
  limits?: Record<string, number>,
) {
  const where = `[PipelineLayout "${descriptor.label ?? ''}"]`
  const groups = [...descriptor.bindGroupLayouts],
    maxGroups = limitOf('maxBindGroups', limits)
  if (groups.length > maxGroups)
    throw new Error(`${where}: ${groups.length} bind groups exceed the limit (${maxGroups}).`)
  checkStageLimits(where, groups, limits)
  const dynamic = { uniform: 0, storage: 0 }
  for (const layout of groups) {
    const entries = (layout as unknown as { entries?: Iterable<Entry> } | null)?.entries
    for (const entry of [...(entries ?? [])])
      if (entry.buffer?.hasDynamicOffset)
        dynamic[(entry.buffer.type ?? 'uniform') === 'uniform' ? 'uniform' : 'storage']++
  }
  for (const [kind, limit] of [
    ['uniform', 'maxDynamicUniformBuffersPerPipelineLayout'],
    ['storage', 'maxDynamicStorageBuffersPerPipelineLayout'],
  ] as const) {
    const max = limitOf(limit, limits)
    if (dynamic[kind] > max)
      throw new Error(
        `${where}: ${dynamic[kind]} dynamic ${kind} buffers exceed the limit (${max}).`,
      )
  }
}

type Stage = { module?: { code?: string }; entryPoint?: string }

/** The stages of a pipeline whose text the kit holds: its code and entry point each. */
const written = (stages: readonly (Stage | undefined)[]) =>
  stages.flatMap((stage) =>
    typeof stage?.module?.code === 'string' && stage.entryPoint
      ? [{ code: stage.module.code, entryPoint: stage.entryPoint }]
      : [],
  )

/**
 * What WebGPU refuses of a pipeline whose layout is its own: a binding its entry points read that the layout lacks, or holds of
 * another kind, type, format or dimension, or hides from the stage that reads it. The texts of the shader modules
 * are read for the groups and bindings each entry point names (`layoutProblems`). A layout of `'auto'` is the one those bindings
 * make (`autoLayoutGroups`), which the device counts against its `limits` as it counts a layout it is handed (`checkPipelineLayout`).
 */
export function checkPipelineShaders(
  descriptor: {
    label?: string
    layout?: unknown
    vertex?: Stage
    fragment?: Stage
    compute?: Stage
  },
  limits?: Record<string, number>,
) {
  const stages = written([descriptor.vertex, descriptor.fragment, descriptor.compute])
  const layout = descriptor.layout as
    | { bindGroupLayouts?: Iterable<{ entries?: Iterable<GPUBindGroupLayoutEntry> }> }
    | string
    | undefined
  if (layout === 'auto') {
    const bindGroupLayouts = autoLayoutGroups(stages) as unknown as GPUBindGroupLayout[]
    return checkPipelineLayout(
      { label: `auto ${descriptor.label ?? ''}`, bindGroupLayouts },
      limits,
    )
  }
  if (!layout || typeof layout === 'string' || !layout.bindGroupLayouts) return
  const groups = [...layout.bindGroupLayouts].map((group) =>
    group?.entries ? [...group.entries] : undefined,
  )
  const problems: string[] = []
  for (const { code, entryPoint } of stages)
    appendAll(problems, layoutProblems(code, groups, entryPoint))
  if (problems.length)
    throw new Error(`[Pipeline "${descriptor.label ?? ''}"]: ${problems.join('; ')}.`)
}
