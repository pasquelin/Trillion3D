// The engine's compute stages by entry point, built on its one way to a pipeline
// (`../../lighting/deferred/fullscreen.ts`): those prepare awaits together (`buildComputeStages`),
// those started off the frame and swapped in, a frame binding them once landed (`startedComputeStages`), and the
// auto-layout kernel a pass makes once a device (`autoKernel`). Every stage is one descriptor
// (`computeStage`), every prepared one made by `preparedComputeStage`.

import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import {
  buildComputePipeline,
  preparedComputePipeline,
  started,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import {
  programStarted,
  programSwapped,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../lighting/deferred/programSet.ts'
import { madeChecked } from './errorScope.ts'
import { oncePerDevice } from './oncePerDevice.ts'

/** The descriptor of the stage `entryPoint` of `module` on `layout`, its overrides `constants`. */
const computeStage = (
  layout: GPUPipelineLayout | 'auto',
  module: GPUShaderModule,
  entryPoint: string,
  constants?: Record<string, number>,
  label?: string,
): GPUComputePipelineDescriptor => ({
  ...(label && { label }),
  layout,
  compute: { module, entryPoint, ...(constants && { constants }) },
})

/** The stage `entryPoint` of `module` on `layout`, its overrides `constants`, prepared off the
 *  frame (`preparedComputePipeline`): every prepared compute stage of the engine. */
export const preparedComputeStage = (
  device: GPUDevice,
  layout: GPUPipelineLayout | 'auto',
  module: GPUShaderModule,
  entryPoint: string,
  constants?: Record<string, number>,
  label?: string,
) => preparedComputePipeline(device, computeStage(layout, module, entryPoint, constants, label))

/** The maker of the stages of one family, labelled `label`: `name`, `module`, `entry` and the layout `entries` give a stage on a
 *  bind-group layout of its own, prepared off the frame (`preparedComputeStage`), the layout coming with it. */
export const layoutStagesOf =
  (device: GPUDevice, label: string) =>
  (
    name: string,
    module: GPUShaderModule,
    entry: string,
    entries: GPUBindGroupLayoutEntry[],
  ): ComputeProgram<PreparedPipeline<GPUComputePipeline>> => {
    const layout = device.createBindGroupLayout({ label: `${label} ${name}`, entries })
    return {
      layout,
      pipeline: moduleStageOver(device, [layout], module, entry, `${label} ${name}`),
    }
  }

/** The stage `entry` of `module` on the bind-group layouts `layouts`, group by group, labelled
 *  `label`, its overrides `constants`, prepared off the frame and not yet started: its owner asks
 *  or starts it. */
export const moduleStageOver = (
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  module: GPUShaderModule,
  entry: string,
  label: string,
  constants?: Record<string, number>,
) =>
  preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: layouts }),
    module,
    entry,
    constants,
    label,
  )

/** The bind-group layout of `entries`, the pipeline layout over it alone and the module of `code`, each
 *  labelled `label`: what the stages of a program labelled as one are made on. */
export function labelledProgramParts(
  device: GPUDevice,
  label: string,
  entries: GPUBindGroupLayoutEntry[],
  code: string,
) {
  const layout = device.createBindGroupLayout({ label, entries })
  return {
    layout,
    pipelineLayout: device.createPipelineLayout({ label, bindGroupLayouts: [layout] }),
    module: device.createShaderModule({ label, code }),
  }
}

/** `moduleStageOver` of the module of `code`, labelled `label`. */
export const stageOver = (
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  code: string,
  entry: string,
  label: string,
  constants?: Record<string, number>,
) =>
  moduleStageOver(
    device,
    layouts,
    device.createShaderModule({ label, code }),
    entry,
    label,
    constants,
  )

/**
 * The stage `entry` of `code` on the bind-group layouts `layouts`, group by group, labelled `label`,
 * started now off the thread and held by no frame (`started`), `failed` hearing a refusal to compile
 * where given: a candidate compiled ahead of the pass that will bind it. The pass swaps it in at each
 * image that runs it (`programSwapped`) before it reads it — `get` would hold the frames on it —: the
 * session's first image waits for it, a later one is drawn without it until it lands.
 */
export function startedComputeStage(
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  code: string,
  entry: string,
  label: string,
  failed?: (error: unknown) => void,
) {
  const stage = stageOver(device, layouts, code, entry, label)
  stage.prepare().catch((error: unknown) => failed?.(error))
  return stage
}

