import { withoutBindings } from '../../../gpu/core/computeBindings.ts'
import { MESH_FIELD_BOUNDS } from '../../distanceField/sceneBindings.ts'
import { stageStorageGranted } from '../../../gpu/core/stageStorage.ts'
import {
  MESH_FIELD_TRACE_RULES,
  type MeshFieldTraceSettings,
} from '../../../../../sdk-core/src/contracts/meshFieldTraceOptions.ts'
import { resolveMeshFieldTrace } from '../../../../../sdk-core/src/contracts/meshFieldTraceResolve.ts'
import {
  resolveSettings,
  resolveSettingsStamped,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import {
  encodeMeshGrid,
  type MeshGridHeld,
  type MeshGridInputs,
} from '../../rays/meshTrace/gridPasses.ts'
import { MESH_TRACE_BINDING } from '../../rays/meshTrace/traceWgsl.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { frontStamp } from '../../reflections/frontLayer.ts'

/** @internal The storage buffers the widest stage of the view probes that traces the meshes binds in all (`meshStageKernel`). */
export const SCREEN_MESH_TRACE_STORAGE_BUFFERS = 9
/** The same of the reflections (`reflectionMeshKernel`), whose stage starts only on a device that
 *  grants them (`startReflectionMeshes`). */
export const REFLECTION_MESH_TRACE_STORAGE_BUFFERS = 10

/** The meshes' fields trace's settings, read by the stamped reader into this one object. */
const values = resolveSettings(MESH_FIELD_TRACE_RULES, {})

/** The stages that trace the meshes' fields: their setting, the storage buffers their widest kernel binds, and their name. */
const MESH_TRACE_STAGES = [
  ['viewProbes', SCREEN_MESH_TRACE_STORAGE_BUFFERS, 'view probes'],
  ['reflections', REFLECTION_MESH_TRACE_STORAGE_BUFFERS, 'reflections'],
] as const

/** What each session's channel was told of the meshes' fields trace: each reason once. */
const said = new WeakMap<object, Set<string>>()

/** Tells the session once, by its diagnostic `code`, what the meshes' fields trace lacks: they are not traced where they were asked and
 *  the rays march the global field alone (`mesh-trace-refused`), or some are missing from their cells (`mesh-trace-short`). */
function sayMeshTrace(
  rt: Pick<WebgpuPagesRuntime, 'diag'>,
  code: string,
  why: string,
  details: Record<string, unknown> = {},
) {
  let known = said.get(rt.diag)
  if (!known) said.set(rt.diag, (known = new Set()))
  if (known.has(why)) return
  known.add(why)
  rt.diag.engineDiagnostic(code, why, { kind: 'warning', ...details })
}

/** The settings of the meshes' fields trace of the view (`meshFieldTrace*`, on by default). */
export function meshTraceSettingsOf(
  rt: Pick<WebgpuPagesRuntime, 'context' | 'diag'>,
  device: Pick<GPUDevice, 'limits'>,
): MeshFieldTraceSettings {
  resolveSettingsStamped(MESH_FIELD_TRACE_RULES, rt.context, values)
  const settings = resolveMeshFieldTrace(values)
  // A device that binds less than a stage leaves its rays to the global field, as its setting off does, and says so where the trace was asked.
  const granted = stageStorageGranted(device, 'compute')
  for (const [stage, wanted, name] of MESH_TRACE_STAGES) {
    if (!settings[stage] || granted >= wanted) continue
    settings[stage] = false
    if (settings.enabled)
      sayMeshTrace(
        rt,
        'mesh-trace-refused',
        `The meshes' fields trace of the ${name} binds ${wanted} storage buffers in a compute stage and the device grants ${granted}: their rays march the global field alone`,
        { stage, wanted, granted },
      )
  }
  return settings
}

/** What the stage of either caller is drawn with (`meshStageOf`): the view probes' kernels
 *  (`meshStageKernel`, the bounce's code) or the reflections' (`reflectionMeshKernel`) — the layouts
 *  of the group 2 and of the grid, and the two stages, each read once `started`. Both callers are rows
 *  no image waits for, the first one included (`PassSlot.ahead`, #1677). */
export interface MeshStageKernel {
  group: GPUBindGroupLayout
  paramsGroup: GPUBindGroupLayout
  compact: MeshStageHalf
  trace: MeshStageHalf
  /** Whether both stages are compiled, each started while it is not, no image held, the first one included
   *  (`ComputeStages.started`): their landing tells `gate`, a page's read waits for them. */
  started(gate: LandingGate): boolean
}

/** The compaction's and the trace's list groups over the rays buffer `rays`: what a ray list is
 *  read and written through by both stages. */
export const rayListGroups = (device: GPUDevice, kernel: MeshStageKernel, rays: GPUBuffer) =>
  [kernel.compact, kernel.trace].map(({ list }) =>
    device.createBindGroup({ layout: list, entries: [{ binding: 0, resource: { buffer: rays } }] }),
  ) as [GPUBindGroup, GPUBindGroup]

/** One stage of the meshes' kernels: the layout of its list of the rays traced and its pipeline,
 *  compiled off the frame and read once `started`. */
interface MeshStageHalf {
  list: GPUBindGroupLayout
  started(gate: LandingGate): boolean
  pipeline(): GPUComputePipeline
}

/** Whether both halves of a meshes' stage are compiled, each started while it is not (`MeshStageKernel.started`): both asked,
 *  whatever the first answers — they compile together —; nothing allocated. */
export function bothStarted(compact: MeshStageHalf, trace: MeshStageHalf, gate: LandingGate) {
  const compacted = compact.started(gate)
  return trace.started(gate) && compacted
}

/** What the stage dispatches with: the pipelines of its first compaction and its trace, each with its group 2 (`TRACE_MESH_GROUP`) and the group of the list of the rays traced
 *  (`TRACE_MESH_LIST`). */
export interface MeshStageRun {
  compact: { pipeline: GPUComputePipeline; group: GPUBindGroup; list: GPUBindGroup }
  trace: { pipeline: GPUComputePipeline; group: GPUBindGroup; list: GPUBindGroup }
}

/** What a view keeps of the meshes' stage between two images: the grid's resources (`encodeMeshGrid`), the group 2 made over them and the groups of the list of the rays traced (written, read). */
export interface MeshStageState {
  grid: MeshGridHeld
  group: GPUBindGroup | undefined
  lists: [GPUBindGroup, GPUBindGroup] | undefined
  paramsGroup: GPUBindGroup | undefined
  identity: ReturnType<typeof createWebgpuBindIdentity>
  /** The stage's run an image answers (`meshStageOf`), written over at each image: nothing made. */
  readonly run: MeshStageRun
}

/** A view's meshes' stage state, none yet. */
export const newMeshStageState = (): MeshStageState => ({
  grid: { view: undefined, why: undefined },
  group: undefined,
  lists: undefined,
  paramsGroup: undefined,
  identity: createWebgpuBindIdentity(),
  run: {
    compact: { pipeline: undefined!, group: undefined!, list: undefined! },
    trace: { pipeline: undefined!, group: undefined!, list: undefined! },
  },
})

/**
 * Whether this image traces the meshes' fields for the view probes (`meshFieldTrace`, the quality's allowance, the view's detail flag and `viewProbeMeshFieldTrace`), the probes
 * tracing the scene through the world field and not the scene's triangles.
 */
export const wantsMeshStage = (
  trace: MeshFieldTraceSettings,
  sceneTraces: boolean,
  traced: boolean,
) => sceneTraces && !traced && trace.enabled && trace.viewProbes

/** What the grid is told of an image, written over at each (`gridInputsOf`): the grid reads it at once; let go at a
 *  session's close. */
const INPUTS: MeshGridInputs = frameRecord({
  depth: undefined!,
  objects: undefined!,
  image: {
    view: undefined!,
    extent: undefined!,
    viewProjection: undefined!,
    world: undefined!,
    projection: undefined!,
    near: 0,
    far: 0,
    perspective: false,
    frame: 0,
  },
  settings: undefined!,
  endDistance: 0,
  traceDistance: 0,
  // The view's scene detail (the radius threshold is divided by it): the full detail.
  sceneDetail: 1,
  biasShare: 0,
  panes: undefined,
})

/** What the grid is told of this image, in the one record written over (`INPUTS`): nothing made. */
function gridInputsOf(
  rt: WebgpuPagesRuntime,
  viewProjection: ArrayLike<number>,
  depth: MeshGridInputs['depth'],
  objects: MeshGridInputs['objects'],
  settings: MeshFieldTraceSettings,
): MeshGridInputs {
  const { cam } = rt.run.gate
  const inputs = INPUTS,
    { image } = inputs
  inputs.depth = depth
  inputs.objects = objects
  image.view = rt.gpu.targetSize
  image.extent = rt.gpu.allocatedSize
  image.viewProjection = viewProjection
  image.world = cam.world
  image.projection = cam.projection
  image.near = cam.near
  image.far = cam.far
  image.perspective = cam.perspective !== 0
  image.frame = noiseFrame(rt) % 8
  inputs.settings = settings
  inputs.endDistance = settings.endDistance
  inputs.traceDistance = settings.traceDistance
  inputs.biasShare = rt.distanceFields!.settings.meshFieldSurfaceBiasExpand
  // The panes whose rays trace the meshes: this very image's front pass wrote them and holds the list of their rays.
  const front = rt.gpu.reflection?.front
  inputs.panes =
    front?.grids.meshRays && front.reflected === frontStamp(rt.run.frame) ? front.views : undefined
  return inputs
}

/**
 * THE MESHES' FIELDS STAGE OF THIS IMAGE: the scene's meshes culled to the view's grid (`encodeMeshGrid`) and the stage's pipeline and group 2, or none where the scene has no meshes' fields or the
 * grid's or the stage's resources are not ready (the rays then go to the global field alone).
 */
export function meshStageOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: MeshStageState,
  kernel: MeshStageKernel,
  settings: MeshFieldTraceSettings,
  viewProjection: ArrayLike<number>,
  rays: GPUBuffer,
): MeshStageRun | undefined {
  const scene = rt.distanceFields?.scene
  const depth = rt.vis.gpuHiz?.depth()
  if (!scene || !depth || !kernel.started(rt.run.gate)) return undefined
  const objects = scene.meshes
  const inputs = gridInputsOf(rt, viewProjection, depth, objects, settings)
  const lists = encodeMeshGrid(device, encoder, state.grid, inputs)
  if (!lists) {
    if (state.grid.why)
      sayMeshTrace(
        rt,
        'mesh-trace-refused',
        `${state.grid.why}: the rays march the global field alone`,
      )
    return undefined
  }
  if (state.grid.short) sayMeshTrace(rt, 'mesh-trace-short', state.grid.short)
  const { next } = state.identity
  next[0] = objects.generation
  next[1] = lists.params
  next[2] = lists.cells
  next[3] = kernel.group
  next[4] = rays
  if (state.identity.moved() || !state.group || !state.paramsGroup || !state.lists) {
    state.paramsGroup = device.createBindGroup({
      layout: kernel.paramsGroup,
      entries: [{ binding: MESH_TRACE_BINDING.params, resource: { buffer: lists.params } }],
    })
    state.lists = rayListGroups(device, kernel, rays)
    state.group = device.createBindGroup({
      layout: kernel.group,
      entries: [
        ...withoutBindings(objects.bindEntries(0), [MESH_FIELD_BOUNDS]),
        { binding: MESH_TRACE_BINDING.params, resource: { buffer: lists.params } },
        { binding: MESH_TRACE_BINDING.grid, resource: { buffer: lists.cells } },
      ],
    })
  }
  const { compact, trace } = state.run
  compact.pipeline = kernel.compact.pipeline()
  compact.group = state.paramsGroup
  compact.list = state.lists[0]
  trace.pipeline = kernel.trace.pipeline()
  trace.group = state.group
  trace.list = state.lists[1]
  return state.run
}
