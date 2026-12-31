import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  DAG_BINDING,
  dagReadEntries,
  type DagReadTables,
} from '../../../geometry/dag/shader/bindings.ts'
import { startedComputeStagesOver } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { composeGroup, heldGroup } from '../../../gpu/bind/bindIdentity.ts'
import { bufferEntry, resourceEntry } from '../../../gpu/bind/liveEntries.ts'
import { dispatchRows, groupWidth, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import {
  SCENE_CULL_BINDING,
  SCENE_BLOCK_ENTRY,
  SCENE_CULL_ENTRY,
  SCENE_CULL_WGSL,
  sceneCullLayoutEntries,
  sceneCullTablesLayoutEntries,
  sceneCullWgsl,
} from './sceneCullWgsl.ts'

/** The culling pass's label: its kernel and its pass. */
const SCENE_CULL_LABEL = 'Trillion3D scene trace culling'

/** The culling kernel of `code` on a device, compiled off the frame from the first call on (`startedComputeStagesOver`): its layout
 *  is the cut's tables and the poses the previous image drew in group 0, the scene trace's parameters and table in group 1. */
const kernelOf = (device: GPUDevice, code: string) =>
  startedComputeStagesOver(
    device,
    SCENE_CULL_LABEL,
    [
      device.createBindGroupLayout({ entries: sceneCullTablesLayoutEntries() }),
      device.createBindGroupLayout({ entries: sceneCullLayoutEntries() }),
    ],
    code,
    [SCENE_CULL_ENTRY, SCENE_BLOCK_ENTRY],
  )

/** The culling kernel of a device whatever the world, and the one of a session that draws copies of models' instances, whose
 *  table holds their words (`sceneCullWgsl`'s `copies`): made by the first call that asks it. */
const cullKernel = oncePerDevice((device: GPUDevice) => kernelOf(device, SCENE_CULL_WGSL))
const copiesKernel = oncePerDevice((device: GPUDevice) => kernelOf(device, sceneCullWgsl(true)))

/** What a scene trace's culling binds: its parameters, the table it writes the words in, the cut's tables, and the poses the last drawn
 *  frame drew (`GpuSelection.previous`): none where no cut keeps them, the worlds then standing for them — no placement moved. */
export interface SceneCullBound {
  params: GPUBuffer
  table: GPUBuffer
  views: DagReadTables
  previous?: GPUTextureView
}

/** The pass's two groups, held over what `bound` names, read live (`liveEntries.ts`): made again only when the
 *  pipeline or a resource moved; and the kernel the last pass ran. */
export function createCullGroups() {
  const bound = {} as SceneCullBound
  const tables = heldGroup(),
    own = heldGroup()
  tables.identity.entries[0] = [
    ...dagReadEntries(() => bound.views),
    resourceEntry(DAG_BINDING.previous, () => bound.previous ?? bound.views.worlds),
  ]
  own.identity.entries[0] = [
    bufferEntry(SCENE_CULL_BINDING.params, () => bound.params),
    bufferEntry(SCENE_CULL_BINDING.culled, () => bound.table),
  ]
  return { bound, tables, own, kernel: undefined as ReturnType<typeof kernelOf> | undefined }
}

/**
 * Chooses, on `encoder`, the `placements` the image's rays can meet (`sceneCullWgsl.ts`): the words of the scene trace's
 * table at `stParams.cullWord` written: each placement's, nonzero under `SCENE_CULL_LEFT_OUT` where it is left out, `SCENE_CULL_MOVED`
 * where it moved since the last drawn frame, and its world box, under every culling mode, for a ray's walk reads them; the boxes round the
 * blocks of the placement tree's members are said not joined (`encodeSceneBlocks`). While the kernel is not compiled nothing is written, and every placement stays in, its box not known (a
 * table's words begin at zero); the compile starts at the first call, the kernels swapped in (`ComputeStages.swapped`) by a
 * pass that has placements to cull: the session's first image waits for them, a page's read too, and their landing tells `gate`. `copies`: the table holds the copies' words of a session
 * that draws copies of models' instances (`SCENE_COPY_WORDS`). `swapped` is told when the pass runs another kernel than the
 * last one did — the copies' landed: the placements it leaves out may change at once, which an accumulation over the traced
 * image restarts at. Returns whether the words were written.
 */
export function encodeSceneCull(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  groups: ReturnType<typeof createCullGroups>,
  bound: SceneCullBound,
  placements: number,
  gate: LandingGate,
  copies = false,
  swapped?: () => void,
) {
  // A session that draws copies culls a copy that fades at its whole copy's centre once that kernel is compiled, off the frame;
  // until then, as a session of no copy does.
  const asked = copies ? copiesKernel(device) : undefined
  // No placement, no pass: no landing is waited on for it, the kernels made all the same so their compiles start at the first
  // call — the plain one too in a session of copies, which culls until the copies' one landed.
  if (placements === 0) {
    cullKernel(device)
    return false
  }
  const kernel = asked?.swapped(gate) ? asked : cullKernel(device)
  if (!kernel.swapped(gate)) return false
  const pipeline = kernel.pipelineOf(SCENE_CULL_ENTRY)
  if (groups.kernel !== undefined && groups.kernel !== kernel) swapped?.()
  groups.kernel = kernel
  Object.assign(groups.bound, bound)
  const pass = encoder.beginComputePass({ label: SCENE_CULL_LABEL })
  pass.setPipeline(pipeline)
  composeGroup(device, groups.tables, pipeline)
  pass.setBindGroup(0, groups.tables.group!)
  composeGroup(device, groups.own, pipeline, 1)
  pass.setBindGroup(1, groups.own.group!)
  dispatchRows(pass, ceilDiv(placements, WORKGROUP_THREADS), 1, groupWidth(device.limits))
  pass.end()
  return true
}

/**
 * Joins in `pass`, by blocks of the placement tree's members, the boxes the image's culling wrote with `groups` (`encodeSceneCull`), and says them joined. Dispatched over the
 * list of rays `rays` that read them, whose groups share the blocks between them: an image that lists none joins none, at no cost.
 */
export function encodeSceneBlocks(
  pass: GPUComputePassEncoder,
  groups: ReturnType<typeof createCullGroups>,
  rays: GPUBuffer,
) {
  pass.setPipeline(groups.kernel!.pipelineOf(SCENE_BLOCK_ENTRY))
  pass.setBindGroup(0, groups.tables.group!)
  pass.setBindGroup(1, groups.own.group!)
  pass.dispatchWorkgroupsIndirect(rays, 0)
}
