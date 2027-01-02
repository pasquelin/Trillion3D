import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  DAG_BINDING,
  dagReadGroupEntries,
  dagReadLayoutEntries,
} from '../../geometry/dag/shader/bindings.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { mirrorRaysOf } from '../surfaceAtlas/lighting/surfaceLighting.ts'
import { computeBufferEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { labelledProgramParts, startedComputeStages } from '../../gpu/core/computeStages.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { dispatchRows, groupWidth, WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { sceneHitVelocityEntry } from '../rays/sceneTrace/sceneHitVelocityWgsl.ts'
import {
  CLEAR_MOVERS,
  LIST_MOVERS,
  MOVER_LIST_BINDING as B,
  MOVER_LIST_WGSL,
  MOVER_LIST_WORDS,
  MOVER_PARAMS_WORDS,
} from './moverListWgsl.ts'

/** The listing's label: its kernels, its layout, its group, its buffers. */
const LABEL = 'Trillion3D movers'
/** Buffer usages written in the clear (a counting allocator in Node has no `GPUBufferUsage`): copied into, uniform, storage. */
const COPY_DST = 8,
  UNIFORM = 64,
  STORAGE = 128

/** The listing's layout and its two kernels on a device, compiled off the frame from the first ask (`startedComputeStages`). */
const moverKernels = oncePerDevice((device: GPUDevice) => {
  const { layout, pipelineLayout, module } = labelledProgramParts(
    device,
    LABEL,
    [
      ...dagReadLayoutEntries(),
      sceneHitVelocityEntry(),
      computeBufferEntry(B.list, 'storage'),
      computeUniformEntry(B.params),
      computeBufferEntry(B.poses, 'read-only-storage'),
    ],
    MOVER_LIST_WGSL,
  )
  const stages = startedComputeStages(device, LABEL, pipelineLayout, module, [
    CLEAR_MOVERS,
    LIST_MOVERS,
  ])
  return { layout, stages }
})

/** The listing's kernels started on `device` off the frame, nothing listed: asked with the reflections' kernels, which the session's
 *  preparation makes (`kernelsOf`, `../../modules/reflections/reflectionStages.ts`), so that the reflections' accumulation finds them
 *  compiled, or compiling since the scene was prepared. Without the reflections, the view probes' rays cast through the triangles
 *  start them at their first listing (`moverListRun`), as their own traced stage starts at its first ask: none listed until they land. */
export const startMoverList = (device: GPUDevice) => void moverKernels(device)

/** An image's listing: its kernels, its group, the placements the cut's tables hold, the dispatch's row width, the image it was asked for and
 *  the last image it was encoded at — one record the runtime keeps, written over each image. */
export interface MoverListRun {
  readonly clear: GPUComputePipeline
  readonly list: GPUComputePipeline
  readonly group: GPUBindGroup
  placements: number
  readonly width: number
  frame: number
  encoded: number
}

/** What a runtime keeps of its list: the list and its parameters (given up with the session, `releaseMoverList`), the run of its
 *  listing, the parameters' words and the frame they were written for. */
interface MoverListState {
  readonly device: GPUDevice
  readonly list: GPUBuffer
  readonly params: GPUBuffer
  readonly words: Uint32Array<ArrayBuffer>
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  run?: MoverListRun
  asked: number
}

const states = new WeakMap<WebgpuPagesRuntime, MoverListState>()

/** The list and the parameters of `state` retired; at once where its device was `replaced`. */
function retireState({ device, list, params }: MoverListState, replaced = false) {
  retire(device, list, replaced)
  retire(device, params, replaced)
}

/** The runtime's list on `device`, made once with its parameters; the one made on another device
 *  goes at once, no command naming it submitted again. */
function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice): MoverListState {
  let state = states.get(rt)
  if (state?.device === device) return state
  if (state) retireState(state, true)
  const list = device.createBuffer({
    label: LABEL,
    size: MOVER_LIST_WORDS * 4,
    usage: STORAGE | UNIFORM,
  })
  const params = device.createBuffer({
    label: `${LABEL} parameters`,
    size: MOVER_PARAMS_WORDS * 4,
    // The poses' stand-in too, where no trace has any (`moverListRun`).
    usage: UNIFORM | STORAGE | COPY_DST,
  })
  state = {
    device,
    list,
    params,
    words: new Uint32Array(MOVER_PARAMS_WORDS),
    identity: createWebgpuBindIdentity(),
    asked: -1,
  }
  states.set(rt, state)
  return state
}

