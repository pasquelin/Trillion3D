import { heldGroup, type HeldGroup } from '../../gpu/bind/bindIdentity.ts'
import { computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { startedComputeStagesOver, type ComputeStages } from '../../gpu/core/computeStages.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import { LIGHTING_PARAMS } from './lighting/layout.ts'

/** One program of the surface atlas on the device. */
export interface Kernel<E extends string> {
  /** The compiled pipeline of `entry`: read once `ready`. */
  pipeline(entry: E): GPUComputePipeline
  /** Whether it is compiled: a pure read — a frame that runs it reads `swapped`. */
  readonly ready: boolean
  /** Whether a compile of it is in flight. */
  readonly pending: boolean
  /** Whether it is compiled, swapped in while it is not (`ComputeStages.swapped`): the session's
   *  first image waits for it, a page's read too, and its landing tells `gate`. */
  swapped(gate: LandingGate): boolean
  /** Whether it is compiled, started while it is not (`ComputeStages.started`), before the session's first image too: no
   *  image waits for it, a page's read does, and its landing tells `gate` (#1677). */
  started(gate: LandingGate): boolean
  /**
   * The bind group `at` (0 the kernel's own, then those of `layouts` of `createKernel`) of the resources `identity`
   * lists, `entries` what it is made of where one of them, or the layout, moved. Held by the kernel, as long as its
   * device, unless `held` holds it — the caller's, which lets it go with what it names: a group of a scene's objects
   * the kernel held would keep them, and what they reach, past their release.
   */
  group(
    identity: readonly unknown[],
    entries: () => GPUBindGroupEntry[],
    at?: number,
    held?: HeldGroup,
  ): GPUBindGroup
}

/** What a kernel is made with beside its program: the override constants of its module, the bytes of its parameters'
 *  uniform (the lighting's by default) and the layouts of the groups after the first. */
export interface KernelOptions {
  readonly constants?: Record<string, number>
  readonly parameterBytes?: number
  readonly layouts?: GPUBindGroupLayoutEntry[][]
}

/**
 * THE SURFACE ATLAS'S ONE KERNEL: the bind group layout — its parameters at binding 0, a uniform of
 * `parameterBytes`, then `layoutEntries` —, the pipeline layout, the module of `code` and its entry points compiled off
 * the frame (`startedComputeStagesOver`), and a bind group for each group it has, made again only when a resource its `group`
 * names moved — held by the kernel, or by the caller where what it names is the caller's to let go (`Kernel.group`). A
 * kernel that reads what another library binds in groups of its own has their layouts in `layouts`, in the pipeline
 * layout after the first, from group 1.
 */
export function createKernel<E extends string>(
  device: GPUDevice,
  label: string,
  code: string,
  entryPoints: readonly E[],
  layoutEntries: GPUBindGroupLayoutEntry[],
  { constants, parameterBytes = LIGHTING_PARAMS.words * 4, layouts = [] }: KernelOptions = {},
): Kernel<E> {
  const bindGroupLayouts = [
    [computeUniformEntry(0, { minBindingSize: parameterBytes }), ...layoutEntries],
    ...layouts,
  ].map((entries, at) =>
    device.createBindGroupLayout({
      label: `Trillion3D surface atlas ${label} group ${at}`,
      entries,
    }),
  )
  const stages = startedComputeStagesOver(
    device,
    `Trillion3D surface atlas ${label}`,
    bindGroupLayouts,
    code,
    entryPoints,
    constants,
  )
  return new SurfaceKernel(device, label, stages, bindGroupLayouts)
}

/** A kernel made by `createKernel`. A class: its reads on its prototype — an object literal holding
 *  a getter is a dictionary, every read of it a lookup by name. */
class SurfaceKernel<E extends string> implements Kernel<E> {
  readonly #device: GPUDevice
  readonly #label: string
  readonly #stages: ComputeStages<E>
  readonly #layouts: readonly GPUBindGroupLayout[]
  /** The group of each slot the kernel holds itself, and what it names (`group` without `held`). */
  readonly #bound: HeldGroup[]
  constructor(
    device: GPUDevice,
    label: string,
    stages: ComputeStages<E>,
    layouts: readonly GPUBindGroupLayout[],
  ) {
    this.#device = device
    this.#label = label
    this.#stages = stages
    this.#layouts = layouts
    this.#bound = layouts.map(() => heldGroup())
  }
  pipeline = (entry: E) => {
    if (!this.#stages.ready)
      throw new Error(`Trillion3D surface atlas ${this.#label}: ${entry} read before ready`)
    return this.#stages.pipelineOf(entry)
  }
  get ready() {
    return this.#stages.ready
  }
  get pending() {
    return this.#stages.pending
  }
  swapped(gate: LandingGate) {
    return this.#stages.swapped(gate)
  }
  started(gate: LandingGate) {
    return this.#stages.started(gate)
  }
  group = (
    identity: readonly unknown[],
    entries: () => GPUBindGroupEntry[],
    at = 0,
    held = this.#bound[at],
  ) => {
    // The layout first: a group the caller holds may be bound by another kernel of its family (a format's).
    const layout = this.#layouts[at],
      next = held.identity.next
    next.length = identity.length + 1
    next[0] = layout
    for (let k = 0; k < identity.length; k++) next[k + 1] = identity[k]
    if (held.identity.moved() || !held.group)
      held.group = this.#device.createBindGroup({
        label: `Trillion3D surface atlas ${this.#label} group ${at}`,
        layout,
        entries: entries(),
      })
    return held.group
  }
}
