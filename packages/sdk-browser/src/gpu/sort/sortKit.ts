import { encodePoolSort, POOL_SORT_STAGES } from './sort.ts'
import { POOL_SORT_WORDS, poolScratchWords } from './sortWords.ts'
import { groupWidth } from '../dispatch/grid.ts'
import {
  computeBufferEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../core/computeBindings.ts'
import { createWebgpuBindIdentity } from '../bind/bindIdentity.ts'
import { startedComputeStages } from '../core/computeStages.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'

/** Bytes of a pool sort's counts and scratch over at most `slots` slots, a burst of `burst`. */
export const poolSortBytes = (slots: number, burst: number) =>
  (POOL_SORT_WORDS + poolScratchWords(slots, burst)) * 4

/** The layout of a sort's group: the places' use words, its counts and scratch, the queue, and the
 *  uniform's `uniformBytes` at a dynamic offset. */
const sortLayout = (device: GPUDevice, uniformBytes: number) =>
  device.createBindGroupLayout({
    entries: [
      computeBufferEntry(0, 'read-only-storage'),
      computeBufferEntry(1, 'storage'),
      computeBufferEntry(2, 'storage'),
      computeUniformEntry(3, { hasDynamicOffset: true, minBindingSize: uniformBytes }),
    ],
  })

/**
 * THE HOST SIDE OF A POOL'S VICTIM QUEUE (`sort.ts`), for a host whose program `code` holds the six
 * stages (`sortWgsl.ts`) on one group: the places' use words (read), the sort's counts and scratch,
 * the queue's output, the uniform's `uniformBytes` at a dynamic offset. It keeps a group for each of
 * the host's `families`, made again when a buffer it binds moved. Its stages compile off the frame —
 * and the host's own entry points `more` beside them, on the same layout (`stage`) —; `encode` does
 * not run before they are `ready`.
 */
export function createPoolSortKit<More extends string = never>(
  device: GPUDevice,
  label: string,
  code: string,
  uniformBytes: number,
  families = 1,
  more: readonly More[] = [],
) {
  const layout = sortLayout(device, uniformBytes)
  const module = device.createShaderModule({ label, code })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const entries = [...POOL_SORT_STAGES, ...more]
  const stages = startedComputeStages(device, label, pipelineLayout, module, entries)
  const width = groupWidth(device.limits)
  const bound = Array.from({ length: families }, () => createWebgpuBindIdentity())
  const groups: GPUBindGroup[] = []
  return {
    /** Whether its six stages, and the host's own, are compiled. */
    get ready() {
      return stages.ready
    },
    /** Whether its stages are compiled, swapped in while they are not (`ComputeStages.swapped`): their landing tells
     *  `gate`, a page's read waits for them. */
    swapped: (gate: LandingGate) => stages.swapped(gate),
    /** The layout of its group, for a host that keeps a group of its own. */
    layout,
    /** The compiled pipeline of the host's entry point `name`, once `ready`. */
    stage: (name: More) => stages.pipelineOf(name),
    /** Binds on `pass` the group of `family` over `use`, the sort's `counts`, the queue's `out` and
     *  `uniform` at the dynamic offset `offsets`, made again when one of them moved. */
    bind(
      pass: GPUComputePassEncoder,
      family: number,
      use: GPUBuffer,
      counts: GPUBuffer,
      out: GPUBuffer,
      uniform: GPUBuffer,
      offsets: readonly number[],
    ) {
      const next = bound[family].next
      next[0] = use
      next[1] = counts
      next[2] = out
      next[3] = uniform
      if (bound[family].moved())
        groups[family] = device.createBindGroup({
          layout,
          entries: sequentialEntries([
            { buffer: use },
            { buffer: counts },
            { buffer: out },
            { buffer: uniform, size: uniformBytes },
          ]),
        })
      pass.setBindGroup(0, groups[family], offsets)
    },
    /** The six dispatches over `slots` on `pass`, its group bound. */
    encode: (pass: GPUComputePassEncoder, slots: number) =>
      encodePoolSort(pass, stages.pipelineOf, slots, width),
  }
}