/** The runtime's list given up with the session (its teardown): the list and its parameters
 *  retired, destroyed with what the session retired; a later ask makes them again. */
export function releaseMoverList(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state) return
  states.delete(rt)
  retireState(state)
}

/** The movers' list every reader binds as a uniform (`moverListRead`): the runtime's one, whatever reads it. */
export const moverListBuffer = (rt: WebgpuPagesRuntime, device: GPUDevice) =>
  stateOf(rt, device).list

/**
 * THE LISTING OF THIS IMAGE (`moverListWgsl.ts`), asked by every pass that reads the list before it encodes: its run, the parameters written
 * once an image (the camera's eye, the placements the cut's tables hold), the group made again only where a table it names moved; none
 * where no pose moved since the last drawn frame (`GpuSelection.posesMoving`, and `SceneTrace.movingPoses` for what deforms in place: a still world lists nothing, its readers read nothing), the
 * cut has no tables, or the kernels compile — none listed yet, the readers read none. Whether the rays are marched or cast through the
 * triangles, the same but for what deforms in place, which the rays through the triangles alone meet: the cut's tables are every path's. A reader that has a run encodes it (`encodeMoverList`) before its own dispatches.
 */
export function moverListRun(rt: WebgpuPagesRuntime, device: GPUDevice): MoverListRun | undefined {
  const selection = rt.run.gpuSelection
  const cut = selection?.cutTables()
  const kernels = moverKernels(device)
  const trace = mirrorRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)?.sceneTrace,
    posesAt = trace?.movingPoses()
  if (!selection || !cut || !kernels.stages.ready) return undefined
  if (!selection.posesMoving && posesAt === undefined) return undefined
  const state = stateOf(rt, device)
  if (state.asked !== rt.run.frame) {
    state.asked = rt.run.frame
    packDoubles(state.words, 0, rt.run.gate.cam.eye)
    state.words[8] = rt.layout.selectionRoots.length
    state.words[9] = posesAt ?? NO_INDEX
    state.words[10] = trace?.capacity ?? 0
    device.queue.writeBuffer(state.params, 0, state.words)
  }
  const { next } = state.identity
  next[0] = cut.views.nodes
  next[1] = cut.views.frames
  next[2] = cut.views.worlds
  next[3] = cut.views.tree
  next[4] = selection.previous
  // The parameters stand in where no trace has poses: `placements.y` names none, no word of it is read.
  const poses = (next[5] = trace?.table ?? state.params)
  if (state.identity.moved() || !state.run)
    state.run = {
      clear: kernels.stages.pipelineOf(CLEAR_MOVERS),
      list: kernels.stages.pipelineOf(LIST_MOVERS),
      group: device.createBindGroup({
        label: LABEL,
        layout: kernels.layout,
        entries: [
          ...dagReadGroupEntries(cut.views),
          { binding: DAG_BINDING.previous, resource: selection.previous },
          { binding: B.list, resource: { buffer: state.list } },
          { binding: B.params, resource: { buffer: state.params } },
          { binding: B.poses, resource: { buffer: poses } },
        ],
      }),
      placements: 0,
      width: groupWidth(device.limits),
      frame: -1,
      encoded: state.run?.encoded ?? -1,
    }
  state.run.placements = rt.layout.selectionRoots.length
  state.run.frame = rt.run.frame
  return state.run
}

/** The listing of `run` in `pass`, unless this image's was encoded already (a reader before this one encoded it): the list cleared, then a
 *  thread a placement. One listing an image whoever reads it. */
export function encodeMoverList(pass: GPUComputePassEncoder, run: MoverListRun) {
  if (run.encoded === run.frame) return
  run.encoded = run.frame
  pass.setBindGroup(0, run.group)
  pass.setPipeline(run.clear)
  pass.dispatchWorkgroups(ceilDiv(MOVER_LIST_WORDS, WORKGROUP_THREADS))
  if (!run.placements) return
  pass.setPipeline(run.list)
  dispatchRows(pass, ceilDiv(run.placements, WORKGROUP_THREADS), 1, run.width)
}
