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
import { reflectionSceneLayout } from '../../rays/view/layouts.ts'
import {
  encodeMeshGrid,
  type MeshGridHeld,
  type MeshGridInputs,
} from '../../rays/meshTrace/gridPasses.ts'
import { MESH_TRACE_BINDING } from '../../rays/meshTrace/traceWgsl.ts'
import { startedTracedKernel } from '../../../modules/bounce/cache/cacheKernels.ts'
import { raysKey, type CastKernels, type KernelShape } from '../../../modules/bounce/screen/kernels.ts'
import { hasSubgroups } from '../../../gpu/core/subgroups.ts'
import { traceMeshSceneLayout } from '../../../modules/bounce/screen/traceSceneWgsl.ts'
import {
  compactMeshShader,
  REFLECTION_MESH_TRACE_STORAGE_BUFFERS,
  SCREEN_MESH_TRACE_STORAGE_BUFFERS,
  traceMeshShader,
} from '../../../modules/bounce/screen/traceMeshWgsl.ts'
import {
  traceMeshEntries,
  traceMeshListEntries,
  traceMeshParamsEntries,
} from '../../rays/meshTrace/stageLayout.ts'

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

/** The settings of the meshes' fields trace of the view (`meshDistanceFieldTrace*`, off by default as the reference's project setting is). */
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

/**
 * THE KERNELS OF THE MESHES' FIELDS STAGE for the rays a side of a probe, the samples of a tile and the fog of `shape` (`traceMeshesBlock`, `compactMeshesBlock`): the first compaction (`compact`) and the trace
 * (`trace`), the first over the scene stage's group 0, the second over its own (`traceMeshSceneEntries`), each over the reflection group the scene stages read, the group 2 they share and the list of the rays traced in a group 3 of its own (written by the first, read by the
 * second). Compiled off the frame and not waited for (the store keeps it, `ScreenProbeStore.meshesFor`): until they are `ready` the rays are marched through the global distance field alone, as they are where
 * the meshes' fields are not traced.
 */
export function meshStageKernel(
  device: GPUDevice,
  shape: Pick<KernelShape, 'side' | 'samples' | 'heightFog' | 'light'>,
  kernels: Pick<CastKernels, 'traceScene'>,
) {
  const label = `Trillion3D SCREEN_PROBE_MESHES ${raysKey(shape)}|${shape.light}`
  const group = device.createBindGroupLayout({ label, entries: traceMeshEntries() })
  // The first compaction reads the grid's uniform alone.
  const paramsGroup = device.createBindGroupLayout({
    label: `${label} grid`,
    entries: traceMeshParamsEntries(),
  })
  // The group 0 of the trace: the scene stage's less what it does not read.
  const sceneLayout = traceMeshSceneLayout(device, shape.heightFog, shape.light)
  const compaction = hasSubgroups(device) ? 'native' : 'polyfill'
  // Each stage keeps the started kernel itself: what it holds is read live (`ready` turns true once it is compiled), never copied.
  const stage = (write: boolean) => {
    const list = device.createBindGroupLayout({
      label: `${label} ${write ? 'written' : 'read'} list`,
      entries: traceMeshListEntries(write),
    })
    const started = startedTracedKernel(
      device,
      `${label} ${write ? 'compaction' : 'trace'}`,
      [
        write ? kernels.traceScene.layout : sceneLayout,
        reflectionSceneLayout(device),
        write ? paramsGroup : group,
        list,
      ],
      write
        ? compactMeshShader(shape.side, shape.samples, compaction)
        : traceMeshShader(shape.side, shape.samples, shape.heightFog, shape.light),
      write ? 'compactMeshRays' : 'traceMeshes',
    )
    return {
      list,
      get ready() {
        return started.ready
      },
      pipeline: started.pipeline,
    }
  }
  const compact = stage(true),
    trace = stage(false)
  return {
    group,
    paramsGroup,
    compact,
    trace,
    get ready() {
      return compact.ready && trace.ready
    },
  }
}

/** What the stage of either caller is drawn with (`meshStageOf`). */
export type MeshStageKernel = ReturnType<typeof meshStageKernel>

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
