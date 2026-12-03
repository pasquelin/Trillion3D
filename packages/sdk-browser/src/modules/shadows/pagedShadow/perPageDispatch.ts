/**
 * The per-page dispatch pass for the page management kernels.
 *
 * The binning, the id upload into `res.perPageIds` and the WGSL of the dispatch setup belong to the
 * page marking (`markingPass.ts` / `markingWgsl.ts`) and are
 * reused here: this module only declares the setup's bindings in its own group and replays the
 * `all` bins of that frame (`PagedShadowPerPageBins.all`) and, for a set that asks it, the directional-only ones
 * (`PagedShadowPerPageBins.directionalOnly`), one uniform slot per bin, the device's `uniformStride` apart.
 */
import {
  binSets,
  PAGED_SHADOW_PER_PAGE_BIN_COUNT,
} from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import {
  PAGED_SHADOW_PER_PAGE_BIN_WORDS,
  pagedShadowDispatchPerPageBin,
  perPageSlot,
  pagedShadowWritePerPageSlots,
  type PagedShadowPerPageBin,
} from './markingPass.ts'
import { PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL } from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import {
  computeBufferEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../gpu/core/computeBindings.ts'
import type { PagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { writeChangedSlots } from '../../../gpu/core/writeChanged.ts'
import { uniformSlots, type UniformSlots } from '../../../session/memory/pools.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/**
 * Bindings of the per-page dispatch setup in `group` (0 = `pagedShadowPerPage` dynamic uniform, 1 = `pagedShadowPerPageIds`)
 * and the setup itself (`pagedShadowMapWalkOf`, `pagedShadowPagesAcross`). Needs `pagedShadowProjectionData`.
 */
export function pagedShadowPerPageDispatchWgsl(group: number) {
  return wgslBlock(
    `pagedShadowPerPageDispatchWgsl(${group})`,
    [PAGED_SHADOW_PER_PAGE_DISPATCH_WGSL],
    `@group(${group}) @binding(0) var<uniform> pagedShadowPerPage:PagedShadowMapWalkParams;
@group(${group}) @binding(1) var<storage,read> pagedShadowPerPageIds:array<u32>;`,
  )
}

/** The layout entries of the dispatch setup's group: its slot (dynamic uniform) and the ids. */
export const pagedShadowPerPageDispatchEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: 16 }),
  computeBufferEntry(1, 'read-only-storage'),
]

/** One per `PagedShadowResources`: per-bin uniform slots, the device's `uniformStride` apart (a second set of
 *  bins where the set holds the prefiltered distant shadow), and the bind group over them and
 *  `res.perPageIds`. */
export class PagedShadowPerPageDispatcher {
  readonly bindGroupLayout: GPUBindGroupLayout
  bindGroup!: GPUBindGroup
  bins: readonly PagedShadowPerPageBin[] = []
  directionalBins: readonly PagedShadowPerPageBin[] = []
  private readonly params: GPUBuffer
  private readonly device: GPUDevice
  /** The bins' slots: their stride, offsets and words. */
  private readonly slots: UniformSlots
  /** The slots' words, laid as the buffer, written again each frame. */
  private readonly args: Uint32Array<ArrayBuffer>

  constructor(device: GPUDevice, res: PagedShadowResources) {
    this.device = device
    this.slots = uniformSlots(
      device.limits,
      binSets(res.layout.prefilteredDistant) * PAGED_SHADOW_PER_PAGE_BIN_COUNT,
      PAGED_SHADOW_PER_PAGE_BIN_WORDS,
    )
    this.args = new Uint32Array(this.slots.bytes / 4)
    this.params = uniformBuffer(device, 'pagedShadow.pm.perPage', this.slots.bytes)
    this.bindGroupLayout = device.createBindGroupLayout({
      label: 'pagedShadow.pm.perPage',
      entries: pagedShadowPerPageDispatchEntries(),
    })
    this.rebind(res)
  }

  /** Binds the ids of `res` again: its tables grew (`growPagedShadowTables`). */
  rebind(res: PagedShadowResources) {
    this.bindGroup = this.device.createBindGroup({
      label: 'pagedShadow.pm.perPage',
      layout: this.bindGroupLayout,
      entries: sequentialEntries([
        { buffer: this.params, offset: 0, size: 16 },
        { buffer: res.perPageIds },
      ]),
    })
  }

  /** This frame's `all` bins and, where the dispatcher holds a second set, its directional-only ones
   *  (ids already in `res.perPageIds`); the slots that changed go up by queue write, before this
   *  frame's submit (`writeChangedSlots`). */
  setBins(
    bins: readonly PagedShadowPerPageBin[],
    directionalBins: readonly PagedShadowPerPageBin[] = [],
  ) {
    const { args, slots } = this
    // A bin this frame does not have holds zeros; the padding is never compared.
    pagedShadowWritePerPageSlots(args, slots, [bins, directionalBins])
    writeChangedSlots(this.device, this.params, args, slots)
    this.bins = bins
    this.directionalBins = directionalBins
  }

  /** One dispatch per non-empty bin of the `all` set, or of the directional-only one when `directional`;
   *  pipeline and the other groups already set. */
  encode(pass: GPUComputePassEncoder, group: number, directional = false) {
    const bins = directional ? this.directionalBins : this.bins
    for (let b = 0; b < bins.length; b++) {
      const bin = bins[b]
      if (bin.count === 0) continue
      pass.setBindGroup(group, this.bindGroup, this.slots.offset(perPageSlot(directional, b)))
      pagedShadowDispatchPerPageBin(pass, bin, b)
    }
  }

  destroy() {
    this.params.destroy()
  }
}
