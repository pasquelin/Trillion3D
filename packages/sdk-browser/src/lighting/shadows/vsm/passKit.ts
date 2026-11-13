/**
 * What the shadow maps' compute passes share: the compute pipeline of a WGSL source described
 * once a device and compiled the engine's one way (`preparedComputeStage`), and a group of
 * whole buffers (`vsmBufferGroup`). How sizes and dispatches round (`ceilDiv`, `nextPow2`) is
 * the maths package's (`packages/math/src/scalar`).
 */
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import type { PreparedPipeline } from '../../deferred/fullscreen.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { heldPipelines, preparedPipelines } from '../../../gpu/core/preparedPipelines.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'

/** A compute pipeline and the layouts of its groups: `prepared` compiles it off the thread (the
 *  prepare step awaits it, `prepareVsmPipelines`); `pipeline`, read where it is bound, is the one
 *  compiled — compiled at once by a frame that binds it unprepared. */
export interface VsmComputePipe {
  readonly pipeline: GPUComputePipeline | undefined
  groups: GPUBindGroupLayout[]
  prepared: PreparedPipeline<GPUComputePipeline>
}

/** A pipe made by `vsmKit`. A class: its read of the pipeline on its prototype — an object
 *  literal holding a getter is a dictionary, every read of it a lookup by name. */
class VsmPipe implements VsmComputePipe {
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
interface VsmPipeSource {
  label: string
  code: string
  entryPoint: string
  groups: GPUBindGroupLayoutEntry[][]
  constants?: Record<string, number>
}

/** A table of what a kit makes: `preparedPipelines`, or `heldPipelines` for the sources a session's
 *  programs are written into. */
type KitTable = <K, T extends object>(
  make: (key: K) => T,
  id: (key: K) => unknown,
) => { of(key: K): T }

/** `device`'s modules, one a source whatever its entries, and its pipes, one an entry point of a
 *  source, kept in `table`s. */
function kitOf(device: GPUDevice, table: KitTable) {
  const modules = table(
    ({ label, code }: VsmPipeSource) => device.createShaderModule({ label, code }),
    ({ code }) => code,
  )
  const pipes = table(
    (source: VsmPipeSource): VsmComputePipe => {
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
      return new VsmPipe(layouts, prepared)
    },
    ({ code, entryPoint, constants }) =>
      `${entryPoint}\n${constants ? JSON.stringify(constants) : ''}\n${code}`,
  )
  return pipes
}

/** The device's kit of the engine's own sources (`preparedPipelines`), made once a device
 *  (`oncePerDevice`). */
const vsmKit = oncePerDevice((device: GPUDevice) => kitOf(device, preparedPipelines))
/** The device's kit of the sources a session's programs are written into — the software raster of
 *  its cutouts and offsets —, each kept while a session holds it (`heldPipelines`). */
const vsmProgramKit = oncePerDevice((device: GPUDevice) => kitOf(device, heldPipelines))

/** The compute pipeline of `code`'s `entryPoint` over groups of `groups` layout entries, labelled
 *  `label`, its overrides `constants`: its layouts and prepared pipeline made the first time
 *  `device` asks for that entry and overrides of that source, every later asker sharing them; one
 *  module a source, whatever its entries. */
export const vsmComputePipe = (
  device: GPUDevice,
  label: string,
  code: string,
  entryPoint: string,
  groups: GPUBindGroupLayoutEntry[][],
  constants?: Record<string, number>,
): VsmComputePipe => vsmKit(device).of({ label, code, entryPoint, groups, constants })

/** The pipe of `vsmComputePipe` for a source a session's programs are written into, kept while the
 *  session holds it (`vsmProgramKit`). */
export const vsmProgramPipe = (
  device: GPUDevice,
  label: string,
  code: string,
  entryPoint: string,
  groups: GPUBindGroupLayoutEntry[][],
): VsmComputePipe => vsmProgramKit(device).of({ label, code, entryPoint, groups })

/** A bind group of whole buffers in binding order, but for the entries that name their own window
 *  (a `GPUBufferBinding`, the raster's parameters). No `instanceof GPUBuffer`: the interface is no
 *  global outside a WebGPU realm. */
export function vsmBufferGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  resources: readonly (GPUBuffer | GPUBufferBinding)[],
) {
  return device.createBindGroup({
    layout,
    entries: sequentialEntries(resources.map((r) => ('buffer' in r ? r : { buffer: r }))),
  })
}