/** The stage `entry` of `code` on one bind-group layout made from `entries`, started as
 *  `startedComputeStage` starts it; the layout comes with it, for the groups the stage runs over. */
export function startedComputeProgram(
  device: GPUDevice,
  failed: (error: unknown) => void,
  label: string,
  entries: GPUBindGroupLayoutEntry[],
  code: string,
  entry: string,
): ComputeProgram<PreparedPipeline<GPUComputePipeline>> {
  const layout = device.createBindGroupLayout({ entries })
  return { layout, pipeline: startedComputeStage(device, [layout], code, entry, label, failed) }
}

/** A compute stage as a dispatch reads it: its pipeline, none while it is not compiled. */
export type ComputeStage = { get(): GPUComputePipeline | undefined }

/** A compute stage with the bind-group layout of its group 0 (`layoutStagesOf`, `startedComputeProgram`). */
export type ComputeProgram<P extends ComputeStage = ComputeStage> = {
  layout: GPUBindGroupLayout
  pipeline: P
}

/** One compute pass labelled `label` running `program` on a group of `entries` made now, over
 *  `size` workgroups or, with `indirect`, over the groups the buffer names; nothing while the stage
 *  is not compiled. */
export function computePassOnce(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  program: ComputeProgram,
  label: string,
  entries: GPUBindGroupEntry[],
  size: readonly [number, number, number] | { indirect: GPUBuffer },
) {
  const pipeline = program.pipeline.get()
  if (!pipeline) return
  const group = device.createBindGroup({ layout: program.layout, entries })
  const pass = encoder.beginComputePass({ label })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  if ('indirect' in size) pass.dispatchWorkgroupsIndirect(size.indirect, 0)
  else pass.dispatchWorkgroups(size[0], size[1], size[2])
  pass.end()
}

/** Runs `stage` on `group`, over `x` × `y` × `z` workgroups, in the compute pass `pass`: the
 *  dispatches of one job — a transform's three passes, a kernel's preparation — share one pass, each
 *  seeing what the one before wrote; nothing while the stage is not compiled. A group of dynamic
 *  offsets binds at `offset`. */
export function dispatchOn(
  pass: GPUComputePassEncoder,
  stage: ComputeStage,
  group: GPUBindGroup,
  x: number,
  y = 1,
  z = 1,
  offset?: number,
) {
  const pipeline = stage.get()
  // Not compiled: the step is skipped, the frame is held for it (`pipelinesCompiling`).
  if (!pipeline) return
  pass.setPipeline(pipeline)
  if (offset === undefined) pass.setBindGroup(0, group)
  else {
    dynamicOffset[0] = offset
    pass.setBindGroup(0, group, dynamicOffset)
  }
  pass.dispatchWorkgroups(x, y, z)
}

/** The one dynamic offset `dispatchOn` binds at, written at each dispatch: the call reads it as it is made. */
const dynamicOffset = [0]

/** The creation of the pipeline layout of the bind-group layouts `layouts`, group by group. */
const layoutMaker = (device: GPUDevice, layouts: readonly GPUBindGroupLayout[]) => () =>
  device.createPipelineLayout({ bindGroupLayouts: layouts })

/** The stage `entryPoint` of `module` on the bind-group layouts `layouts`, group by group, its
 *  overrides `constants`, labelled `label`, built now: every built compute stage of the engine; its
 *  pipeline layout is checked on its own scope (`madeChecked`). */
export const buildComputeStage = (
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  module: GPUShaderModule,
  entryPoint: string,
  constants?: Record<string, number>,
  label?: string,
) =>
  madeChecked(device, layoutMaker(device, layouts), (layout) =>
    buildComputePipeline(device, computeStage(layout, module, entryPoint, constants, label)),
  )

/** The compute stages of one module on one layout, by entry point, compiled together off the
 *  thread: prepare never builds its pipelines one after another. The pipeline layout is made once,
 *  of the bind-group layouts `layouts`, group by group, on a scope of its own (`madeChecked`). */
export async function buildComputeStages<E extends string>(
  device: GPUDevice,
  layouts: readonly GPUBindGroupLayout[],
  module: GPUShaderModule,
  entryPoints: readonly E[],
  constants?: Record<string, number>,
  /** Told of each pipeline as the device hands it back, with the ms since all were asked. */
  handed?: (entryPoint: E, ms: number) => void,
) {
  const asked = cpuNow()
  const built = await madeChecked(device, layoutMaker(device, layouts), (layout) =>
    Promise.all(
      entryPoints.map((entryPoint) =>
        buildComputePipeline(device, computeStage(layout, module, entryPoint, constants)).then(
          (pipeline) => (handed?.(entryPoint, msSince(asked)), pipeline),
        ),
      ),
    ),
  )
  return Object.fromEntries(entryPoints.map((entry, at) => [entry, built[at]])) as Record<
    E,
    GPUComputePipeline
  >
}

