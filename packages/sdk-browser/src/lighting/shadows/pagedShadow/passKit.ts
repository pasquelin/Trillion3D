/**
 * What the shadow maps' compute passes share: the compute pipeline of a WGSL source described
 * once a device and compiled the engine's one way (`preparedComputeStage`), and a group of
 * whole buffers (`pagedShadowBufferGroup`). How sizes and dispatches round (`ceilDiv`, `nextPow2`) is
 * the maths package's (`packages/math/src/scalar`).
 */
import { oncePerDevice, oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import type { PreparedPipeline } from '../../deferred/fullscreen.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { preparedPipelines } from '../../../gpu/core/preparedPipelines.ts'
import { rastersOwner, type GraphRasters } from '../../../materials/graph/graphRasters.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'

/** A compute pipeline and the layouts of its groups: `prepared` compiles it off the thread (the
 *  prepare step awaits it, `preparePagedShadowPipelines`); `pipeline`, read where it is bound, is the one
 *  compiled — compiled at once by a frame that binds it unprepared. */
export interface PagedShadowComputePipe {
  readonly pipeline: GPUComputePipeline | undefined
  groups: GPUBindGroupLayout[]
  prepared: PreparedPipeline<GPUComputePipeline>
}

/** A pipe of a kit (`kitOf`). A class: its read of the pipeline on its prototype — an object
 *  literal holding a getter is a dictionary, every read of it a lookup by name. */
class PagedShadowPipe implements PagedShadowComputePipe {
  readonly groups: GPUBindGroupLayout[]
  readonly prepared: PreparedPipeline<GPUComputePipeline>
  constructor(groups: GPUBindGroupLayout[], prepared: PreparedPipeline<GPUComputePipeline>) {
    this.groups = groups
    this.prepared = prepared
  }
  get pipeline() {
    return this.prepared.get()
  }
}

/** What a pipe is made of: its WGSL source, the entry point it runs, its groups' layout entries,
 *  its label and its overrides. */
interface PagedShadowPipeSource {
  label: string
  code: string
  entryPoint: string
  groups: GPUBindGroupLayoutEntry[][]
  constants?: Record<string, number>
}

/** `device`'s modules, one a source whatever its entries, and its pipes, one an entry point of a
 *  source (`preparedPipelines`). */
function kitOf(device: GPUDevice) {
  const modules = preparedPipelines(
    ({ label, code }: PagedShadowPipeSource) => device.createShaderModule({ label, code }),
    ({ code }) => code,
  )
  const pipes = preparedPipelines(
    (source: PagedShadowPipeSource): PagedShadowComputePipe => {
      const { label, entryPoint } = source
      const layouts = source.groups.map((entries, k) =>
        device.createBindGroupLayout({ label: `${label}.g${k}`, entries }),
      )
      const prepared = preparedComputeStage(
        device,
        device.createPipelineLayout({ label, bindGroupLayouts: layouts }),
        modules.of(source),
        entryPoint,
        source.constants,
        label,
      )
      return new PagedShadowPipe(layouts, prepared)
    },
    ({ code, entryPoint, constants }) =>
      `${entryPoint}\n${constants ? JSON.stringify(constants) : ''}\n${code}`,
  )
  return pipes
}

/** The device's kit of the engine's own sources, made once a device (`oncePerDevice`). */
const pagedShadowKit = oncePerDevice(kitOf)
/** The device's kits of the sources a session's graph outputs are written into — the software
 *  raster of its cutouts and offsets —, one by what holds them (`rastersOwner`: the outputs, held
 *  weakly, or the device's for none): gone with the outputs once an edit gives the session others. */
const pagedShadowProgramKit = oncePerDeviceKey(
  (device: GPUDevice, _owner: ReturnType<typeof rastersOwner>) => kitOf(device),
)

/** The compile of `stage` asked off the frame, none where it is compiled: the compiles of a list of
 *  programs, none where every one is (`preparePagedShadowPipelines`, the code's ask). */
export const compileOf = (stage: { readonly ready: boolean; prepare(): Promise<unknown> }) =>
  stage.ready ? undefined : stage.prepare().then(() => undefined)

/** The compiles of the stages of `stages` not compiled yet (`compileOf`), none where every one is:
 *  a compiled stage's ask lands at once, so a list that held it would count a landing for a set
 *  whose new programs were all refused (`pagedShadowSetMove.ts`). */
export function compilesOf(
  stages: readonly { readonly ready: boolean; prepare(): Promise<unknown> }[],
) {
  const compiles: Promise<undefined>[] = []
  for (const stage of stages) {
    const compile = compileOf(stage)
    if (compile) compiles.push(compile)
  }
  return compiles.length ? compiles : undefined
}

/** The compute pipeline of `code`'s `entryPoint` over groups of `groups` layout entries, labelled
 *  `label`, its overrides `constants`: its layouts and prepared pipeline made the first time
 *  `device` asks for that entry and overrides of that source, every later asker sharing them; one
 *  module a source, whatever its entries. */
export const pagedShadowComputePipe = (
  device: GPUDevice,
  label: string,
  code: string,
  entryPoint: string,
  groups: GPUBindGroupLayoutEntry[][],
  constants?: Record<string, number>,
): PagedShadowComputePipe => pagedShadowKit(device).of({ label, code, entryPoint, groups, constants })

/** The pipe of `pagedShadowComputePipe` for a source the session's graph outputs `held` are written into,
 *  kept while the session names them (`pagedShadowProgramKit`). */
export const pagedShadowProgramPipe = (
  device: GPUDevice,
  held: GraphRasters,
  label: string,
  code: string,
  entryPoint: string,
  groups: GPUBindGroupLayoutEntry[][],
): PagedShadowComputePipe =>
  pagedShadowProgramKit(device, rastersOwner(held)).of({ label, code, entryPoint, groups })

/** A bind group of whole buffers in binding order, but for the entries that name their own window
 *  (a `GPUBufferBinding`, the raster's parameters). No `instanceof GPUBuffer`: the interface is no
 *  global outside a WebGPU realm. */
export function pagedShadowBufferGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  resources: readonly (GPUBuffer | GPUBufferBinding)[],
) {
  return device.createBindGroup({
    layout,
    entries: sequentialEntries(resources.map((r) => ('buffer' in r ? r : { buffer: r }))),
  })
}
