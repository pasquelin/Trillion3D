// BENCH_SPLIT_DISPATCH: every dispatch of a compute pass timed apart, in a pass of its own named
// after the pass and the kernel it runs (`<pass> · <kernel>`). A pass's timestamps fall only at its
// edges, so the bench ends the engine's pass before each dispatch and begins another, the pipeline
// and every bind group set again: what a step of a pass costs, for any pass, without the engine
// naming its steps. The barriers between dispatches are the passes' then, as they were the
// device's inside one pass; each pass adds its launch, which the steps' sum counts. A pass the
// engine times itself is split too: its pair stands for the pieces together, from the first's
// beginning to the last's end (`passTimer.ts`, `lend`).

/** The name of a compute pipeline: its label, else its module's label and its entry point. */
const names = new WeakMap<object, string>()

/** The session's tags (`@t3d:<id>`) the engine's labels end with, which name no kernel. */
const untagged = (label: string | undefined) => (label ?? '').replace(/(\s*@t3d:\d+)+/g, '').trim()

/** A pipeline's name: its own label, with its module's and its entry point where it names neither. */
export function pipelineName(descriptor: GPUComputePipelineDescriptor) {
  const own = untagged(descriptor.label)
  const module = untagged(descriptor.compute.module.label)
  const entry = descriptor.compute.entryPoint ?? ''
  if (own && own !== module) return entry && !own.includes(entry) ? `${own} ${entry}` : own
  return [module || 'module', entry].filter(Boolean).join(' ')
}

/** Names every compute pipeline the device makes (`names`). */
export function installPipelineNames(g: Record<string, { prototype: object }>) {
  const device = g.GPUDevice.prototype as unknown as Record<string, unknown>
  for (const key of ['createComputePipeline', 'createComputePipelineAsync'] as const) {
    const make = device[key] as (this: GPUDevice, d: GPUComputePipelineDescriptor) => unknown
    device[key] = function (this: GPUDevice, descriptor: GPUComputePipelineDescriptor) {
      const name = pipelineName(descriptor)
      const made = make.call(this, descriptor)
      if (made instanceof Promise)
        return made.then((pipeline: object) => (names.set(pipeline, name), pipeline))
      names.set(made as object, name)
      return made
    }
  }
}

/** The compute pass the engine dispatches into, each dispatch in a pass of its own that `begin` opens
 *  under the label it is given; `ended` is told its first piece and its last as it ends, where it
 *  opened any. */
export function splitComputePass(
  label: string,
  begin: (label: string) => GPUComputePassEncoder,
  ended?: (first: GPUComputePassEncoder, last: GPUComputePassEncoder) => void,
): GPUComputePassEncoder {
  let pipeline: GPUComputePipeline | undefined
  const groups = new Map<number, [GPUBindGroup | null, Iterable<number> | undefined]>()
  let open: GPUComputePassEncoder | undefined, first: GPUComputePassEncoder | undefined
  const fresh = () => {
    open?.end()
    open = begin(`${label} · ${(pipeline && names.get(pipeline)) || 'kernel'}`)
    first ??= open
    if (pipeline) open.setPipeline(pipeline)
    for (const [index, [group, offsets]] of groups) open.setBindGroup(index, group, offsets)
    return open
  }
  const split = {
    label,
    setPipeline(next: GPUComputePipeline) {
      pipeline = next
      open?.setPipeline(next)
    },
    setBindGroup(index: number, group: GPUBindGroup | null, offsets?: Iterable<number>) {
      // Offsets given as a typed array and a range are copied: the engine may reuse its array.
      groups.set(index, [group, offsets ? [...offsets] : undefined])
      open?.setBindGroup(index, group, offsets ? [...offsets] : undefined)
    },
    dispatchWorkgroups(x: number, y?: number, z?: number) {
      fresh().dispatchWorkgroups(x, y, z)
    },
    dispatchWorkgroupsIndirect(buffer: GPUBuffer, offset: number) {
      fresh().dispatchWorkgroupsIndirect(buffer, offset)
    },
    // A debug group would open in one of the passes and close in another: the split keeps none.
    pushDebugGroup() {},
    popDebugGroup() {},
    insertDebugMarker() {},
    end() {
      if (!open) return
      open.end()
      ended?.(first!, open)
      open = undefined
    },
  }
  return split as unknown as GPUComputePassEncoder
}