/**
 * The compute stages `entryPoints` of `module` on `layout`, each prepared off the frame and started
 * at once (`started`), labelled `${label} ${entryPoint}`, one set swapped in (`swapped`): a frame
 * binds them only once every one is compiled, the work they do waiting meanwhile, and their landing
 * is followed — the session's first image waits for them, a page's read too, and a view at rest is
 * drawn again once they land.
 */
export function startedComputeStages<E extends string>(
  device: GPUDevice,
  label: string,
  layout: GPUPipelineLayout,
  module: GPUShaderModule,
  entryPoints: readonly E[],
  constants?: Record<string, number>,
): ComputeStages<E> {
  const stages = new Map(
    entryPoints.map((entryPoint) => [
      entryPoint,
      started(
        preparedComputeStage(
          device,
          layout,
          module,
          entryPoint,
          constants,
          `${label} ${entryPoint}`,
        ),
      ),
    ]),
  )
  return new StartedStages(device, label, stages)
}

/** `startedComputeStages` of `code` on the bind-group layouts `layouts`, group by group, its
 *  overrides `constants`: the pipeline layout and the shader module, labelled `label`, made here. */
export const startedComputeStagesOver = <E extends string>(
  device: GPUDevice,
  label: string,
  layouts: readonly GPUBindGroupLayout[],
  code: string,
  entryPoints: readonly E[],
  constants?: Record<string, number>,
) =>
  startedComputeStages(
    device,
    label,
    device.createPipelineLayout({ bindGroupLayouts: layouts }),
    device.createShaderModule({ label, code }),
    entryPoints,
    constants,
  )

/** Kernels of `code` started together off the frame and not waited for (`startedComputeStagesOver`), with the bind-group layouts
 *  `layouts` they run over, in the order of the groups: whether every one is ready, or swapped in while one is not — what a frame
 *  that runs them reads —, and the compiled pipeline of an entry point, the first by default, read once they are `ready`. */
export function startedKernels<E extends string>(
  device: GPUDevice,
  label: string,
  layouts: readonly GPUBindGroupLayout[],
  code: string,
  entryPoints: readonly E[],
  constants?: Record<string, number>,
) {
  const stages = startedComputeStagesOver(device, label, layouts, code, entryPoints, constants)
  const first = entryPoints[0]!
  return {
    layouts,
    get ready() {
      return stages.ready
    },
    get pending() {
      return stages.pending
    },
    /** Whether every kernel is compiled, swapped in while one is not (`ComputeStages.swapped`). */
    swapped: (gate: LandingGate) => stages.swapped(gate),
    /** Whether every kernel is compiled, started while one is not, no image held (`ComputeStages.started`). */
    started: (gate: LandingGate) => stages.started(gate),
    /** The compiled kernel `entry`, the first by default: read once `ready`. */
    pipeline: (entry: E = first) => stages.pipelineOf(entry),
  }
}

/** `startedComputeStagesOver` on a bind-group layout made from `entries`, labelled `label`, its
 *  group 0, followed by the layouts `after` of the groups 1 on; the layout and the whole list
 *  (`layouts`) come with the stages, for the groups they run over. */
export function startedComputeKernel<E extends string>(
  device: GPUDevice,
  label: string,
  entries: readonly GPUBindGroupLayoutEntry[],
  code: string,
  entryPoints: readonly E[],
  after: readonly GPUBindGroupLayout[] = [],
) {
  const layout = device.createBindGroupLayout({ label, entries })
  const layouts = [layout, ...after]
  return {
    layout,
    layouts,
    stages: startedComputeStagesOver(device, label, layouts, code, entryPoints),
  }
}

