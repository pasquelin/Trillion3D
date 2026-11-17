import { startedTracedKernel } from '../cache/cacheKernels.ts'
import { raysKey, type CastKernels, type KernelShape } from './kernels.ts'
import { hasSubgroups } from '../../../gpu/core/subgroups.ts'
import { allSwapped } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { traceMeshSceneLayout } from './traceSceneWgsl.ts'
import { compactMeshShader, traceMeshShader } from './traceMeshWgsl.ts'
import { reflectionSceneLayout } from '../../../lighting/rays/view/layouts.ts'
import {
  traceMeshEntries,
  traceMeshListEntries,
  traceMeshParamsEntries,
} from '../../../lighting/rays/meshTrace/stageLayout.ts'
import type { MeshStageKernel } from '../../../lighting/bounce/screen/meshStage.ts'

/**
 * THE KERNELS OF THE MESHES' FIELDS STAGE for the rays a side of a probe, the samples of a tile and the fog of `shape` (`traceMeshesBlock`, `compactMeshesBlock`): the first compaction (`compact`) and the trace
 * (`trace`), the first over the scene stage's group 0, the second over its own (`traceMeshSceneEntries`), each over the reflection group the scene stages read, the group 2 they share and the list of the rays traced in a group 3 of its own (written by the first, read by the
 * second). Compiled off the frame and not waited for (the store keeps it, `ViewProbeKernelStore.meshesFor`): until they are `ready` the rays are marched through the world field alone, as they are where
 * the meshes' fields are not traced.
 */
export function meshStageKernel(
  device: GPUDevice,
  shape: Pick<KernelShape, 'side' | 'samples' | 'heightFog' | 'light'>,
  kernels: Pick<CastKernels, 'traceScene'>,
): MeshStageKernel {
  const label = `Trillion3D VIEW_PROBE_MESHES ${raysKey(shape)}|${shape.light}`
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
      swapped: started.swapped,
      pipeline: started.pipeline,
    }
  }
  const compact = stage(true),
    trace = stage(false),
    stages = [compact, trace]
  return {
    group,
    paramsGroup,
    compact,
    trace,
    get ready() {
      return compact.ready && trace.ready
    },
    swapped: (gate: LandingGate) => allSwapped(stages, gate),
  }
}
