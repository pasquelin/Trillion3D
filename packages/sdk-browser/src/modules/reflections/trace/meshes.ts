import { startedComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { hasSubgroups } from '../../../gpu/core/subgroups.ts'
import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import { grantsStageStorage } from '../../../gpu/core/stageStorage.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  REFLECTION_MESH_TRACE_STORAGE_BUFFERS,
  bothStarted,
  meshStageOf,
  meshTraceSettingsOf,
  rayListGroups,
  type MeshStageKernel,
  type MeshStageRun,
} from '../../../lighting/bounce/screen/meshStage.ts'
import {
  traceMeshEntries,
  traceMeshListEntries,
  traceMeshParamsEntries,
} from '../../../lighting/rays/meshTrace/stageLayout.ts'
import {
  paneDepthsStarted,
  startMeshGridPrograms,
} from '../../../lighting/rays/meshTrace/gridPasses.ts'
import type { ReflectionSettings } from '../../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { meshesTraceReflections } from '../../../lighting/reflections/wanted.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { reflectionTraceShader } from './trace.ts'
import { meshCompactionEntry } from './meshesWgsl.ts'
import type { TraceLayouts } from './traceGroups.ts'
import { viewProbeStoreHeld } from '../../../lighting/bounce/screen/storeOf.ts'
import type { ReflectionTrace } from '../../../lighting/reflections/traceState.ts'

/** The kernels of the reflections' meshes' fields stage for each surface, over the same layouts: the opaque one's, and the front one's, compiled off the frame from the first time they are asked for,
 *  so a session that shows no reflecting pane compiles none. */
export interface ReflectionMeshKernels {
  opaque: MeshStageKernel
  front: () => MeshStageKernel
}

/**
 * @internal THE KERNELS OF THE MESHES' FIELDS STAGE of the reflections (`meshesWgsl.ts`) for the surface atlas's final light stored in `light`: the first compaction and the trace, both from one module of the
 * reflection's program (`reflectionTraceShader` with `meshes`) and over the opaque surface (the layer 0); `front` makes those of the front surface (the layer 1) over the same module and layouts. Each is over the trace's group 0 of its own (`meshCompact`, `meshTrace`), the reflection
 * group, the meshes' fields and the grid's group 2 and the list of the rays traced in a group 3 — the shape the view probes' stage has, so one `meshStageOf` makes the grid and the groups of both. Compiled off the
 * frame and not waited for, the session's first image included (`started`, #1677): until they landed the rays go to the scene stage as the screen left them.
 */
export function reflectionMeshKernel(
  device: GPUDevice,
  layouts: TraceLayouts,
  light: LightAtlasFormat,
): ReflectionMeshKernels {
  const label = 'Trillion3D reflection meshes'
  const module = device.createShaderModule({
    label,
    code: reflectionTraceShader(
      false,
      false,
      'none',
      light,
      hasSubgroups(device) ? 'native' : 'polyfill',
      undefined,
      undefined,
      hasFloat32Filterable(device.features),
    ),
  })
  const group = device.createBindGroupLayout({ label, entries: traceMeshEntries() })
  const paramsGroup = device.createBindGroupLayout({
    label: `${label} grid`,
    entries: traceMeshParamsEntries(),
  })
  const lists = [true, false].map((compaction) =>
    device.createBindGroupLayout({
      label: `${label} ${compaction ? 'written' : 'read'} list`,
      entries: traceMeshListEntries(compaction),
    }),
  )
  const halves = { device, label, module, layouts, paramsGroup, group, lists }
  const surface = (layer: number): MeshStageKernel => {
    const compact = meshKernelHalf(halves, true, layer),
      trace = meshKernelHalf(halves, false, layer)
    return {
      group,
      paramsGroup,
      compact,
      trace,
      // The front surface's rays read the cells their panes stand in: the grid's pass that finds them is compiled with it.
      started: (gate: LandingGate) => {
        const panes = layer === 0 || paneDepthsStarted(device, gate)
        return bothStarted(compact, trace, gate) && panes
      },
    }
  }
  let front: MeshStageKernel | undefined
  return { opaque: surface(0), front: () => (front ??= surface(1)) }
}

/** One half of the meshes' kernels (`reflectionMeshKernel`): the compaction, which writes the list
 *  of the rays traced, or the trace, which reads it. Each half keeps its compiled stage itself: what
 *  it holds is read live (`started` turns true once it is compiled), never copied. */
function meshKernelHalf(
  {
    device,
    label,
    module,
    layouts,
    paramsGroup,
    group,
    lists,
  }: {
    device: GPUDevice
    label: string
    module: GPUShaderModule
    layouts: TraceLayouts
    paramsGroup: GPUBindGroupLayout
    group: GPUBindGroupLayout
    lists: readonly GPUBindGroupLayout[]
  },
  compaction: boolean,
  layer: number,
) {
  // The panes' compaction reads the boxes of the meshes the cells list: it binds the trace's group.
  const pane = layer === 1
  const entry = compaction ? meshCompactionEntry(pane) : 'traceReflectionMeshes'
  const list = lists[compaction ? 0 : 1]!
  const stages = startedComputeStages(
    device,
    `${label} ${layer ? 'front ' : ''}${compaction ? 'compaction' : 'trace'}`,
    device.createPipelineLayout({
      bindGroupLayouts: [
        compaction ? layouts.meshCompact : layouts.meshTrace,
        reflectionLayout(device),
        compaction && !pane ? paramsGroup : group,
        list,
      ],
    }),
    module,
    [entry],
    { REFLECTION_LAYER: layer },
  )
  return {
    list,
    started: (gate: LandingGate) => stages.started(gate),
    pipeline: () => stages.pipelineOf(entry),
  }
}

