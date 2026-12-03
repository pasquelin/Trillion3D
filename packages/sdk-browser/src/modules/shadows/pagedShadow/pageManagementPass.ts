/**
 * THE PAGE MANAGEMENT CONTEXT of a shadow set (`pageManagementEncode.ts` encodes with it): every
 * kernel's pipe and its groups, the parameters' uniform slots, the cleared indirect arguments and
 * the per-page dispatcher, made once a device and stats permutation, released with the set.
 */
import { pagedShadowFilterableKernels } from './filterableWgsl.ts'
import { pagedShadowPageManagementKernels } from './pageManagementWgsl.ts'
import {
  pagedShadowComputePipe,
  type PagedShadowComputePipe,
} from '../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  COMPUTE,
  computeUniformEntry,
  sequentialEntries,
} from '../../../gpu/core/computeBindings.ts'
import type { PagedShadowPerPageBin } from './markingPass.ts'
import {
  PagedShadowPerPageDispatcher,
  pagedShadowPerPageDispatchEntries,
} from './perPageDispatch.ts'
import {
  ARGS_INIT,
  ARGS_INIT_BYTES,
  SLOT_COUNT,
} from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import {
  PAGED_SHADOW_PM_GROUP_PARAMS,
  PAGED_SHADOW_PM_GROUP_PER_PAGE,
  PAGED_SHADOW_PM_GROUP_RESOURCES,
  PAGED_SHADOW_PM_PARAMS_BYTES,
  type PagedShadowPmKernel,
  pagedShadowPoolPageKernels,
} from './poolPagesWgsl.ts'
import {
  type PagedShadowResources,
  pagedShadowBindGroupLayoutEntries,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import { uniformSlots, type UniformSlots } from '../../../session/memory/pools.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/** Options of the page management passes. */
interface PagedShadowPageManagementOptions {
  /** Stats permutation (one more storage buffer: eight at most in a kernel). Fixed at first use per
   *  `res`. */
  stats?: boolean
  /** A free page is taken by the age of its last request (`shadowCacheAllocateViaLru`). */
  lruAllocation: boolean
  /** A page is cleared whole whatever it holds (`shadowForceFullPageClears`). */
  fullClears: boolean
  /** Skips every invalidation a page carries (`shadowCacheDebugSkipDynamicPageInvalidation`). */
  skipDynamicInvalidation: boolean
}

export interface PagedShadowPageManagementFrame {
  device: GPUDevice
  /** The frame's maps. Nothing runs at 0. */
  mapCount: number
  /** This frame's per-page dispatcher bins (`PagedShadowMarkingFrame.perPage.all`, ids already in `res.perPageIds`),
   *  and the suns' alone (`directionalOnly`) for a set with the prefiltered distant shadow. */
  perPageBins?: readonly PagedShadowPerPageBin[]
  directionalBins?: readonly PagedShadowPerPageBin[]
  /** Entries uploaded to `res.nextMaps`, for the page address remap. */
  nextMapCount?: number
  options: PagedShadowPageManagementOptions
}

export const SLOT_MAIN = 0
/** The two appends of the page lists: the empty pages to the available ones, the available pages
 *  left to the requested ones (`appendFrom`, `appendTo`). */
export const SLOT_APPEND_EMPTY = 1
export const SLOT_APPEND_AVAILABLE = 2
export const SLOT_ADDRESSES = 3

/** Every kernel of `layout`, the prefiltered distant shadow's only where the set holds it. */
const kernelsOf = (layout: PagedShadowLayout, stats: boolean) => ({
  ...pagedShadowPoolPageKernels(layout, { stats }),
  ...pagedShadowPageManagementKernels(layout),
  ...(layout.prefilteredDistant ? pagedShadowFilterableKernels(layout) : {}),
})
export type KernelName = keyof ReturnType<typeof kernelsOf>

/** A kernel's pipe (`pagedShadowPageManagementPipes`) and its group 0 over each frame set. */
export interface Pipe {
  kernel: PagedShadowPmKernel
  pipe: PagedShadowComputePipe
  groups: [GPUBindGroup | undefined, GPUBindGroup | undefined]
}

export interface PagedShadowPageManagementContext {
  device: GPUDevice
  stats: boolean
  pipes: Record<KernelName, Pipe>
  params: GPUBuffer
  /** The slots of `params`: their stride, offsets and words. */
  slots: UniformSlots
  /** The CPU image of `params`, laid as the buffer: a slot's change goes up in one write. */
  paramsU32: Uint32Array<ArrayBuffer>
  paramsGroup: GPUBindGroup
  argsInit: GPUBuffer
  dispatcher: PagedShadowPerPageDispatcher
}

/** The tables of `res` grew (`growPagedShadowTables`): its groups bind them again, its pipelines, state
 *  and parameters kept. */
export function rebindPagedShadowPageManagement(res: PagedShadowResources) {
  const ctx = res.pageManagement
  if (!ctx) return
  for (const pipe of Object.values(ctx.pipes)) pipe.groups = [undefined, undefined]
  ctx.dispatcher.rebind(res)
}
/** The parameters' group: one dynamic slot of `PagedShadowPmParams`. */
const paramsEntries = () => [
  computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: PAGED_SHADOW_PM_PARAMS_BYTES }),
]

