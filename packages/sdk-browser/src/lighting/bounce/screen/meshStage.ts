import { withoutBindings } from '../../../gpu/core/computeBindings.ts'
import { MESH_FIELD_BOUNDS } from '../../distanceField/sceneBindings.ts'
import { stageStorageGranted } from '../../../gpu/core/stageStorage.ts'
import {
  MESH_DISTANCE_FIELD_TRACE_RULES,
  resolveMeshDistanceFieldTrace,
  type MeshDistanceFieldTraceSettings,
} from '../../../../../sdk-core/src/contracts/meshDistanceFieldTraceOptions.ts'
import {
  resolveSettings,
  resolveSettingsStamped,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import {
  encodeMeshGrid,
  type MeshGridHeld,
  type MeshGridInputs,
} from '../../rays/meshTrace/gridPasses.ts'
import { MESH_TRACE_BINDING } from '../../rays/meshTrace/traceWgsl.ts'

/** @internal The storage buffers the widest stage of the screen probes that traces the meshes binds in all (`meshStageKernel`). */
export const SCREEN_MESH_TRACE_STORAGE_BUFFERS = 9
/** The same of the reflections (`reflectionMeshKernel`), whose stage starts only on a device that
 *  grants them (`startReflectionMeshes`). */
export const REFLECTION_MESH_TRACE_STORAGE_BUFFERS = 10

/** The meshes' fields trace's settings, read by the stamped reader into this one object. */
const values = resolveSettings(MESH_DISTANCE_FIELD_TRACE_RULES, {})

/** The stages that trace the meshes' fields: their setting, the storage buffers their widest kernel binds, and their name. */
const MESH_TRACE_STAGES = [
  ['screenProbes', SCREEN_MESH_TRACE_STORAGE_BUFFERS, 'screen probes'],
  ['reflections', REFLECTION_MESH_TRACE_STORAGE_BUFFERS, 'reflections'],
] as const

/** What each session's channel was told of the meshes' fields trace: each reason once. */
const said = new WeakMap<object, Set<string>>()

/** Tells the session once why the meshes' fields are not traced where they were asked (`why`): the rays then march the global field alone. */
function sayMeshTraceRefused(
  rt: Pick<WebgpuPagesRuntime, 'diag'>,
  why: string,
  details: Record<string, unknown> = {},
) {
  let known = said.get(rt.diag)
  if (!known) said.set(rt.diag, (known = new Set()))
  if (known.has(why)) return
  known.add(why)
  rt.diag.engineDiagnostic('mesh-trace-refused', why, { kind: 'warning', ...details })
}

/** The settings of the meshes' fields trace of the view (`meshDistanceFieldTrace*`, on by default). */
export function meshTraceSettingsOf(
  rt: Pick<WebgpuPagesRuntime, 'context' | 'diag'>,
  device: Pick<GPUDevice, 'limits'>,
): MeshDistanceFieldTraceSettings {
  resolveSettingsStamped(MESH_DISTANCE_FIELD_TRACE_RULES, rt.context, values)
  const settings = resolveMeshDistanceFieldTrace(values)
  // A device that binds less than a stage leaves its rays to the global field, as its setting off does, and says so where the trace was asked.
  const granted = stageStorageGranted(device, 'compute')
  for (const [stage, wanted, name] of MESH_TRACE_STAGES) {
    if (!settings[stage] || granted >= wanted) continue
    settings[stage] = false
    if (settings.enabled)
      sayMeshTraceRefused(
        rt,
        `The meshes' fields trace of the ${name} binds ${wanted} storage buffers in a compute stage and the device grants ${granted}: their rays march the global field alone`,
        { stage, wanted, granted },
      )
  }
  return settings
}

/** What the stage of either caller is drawn with (`meshStageOf`): the screen probes' kernels
 *  (`meshStageKernel`, the bounce's code) or the reflections' (`reflectionMeshKernel`) — the layouts
 *  of the group 2 and of the grid, and the two stages, each read once `ready`. */
export interface MeshStageKernel {
  group: GPUBindGroupLayout
  paramsGroup: GPUBindGroupLayout
  compact: MeshStageHalf
  trace: MeshStageHalf
  readonly ready: boolean
}

/** One stage of the meshes' kernels: the layout of its list of the rays traced and its pipeline,
 *  compiled off the frame and read once `ready`. */
interface MeshStageHalf {
  list: GPUBindGroupLayout
  readonly ready: boolean
  pipeline(): GPUComputePipeline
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
}

/** A view's meshes' stage state, none yet. */
export const newMeshStageState = (): MeshStageState => ({
  grid: { view: undefined, why: undefined },
  group: undefined,
  lists: undefined,
  paramsGroup: undefined,
  identity: createWebgpuBindIdentity(),
})

/**
 * Whether this image traces the meshes' fields for the screen probes (`meshDistanceFieldTrace`, the quality's allowance, the view's detail flag and `screenProbeMeshDistanceFieldTrace`), the probes
 * tracing the scene through the global distance field and not the scene's triangles.
 */
export const wantsMeshStage = (
  trace: MeshDistanceFieldTraceSettings,
  sceneTraces: boolean,
  traced: boolean,
) => sceneTraces && !traced && trace.enabled && trace.screenProbes

/** What the grid is told of this image. */
function gridInputsOf(
  rt: WebgpuPagesRuntime,
  viewProjection: ArrayLike<number>,
  depth: MeshGridInputs['depth'],
  objects: MeshGridInputs['objects'],
  settings: MeshDistanceFieldTraceSettings,
): MeshGridInputs {
  const { cam } = rt.run.gate
  return {
    depth,
    objects,
    image: {
      view: rt.gpu.targetSize,
      extent: rt.gpu.allocatedSize,
      viewProjection,
      world: cam.world,
      projection: cam.projection,
      near: cam.near,
      far: cam.far,
      perspective: cam.perspective !== 0,
      frame: noiseFrame(rt) % 8,
    },
    settings,
    endDistance: settings.endDistance,
    traceDistance: settings.traceDistance,
    // The view's scene detail (the radius threshold is divided by it): the full detail.
    sceneDetail: 1,
  }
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
  settings: MeshDistanceFieldTraceSettings,
  viewProjection: ArrayLike<number>,
  rays: GPUBuffer,
): MeshStageRun | undefined {
  const scene = rt.distanceFields?.scene
  const depth = rt.vis.gpuHiz?.depth()
  if (!scene || !depth || !kernel.ready) return undefined
  const objects = scene.meshes
  const inputs = gridInputsOf(rt, viewProjection, depth, objects, settings)
  const lists = encodeMeshGrid(device, encoder, state.grid, inputs)
  if (!lists) {
    if (state.grid.why)
      sayMeshTraceRefused(rt, `${state.grid.why}: the rays march the global field alone`)
    return undefined
  }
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
    state.lists = [kernel.compact, kernel.trace].map(({ list }) =>
      device.createBindGroup({
        layout: list,
        entries: [{ binding: 0, resource: { buffer: rays } }],
      }),
    ) as [GPUBindGroup, GPUBindGroup]
    state.group = device.createBindGroup({
      layout: kernel.group,
      entries: [
        ...withoutBindings(objects.bindEntries(0), [MESH_FIELD_BOUNDS]),
        { binding: MESH_TRACE_BINDING.params, resource: { buffer: lists.params } },
        { binding: MESH_TRACE_BINDING.grid, resource: { buffer: lists.cells } },
      ],
    })
  }
  return {
    compact: {
      pipeline: kernel.compact.pipeline(),
      group: state.paramsGroup,
      list: state.lists[0],
    },
    trace: { pipeline: kernel.trace.pipeline(), group: state.group, list: state.lists[1] },
  }
}