/** The kernels made, by the layouts they were made over (a view's kernels follow the format of the cache's final light: the layouts are those of one). */
const kernels = new WeakMap<TraceLayouts, ReflectionMeshKernels>()

/**
 * THE STAGE MADE AHEAD, with the reflection's kernels it runs beside (`createReflectionPipelines`, `layouts` theirs, `light` the format of the
 * cache's final light they read): its two kernels (`reflectionMeshKernel`) and the grid's programs (`startMeshGridPrograms`) started off the
 * frame, so that the image the trace first asks for them — the session's first, the trace being on by default — finds them compiled, or
 * compiling since the scene was prepared, and none is asked late. Only where the device grants the storage buffers its trace binds
 * (`REFLECTION_MESH_TRACE_STORAGE_BUFFERS`): elsewhere the reflections never trace it (`meshTraceSettingsOf`), and nothing is made.
 */
export function startReflectionMeshes(
  device: GPUDevice,
  layouts: TraceLayouts,
  light: LightAtlasFormat,
) {
  if (!grantsStageStorage(device, 'compute', REFLECTION_MESH_TRACE_STORAGE_BUFFERS)) return
  if (!kernels.has(layouts)) kernels.set(layouts, reflectionMeshKernel(device, layouts, light))
  startMeshGridPrograms(device)
}

/**
 * THE MESHES' FIELDS STAGE OF THIS IMAGE's OPAQUE REFLECTIONS: the scene's meshes culled to the view's grid (`meshStageOf`) and the stage's pipelines and groups, or none while the trace is off or a
 * resource is not ready (the kernels, started with the reflection's own, `startReflectionMeshes`, are not waited for).
 */
export function reflectionMeshesOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  traced: Pick<ReflectionTrace, 'meshes' | 'borrowMeshes'>,
  stages: { layouts: TraceLayouts },
  settings: Pick<ReflectionSettings, 'sceneTraces'>,
  viewProjection: ArrayLike<number>,
  rays: GPUBuffer | undefined,
): MeshStageRun | undefined {
  const trace = meshTraceSettingsOf(rt, device)
  if (!rays || !meshesTraceReflections(trace, settings.sceneTraces)) return undefined
  const kernel = kernels.get(stages.layouts)
  if (!kernel) return undefined
  // The view's one grid: the view probes' (where they keep one), so the meshes are culled once for both.
  const screen = viewProbeStoreHeld(rt)
  if (screen) traced.borrowMeshes(screen.meshes.grid)
  return meshStageOf(rt, device, encoder, traced.meshes, kernel.opaque, trace, viewProjection, rays)
}

/** What the front surface's stage reads of a view's reflections: whether this image traces a front surface, and the list of its rays. */
interface FrontRays {
  device: GPUDevice
  frame: { front?: unknown }
  front: { grids: { meshRays?: GPUBuffer } }
}

/** The front surface's run of each opaque run, written over at each image: nothing made once warm. */
const frontRuns = new WeakMap<MeshStageRun, MeshStageRun>()

/**
 * THE MESHES' FIELDS STAGE OF THIS IMAGE's FRONT REFLECTIONS, the panes' (`opaque` the opaque surface's run of the image, `reflectionMeshesOf`): the same grid and
 * group 2, the front kernels (`ReflectionMeshKernels.front`) over the list of the front surface's rays; none on an image that traces no front surface, while the opaque surface's stage does not run, the
 * scene stage of the front surface is off (`frontSceneTraces`) or the front kernels are not compiled yet, its rays then marched through the field alone.
 */
export function reflectionFrontMeshesOf(
  rt: Pick<WebgpuPagesRuntime, 'run'>,
  { device, frame, front }: FrontRays,
  stages: { layouts: TraceLayouts },
  settings: Pick<ReflectionSettings, 'frontSceneTraces'>,
  opaque: MeshStageRun | undefined,
): MeshStageRun | undefined {
  const rays = front.grids.meshRays
  if (!frame.front || !opaque || !rays || !settings.frontSceneTraces) return undefined
  const kernel = kernels.get(stages.layouts)?.front()
  if (!kernel?.started(rt.run.gate)) return undefined
  const [written, read] = reflectionMeshLists(stages.layouts, device, rays)!
  let run = frontRuns.get(opaque)
  if (!run) {
    run = { compact: { ...opaque.compact }, trace: { ...opaque.trace } }
    frontRuns.set(opaque, run)
  }
  run.compact.pipeline = kernel.compact.pipeline()
  run.compact.group = opaque.trace.group
  run.compact.list = written
  run.trace.pipeline = kernel.trace.pipeline()
  run.trace.group = opaque.trace.group
  run.trace.list = read
  return run
}

/** The groups of the lists of the rays traced (written by the first compaction, read by the trace) over a buffer, kept for the buffer. */
const listGroups = new WeakMap<GPUBuffer, [GPUBindGroup, GPUBindGroup]>()

/**
 * The groups of the list of the rays traced for a surface of its own buffer `rays` (a closure past the first, whose grids hold a list of their own, or the front surface), the stage's pipelines and group 2 (`reflectionMeshesOf`) being the
 * view's: none while the stage's kernels are not made.
 */
export function reflectionMeshLists(layouts: TraceLayouts, device: GPUDevice, rays: GPUBuffer) {
  const kernel = kernels.get(layouts)
  if (!kernel) return undefined
  let held = listGroups.get(rays)
  if (!held) {
    held = rayListGroups(device, kernel.opaque, rays)
    listGroups.set(rays, held)
  }
  return held
}