/** Compute stages started together (`startedComputeStages`). */
export interface ComputeStages<E extends string> {
  /** The compiled pipeline of `stage`: read once every stage is `ready`. */
  readonly pipelineOf: (stage: E) => GPUComputePipeline
  /** The stages' programs: what an owner of several sets follows as one (`ProgramSet`). */
  readonly programs: readonly PreparedPipeline<GPUComputePipeline>[]
  /** Whether every stage is compiled: a pure read, it starts nothing and follows nothing — a frame
   *  that runs the stages reads `swapped`. */
  readonly ready: boolean
  /** Whether a stage's compile is in flight. */
  readonly pending: boolean
  /** Settles once every stage is compiled; rejects where the device refused one: what follows
   *  their landing waits for it (`followLanding`). */
  readonly prepare: () => Promise<unknown>
  /**
   * Whether every stage is compiled — what a frame that runs them reads. While one is not, the
   * stages are swapped in as one set (`programSwapped`): asked for the session's first image, which
   * waits for them; after it the image is drawn without them, a page's read waits for them
   * (`swapsSettled`) and their landing tells `gate` (`CAUSE.programLanded`), so a view at rest is
   * drawn again with them, once. A compiled set is only read: nothing allocated.
   */
  swapped(gate: LandingGate): boolean
  /**
   * Whether every stage is compiled — what a frame that runs stages no image waits for reads, the first one included (#1677: the
   * traced reflections', the bounce's). While one is not, the stages are started as one set, before the session's first image too
   * (`programStarted`): no frame held, a page's read waiting for them and their landing telling `gate`, as `swapped` after the first image.
   */
  started(gate: LandingGate): boolean
}

/** Whether every one of `stages` is compiled, each swapped in while it is not (`ComputeStages.swapped`): every one asked,
 *  whatever the first answers — they compile together —; nothing allocated. What a kernel made of several sets answers. */
export function allSwapped(
  stages: readonly { swapped(gate: LandingGate): boolean }[],
  gate: LandingGate,
) {
  let landed = true
  for (let at = 0; at < stages.length; at++) if (!stages[at]!.swapped(gate)) landed = false
  return landed
}

/** `allSwapped` for stages no image waits for, the first one included (#1677): each one not compiled started, no frame held
 *  (`ComputeStages.started`), every one whatever the others answer. */
export function allStarted(
  stages: readonly { started(gate: LandingGate): boolean }[],
  gate: LandingGate,
) {
  let landed = true
  for (let at = 0; at < stages.length; at++) if (!stages[at]!.started(gate)) landed = false
  return landed
}

/** The stages `startedComputeStages` makes. A class: its reads on its prototype — an object
 *  literal holding a getter is a dictionary, every read of it a lookup by name. */
class StartedStages<E extends string> implements ComputeStages<E> {
  readonly #device: GPUDevice
  readonly #stages: ReadonlyMap<E, PreparedPipeline<GPUComputePipeline>>
  /** The stages as one set, the one object the ledger follows (`programSwapped`): their landing
   *  tells the gate once, not once a stage. */
  readonly #programs: ProgramSet
  readonly programs: readonly PreparedPipeline<GPUComputePipeline>[]
  /** A compiled stage never stops being one: once all are, the answer is kept. */
  #all = false
  constructor(
    device: GPUDevice,
    label: string,
    stages: ReadonlyMap<E, PreparedPipeline<GPUComputePipeline>>,
  ) {
    this.#device = device
    this.#stages = stages
    this.programs = [...stages.values()]
    this.#programs = new ProgramSet(label, this.programs)
  }
  swapped(gate: LandingGate) {
    return this.ready || programSwapped(this.#device, this.#programs, gate)
  }
  started(gate: LandingGate) {
    return this.ready || programStarted(this.#device, this.#programs, gate)
  }
  /** The compiled pipeline of `stage`: read once every stage is `ready`. */
  pipelineOf = (stage: E) => this.#stages.get(stage)!.get()!
  /** Whether every stage is compiled: a pure read, it starts nothing — a stage refused is tried again by a timer (`retryAfter`). */
  get ready() {
    return this.#all || (this.#all = this.#programs.ready)
  }
  /** Whether a stage's compile is in flight. */
  get pending() {
    return !this.#all && this.#programs.pending
  }
  /** Settles once every stage is compiled; rejects where the device refused one. */
  prepare = () => this.#programs.prepare()
}

/** The kernel `entryPoint` of `code` on its own layout ('auto'), labelled `label`, its overrides
 *  `constants`, prepared off the frame once a device. */
export const autoKernel = (
  label: string,
  code: string,
  entryPoint: string,
  constants?: Record<string, number>,
) =>
  oncePerDevice((device) =>
    preparedComputeStage(
      device,
      'auto',
      device.createShaderModule({ label, code }),
      entryPoint,
      constants,
      label,
    ),
  )
