import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { allStarted, startedComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { SORT_BINDINGS, SORT_TRACES_WGSL } from '../translucency/sortWgsl.ts'
import type { LitListKernels, LitListResources } from '../../rays/hit/listPasses.ts'
import { LIT_COMPACT_BINDINGS as C, LIT_MATERIAL_FORMAT, litCompactProgram } from './litWgsl.ts'

const SORT_ENTRIES = ['sortTracesByMaterial'] as const

/**
 * The layouts of the compaction's entries, each binding what it reads or writes alone: the pass that is dispatched from `args` (the sort, the copy, the two lit passes) never has it bound as storage,
 * a buffer being refused as an indirect argument and a writable storage binding of one dispatch.
 */
const compactLayoutOf = (device: GPUDevice, label: string, entries: GPUBindGroupLayoutEntry[]) =>
  device.createBindGroupLayout({ label: `Trillion3D reflection hit shading ${label}`, entries })

/** The layout of `litCompact`'s group 0: its parameters, the rays sent whole to the scene's triangles, the hits, the list it fills and the materials' texture. */
export const litCompactLayout = oncePerDevice((device: GPUDevice) =>
  compactLayoutOf(device, 'compaction', [
    computeUniformEntry(C.params),
    computeBufferEntry(C.pending, 'read-only-storage'),
    computeBufferEntry(C.hits, 'read-only-storage'),
    computeBufferEntry(C.list, 'storage'),
    computeStorageTextureEntry(C.materials, LIT_MATERIAL_FORMAT, 'write-only'),
  ]),
)

/** @internal The layout of `litDispatch`'s group 0: the list it counts and the arguments it writes. */
export const litDispatchLayout = oncePerDevice((device: GPUDevice) =>
  compactLayoutOf(device, 'dispatch', [
    computeBufferEntry(C.list, 'storage'),
    computeBufferEntry(C.args, 'storage'),
  ]),
)

/** @internal The layout of `litCopy`'s group 0: the list it hands on and the sorted copy it fills. */
export const litCopyLayout = oncePerDevice((device: GPUDevice) =>
  compactLayoutOf(device, 'copy', [
    computeBufferEntry(C.list, 'storage'),
    computeBufferEntry(C.sorted, 'storage'),
  ]),
)

/** @internal The layout of the sort's arguments entry (`sortTracesArgs`): the list it counts and the arguments it writes. */
export const litSortArgsLayout = oncePerDevice((device: GPUDevice) =>
  compactLayoutOf(device, 'sort arguments', [
    computeBufferEntry(SORT_BINDINGS.traces, 'read-only-storage'),
    computeBufferEntry(SORT_BINDINGS.args, 'storage'),
  ]),
)

/** @internal The layout of the sort (`sortTracesByMaterial`): the list, the sorted copy it fills and the materials' texture. */
export const litSortLayout = oncePerDevice((device: GPUDevice) =>
  compactLayoutOf(device, 'sort', [
    computeBufferEntry(SORT_BINDINGS.traces, 'read-only-storage'),
    computeBufferEntry(SORT_BINDINGS.sorted, 'storage'),
    computeTextureEntry(SORT_BINDINGS.materials, 'uint'),
  ]),
)

/** The module of the compaction's entries (`litCompactProgram`): its code never changes, so a device compiles it once for every host, format and set of graph masks. */
const litCompactModule = oncePerDevice((device: GPUDevice) =>
  device.createShaderModule({ label: 'Trillion3D hit shading list', code: litCompactProgram() }),
)

/** The reflections' entries over the compaction's layout (`litCompactLayout`), compiled once a device and entry: the compaction (`litCompact`), and the
 *  emptying of the list's count by a pass (`litReset`), which only a round of the own rays dispatches (`LitListKernels.reset`), bound with the compaction's group. */
export const litCompactStages = oncePerDeviceKey(
  (device: GPUDevice, entry: 'litCompact' | 'litReset') =>
    startedComputeStages(
      device,
      `Trillion3D reflection hit shading ${entry === 'litCompact' ? 'compaction' : 'reset'}`,
      device.createPipelineLayout({ bindGroupLayouts: [litCompactLayout(device)] }),
      litCompactModule(device),
      [entry],
    ),
)

/**
 * The stages that work on a list of traces to light, whatever the host that filled it: the arguments of the passes that follow, the unsorted hand-over, and the sort by material (`sortWgsl.ts`) with its arguments.
 * `litCompactModule` holds the first two, the sort's module is made here. Each reads or writes the buffers of its own layout alone. Their code and layouts never change: a device compiles them once, for every host, format and set of graph masks.
 */
export const litListStages = oncePerDevice((device: GPUDevice) => {
  const label = 'Trillion3D hit shading list'
  const compactModule = litCompactModule(device)
  const stages = (
    name: string,
    layout: GPUBindGroupLayout,
    module: GPUShaderModule,
    entry: string,
  ) =>
    startedComputeStages(
      device,
      `${label} ${name}`,
      device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      module,
      [entry],
    )
  const sortModule = device.createShaderModule({ label: `${label} sort`, code: SORT_TRACES_WGSL })
  const dispatch = stages('dispatch', litDispatchLayout(device), compactModule, 'litDispatch')
  const copy = stages('copy', litCopyLayout(device), compactModule, 'litCopy')
  const sortArgs = stages('sort arguments', litSortArgsLayout(device), sortModule, 'sortTracesArgs')
  const sort = stages('sort', litSortLayout(device), sortModule, SORT_ENTRIES[0])
  return {
    all: [dispatch, copy, sortArgs, sort],
    get dispatch() {
      return dispatch.pipelineOf('litDispatch')
    },
    get copy() {
      return copy.pipelineOf('litCopy')
    },
    get sortArgs() {
      return sortArgs.pipelineOf('sortTracesArgs')
    },
    get sort() {
      return sort.pipelineOf('sortTracesByMaterial')
    },
  }
})

/** The layout of a host's pass, made once a device: group 0 of the pass named `label` for the host `host`, from `entries`. */
export const litHostLayoutOf = (
  host: string,
  label: string,
  entries: () => GPUBindGroupLayoutEntry[],
) =>
  oncePerDevice((device: GPUDevice) =>
    device.createBindGroupLayout({
      label: `Trillion3D ${host} hit shading ${label}`,
      entries: entries(),
    }),
  )

/** One pass of a host's hit shading: its bind group layouts, the text of its module and the entries compiled from it. */
export interface LitHostPass<E extends string = string> {
  readonly name: string
  readonly layouts: GPUBindGroupLayout[]
  readonly module: GPUShaderModule
  readonly entries: readonly E[]
  readonly constants?: Record<string, number>
}

/** The stages of a pass already compiled, which a host that shares a pass between its kernel sets hands in place of the pass. */
export type LitHostStages<E extends string = string> = ReturnType<typeof startedComputeStages<E>>

/**
 * THE PASSES OF A HOST'S HIT SHADING over a list of the hits to light, compiled together off the frame: the host's compaction, `litListStages` (the arguments, the unsorted hand-over, the sort by material), the host's first pass and its second. The stages are
 * read through `pipelineOf` once `ready`.
 */
export function litListKernels<C extends string, D extends string, F extends string>(
  device: GPUDevice,
  label: string,
  passes: {
    compact: LitHostPass<C> | LitHostStages<C>
    direct: LitHostPass<D> | LitHostStages<D>
    finish: LitHostPass<F> | LitHostStages<F>
  },
) {
  const stage = <E extends string>(p: LitHostPass<E> | LitHostStages<E>) =>
    'module' in p
      ? startedComputeStages(
          device,
          `${label} ${p.name}`,
          device.createPipelineLayout({ bindGroupLayouts: p.layouts }),
          p.module,
          p.entries,
          p.constants,
        )
      : p
  const compact = stage(passes.compact)
  const list = litListStages(device)
  const direct = stage(passes.direct)
  const finish = stage(passes.finish)
  const all = [compact, ...list.all, direct, finish]
  return {
    compact,
    list,
    direct,
    finish,
    get ready() {
      return all.every((s) => s.ready)
    },
    get pending() {
      return all.some((s) => s.pending)
    },
    /** Whether every pass is compiled, each started while it is not, no image held (`allStarted`): what a host no image waits
     *  for reads (#1677: the reflections', the bounce's). */
    started: (gate: LandingGate) => allStarted(all, gate),
  }
}

/**
 * The pipelines a host's passes read (`LitListKernels`), every host's — the probe cache's, the view probes' and the
 * reflections' —, each read once its stages are `ready`, by its entry in `entries`: the emptying of the list (`reset`) only
 * where the host runs one, from its own stages (`stages.reset`) or else from its compaction's. `own`, the host's fields
 * beside them, is joined with its getters kept.
 */
export function litPipelinesOf<
  C extends string,
  D extends string,
  F extends string,
  H extends object = Record<never, never>,
>(
  stages: {
    readonly reset?: LitHostStages<C>
    readonly compact: LitHostStages<C>
    readonly list: ReturnType<typeof litListStages>
    readonly direct: LitHostStages<D>
    readonly finish: LitHostStages<F>
  },
  entries: { readonly reset?: C; readonly compact: C; readonly direct: D; readonly finish: F },
  own?: H,
) {
  const { reset } = entries
  const pipelines: LitListKernels = {
    get reset() {
      return reset === undefined ? undefined : (stages.reset ?? stages.compact).pipelineOf(reset)
    },
    get compact() {
      return stages.compact.pipelineOf(entries.compact)
    },
    list: stages.list,
    get direct() {
      return stages.direct.pipelineOf(entries.direct)
    },
    get finish() {
      return stages.finish.pipelineOf(entries.finish)
    },
  }
  return Object.defineProperties(
    pipelines,
    Object.getOwnPropertyDescriptors(own ?? {}),
  ) as LitListKernels & H
}

/**
 * The bind groups of the list's passes over `lit`'s buffers (`litListStages`): the arguments of the dispatch, the unsorted hand-over and the sort with its arguments, which reads the material key of each entry's texel in `materials`.
 */
export function litListGroups(
  device: GPUDevice,
  lit: Pick<LitListResources, 'list' | 'sorted' | 'args'>,
  materials: GPUBindingResource,
) {
  const group = (layout: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ layout, entries })
  const listed = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } })
  return {
    dispatch: group(litDispatchLayout(device), [
      listed(C.list, lit.list),
      listed(C.args, lit.args),
    ]),
    copy: group(litCopyLayout(device), [listed(C.list, lit.list), listed(C.sorted, lit.sorted)]),
    sortArgs: group(litSortArgsLayout(device), [
      listed(SORT_BINDINGS.traces, lit.list),
      listed(SORT_BINDINGS.args, lit.args),
    ]),
    sort: group(litSortLayout(device), [
      listed(SORT_BINDINGS.traces, lit.list),
      listed(SORT_BINDINGS.sorted, lit.sorted),
      { binding: SORT_BINDINGS.materials, resource: materials },
    ]),
  }
}
