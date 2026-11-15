import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { computeBufferEntry, computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { startedComputeStages } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { dispatchRows, groupWidth, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import type { SceneTrace } from '../../rays/sceneTrace/sceneTraceResources.ts'
import {
  CLEAR_MOVERS,
  LIST_MOVERS,
  MOVER_LIGHT_WORDS,
  MOVERS_BINDING as B,
  MOVERS_WGSL,
  MOVERS_WORDS,
} from './moversWgsl.ts'

/** The listing's label: its kernels, its layout, its groups. */
const MOVERS_LABEL = 'Trillion3D screen probe movers'

/** The listing's one group: the list it writes, the scene trace's parameters and table it reads, the movers' light it clears. */
const moversLayoutEntries = () => [
  computeBufferEntry(B.movers, 'storage'),
  computeUniformEntry(B.params),
  computeBufferEntry(B.table, 'read-only-storage'),
  computeBufferEntry(B.light, 'storage'),
]

/** The listing's layout and its two kernels on a device, compiled off the frame from the first ask (`startedComputeStages`). */
const moversKernels = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: MOVERS_LABEL,
    entries: moversLayoutEntries(),
  })
  const stages = startedComputeStages(
    device,
    MOVERS_LABEL,
    device.createPipelineLayout({ label: MOVERS_LABEL, bindGroupLayouts: [layout] }),
    device.createShaderModule({ label: MOVERS_LABEL, code: MOVERS_WGSL }),
    [CLEAR_MOVERS, LIST_MOVERS],
  )
  return { layout, stages }
})

/** An image's listing of the movers' clusters (`moversWgsl.ts`): its kernels, its group, the placements the table has room for and the dispatch's row width. */
export interface MoversRun {
  clear: GPUComputePipeline
  list: GPUComputePipeline
  group: GPUBindGroup
  placements: number
  width: number
}

/** The binder of a view's listing: `(device, movers, light, sceneTrace, posesMoving)` the run of the image — its group over the view's list `movers`,
 *  its movers' light `light` and the scene trace of the image, made again only where one of them moved; one record the binder keeps, written over each image —, none where no
 *  pose moved since the last drawn frame (the scene stage then reads no list) or while the kernels compile (no pose has been listed yet: the
 *  list holds none). The kernels are asked by the first image the scene stage casts through the triangles, moving or not, so the first move
 *  finds them made. */
export function moversBinder() {
  const identity = createWebgpuBindIdentity()
  let run: MoversRun | undefined
  return (
    device: GPUDevice,
    movers: GPUBuffer,
    light: GPUBuffer,
    sceneTrace: Pick<SceneTrace, 'params' | 'table' | 'capacity'>,
    posesMoving: boolean,
  ): MoversRun | undefined => {
    const kernels = moversKernels(device)
    if (!posesMoving || !kernels.stages.ready) return undefined
    const { next } = identity
    next[0] = movers
    next[1] = sceneTrace.params
    next[2] = sceneTrace.table
    next[3] = light
    if (identity.moved() || !run)
      run = {
        clear: kernels.stages.pipelineOf(CLEAR_MOVERS),
        list: kernels.stages.pipelineOf(LIST_MOVERS),
        group: device.createBindGroup({
          label: MOVERS_LABEL,
          layout: kernels.layout,
          entries: [
            { binding: B.movers, resource: { buffer: movers } },
            { binding: B.params, resource: { buffer: sceneTrace.params } },
            { binding: B.table, resource: { buffer: sceneTrace.table } },
            { binding: B.light, resource: { buffer: light } },
          ],
        }),
        placements: 0,
        width: groupWidth(device.limits),
      }
    run.placements = sceneTrace.capacity
    return run
  }
}

/** The listing of `run` in `pass`, before the scene stage that reads it: the list and the movers' light cleared, then a thread a placement the table has room for. */
export function encodeMovers(pass: GPUComputePassEncoder, run: MoversRun) {
  pass.setBindGroup(0, run.group)
  pass.setPipeline(run.clear)
  pass.dispatchWorkgroups(ceilDiv(Math.max(MOVERS_WORDS, MOVER_LIGHT_WORDS), WORKGROUP_THREADS))
  if (!run.placements) return
  pass.setPipeline(run.list)
  dispatchRows(pass, ceilDiv(run.placements, WORKGROUP_THREADS), 1, run.width)
}
