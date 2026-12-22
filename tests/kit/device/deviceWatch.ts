// What a proof hears of every device the engine is granted from now on (`onGrantedDevices`): the errors nothing captured,
// the render passes it encodes, by label, and each pipeline's bindings in each stage against the device's limits —
// counted from the layouts the engine handed the device (`stageBindingCounts`), of which a device keeps no copy.
import { onGrantedDevices } from './grantedDevices.ts'
import { recordPassLabels } from './deviceProof.ts'
import { stageBindingCounts } from '../fakeDevice/limitRules.ts'

/** A stage of a pipeline binding more of a kind than its device grants. */
type PastLimit = { pipeline: string; kind: string; count: number; limit: number }

/** What the watch heard since it was last read (`take`): the devices' limits it counted against, the uncaptured errors,
 *  the labels of the render passes encoded, the stages past their device's limits and, for the pipelines `named`
 *  picks, each stage's count of each kind; and each compile off the thread, timed. */
export type Heard = {
  limits: Record<string, number>
  errors: string[]
  passes: string[]
  pastLimits: PastLimit[]
  stages: Record<string, Record<string, number>>
  compiles: Compile[]
}

/** A pipeline compiled off the thread: its name, when it was asked (`performance.now`) and the milliseconds till it landed
 *  or was refused, none while it compiles. */
export type Compile = { pipeline: string; asked: number; ms?: number }

type Descriptor = { label?: string; layout?: unknown } & Record<string, unknown>

/** A pipeline's name: its label (its module's where it has none) and the entry point of its fragment or compute stage. */
function nameOf(d: Descriptor) {
  const stage = (d.fragment ?? d.compute ?? d.vertex) as
    { module?: { label?: string }; entryPoint?: string } | undefined
  return `${d.label || stage?.module?.label || 'unnamed'} ${stage?.entryPoint ?? ''}`.trim()
}

/** Wraps `device[method]` so that `heard` hears each descriptor and what it made. */
function hearing(
  device: GPUDevice,
  method: string,
  heard: (descriptor: Descriptor, made: object) => void,
) {
  const own = device as unknown as Record<string, (...args: unknown[]) => unknown>,
    call = own[method].bind(device)
  own[method] = (descriptor: unknown, ...rest: unknown[]) => {
    const made = call(descriptor, ...rest) as object
    heard(descriptor as Descriptor, made)
    return made
  }
}

const PIPELINE_MAKERS = [
  'createRenderPipeline',
  'createRenderPipelineAsync',
  'createComputePipeline',
  'createComputePipelineAsync',
]

/** Watches every device granted from now on; `named` picks the pipelines whose every stage's counts are kept. */
export function watchDevices(named: (pipeline: string) => boolean) {
  const fresh = (): Heard => ({
    limits: {},
    errors: [],
    passes: [],
    pastLimits: [],
    stages: {},
    compiles: [],
  })
  let heard = fresh()
  const labelSets: Set<string>[] = [],
    groups = new WeakMap<object, GPUBindGroupLayoutDescriptor>(),
    layouts = new WeakMap<object, GPUBindGroupLayoutDescriptor[]>()
  onGrantedDevices((device) => {
    const limits = device.limits as unknown as Record<string, number>
    device.addEventListener('uncapturederror', (event) => heard.errors.push(event.error.message))
    labelSets.push(recordPassLabels(device).labels)
    hearing(device, 'createBindGroupLayout', (d, made) =>
      groups.set(made, { ...d, entries: [...((d.entries as GPUBindGroupLayoutEntry[]) ?? [])] }),
    )
    hearing(device, 'createPipelineLayout', (d, made) =>
      layouts.set(
        made,
        [...(d.bindGroupLayouts as Iterable<object | null>)].map(
          (group) => (group && groups.get(group)) ?? { entries: [] },
        ),
      ),
    )
    const count = (d: Descriptor) => {
      const bound = typeof d.layout === 'object' && d.layout ? layouts.get(d.layout) : undefined
      if (!bound) return
      const name = nameOf(d),
        bindGroupLayouts = bound as unknown as GPUBindGroupLayout[]
      for (const { limit, kind, count } of stageBindingCounts({ bindGroupLayouts })) {
        heard.limits[limit] = limits[limit]
        if (named(name)) (heard.stages[name] ??= {})[kind] = count
        const told = heard.pastLimits.some((p) => p.pipeline === name && p.kind === kind)
        if (count > limits[limit] && !told)
          heard.pastLimits.push({ pipeline: name, kind, count, limit: limits[limit] })
      }
    }
    const time = (d: Descriptor, made: object) => {
      if (!(made instanceof Promise)) return
      const compile: Compile = { pipeline: nameOf(d), asked: performance.now() }
      heard.compiles.push(compile)
      const ended = () => void (compile.ms = performance.now() - compile.asked)
      made.then(ended, ended)
    }
    for (const method of PIPELINE_MAKERS)
      hearing(device, method, (d, made) => {
        count(d)
        time(d, made)
      })
  })
  return {
    /** What was heard since the last take; the watch starts again from nothing. */
    take(): Heard {
      const taken = heard
      heard = fresh()
      for (const labels of labelSets) {
        for (const label of labels) if (!taken.passes.includes(label)) taken.passes.push(label)
        labels.clear()
      }
      return taken
    },
  }
}