/** Every page management kernel of `layout` and its pipe, made once a device and source
 *  (`pagedShadowComputePipe`): its tables' group, the parameters' and, per page, the dispatch setup's. */
export function pagedShadowPageManagementPipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  stats: boolean,
) {
  const kernels = kernelsOf(layout, stats)
  const pipes = {} as Record<
    KernelName,
    { kernel: PagedShadowPmKernel; pipe: PagedShadowComputePipe }
  >
  for (const [name, kernel] of Object.entries(kernels) as [KernelName, PagedShadowPmKernel][]) {
    const groups: GPUBindGroupLayoutEntry[][] = []
    groups[PAGED_SHADOW_PM_GROUP_RESOURCES] = pagedShadowBindGroupLayoutEntries(
      kernel.specs,
      COMPUTE,
    )
    groups[PAGED_SHADOW_PM_GROUP_PARAMS] = paramsEntries()
    if (kernel.perPage) groups[PAGED_SHADOW_PM_GROUP_PER_PAGE] = pagedShadowPerPageDispatchEntries()
    const label = `pagedShadow.pm.${kernel.label}`
    pipes[name] = {
      kernel,
      pipe: pagedShadowComputePipe(device, label, kernel.code, kernel.entryPoint, groups),
    }
  }
  return pipes
}

export function pagedShadowPageManagementContext(
  res: PagedShadowResources,
  frame: PagedShadowPageManagementFrame,
): PagedShadowPageManagementContext {
  const stats = !!frame.options.stats
  const existing = res.pageManagement
  if (existing && existing.device === frame.device && existing.stats === stats) return existing
  const device = frame.device
  // Every slot, the parameters' and the per-page dispatch's, at the device's alignment.
  const slots = uniformSlots(device.limits, SLOT_COUNT, PAGED_SHADOW_PM_PARAMS_BYTES / 4)
  const dispatcher = new PagedShadowPerPageDispatcher(device, res)
  // The pipes' parameter groups are made of the same entries: this one's group binds to each.
  const paramsLayout = device.createBindGroupLayout({
    label: 'pagedShadow.pm.params',
    entries: paramsEntries(),
  })
  const params = uniformBuffer(device, 'pagedShadow.pm.params', slots.bytes)
  const paramsGroup = device.createBindGroup({
    label: 'pagedShadow.pm.params',
    layout: paramsLayout,
    entries: sequentialEntries([{ buffer: params, offset: 0, size: PAGED_SHADOW_PM_PARAMS_BYTES }]),
  })
  // Cleared indirect args: the clears' and the merge's, the edge bounds' build's.
  const argsInit = device.createBuffer({
    label: 'pagedShadow.pm.argsInit',
    size: ARGS_INIT_BYTES,
    usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(argsInit, 0, ARGS_INIT)

  const pipes = {} as Record<KernelName, Pipe>
  for (const [name, made] of Object.entries(
    pagedShadowPageManagementPipes(device, res.layout, stats),
  ))
    pipes[name as KernelName] = { ...made, groups: [undefined, undefined] }
  existing?.params.destroy()
  existing?.argsInit.destroy()
  existing?.dispatcher.destroy()
  const ctx: PagedShadowPageManagementContext = {
    device,
    stats,
    pipes,
    params,
    slots,
    paramsU32: new Uint32Array(slots.bytes / 4),
    paramsGroup,
    argsInit,
    dispatcher,
  }
  res.pageManagement = ctx
  return ctx
}
