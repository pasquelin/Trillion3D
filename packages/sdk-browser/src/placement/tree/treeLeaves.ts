/**
 * THE PLACEMENT TREE'S LEAVES ON THE GPU (`treeLeavesWgsl.ts`), the tree follower's one writer of
 * them (`../../geometry/dag/tree/treeFollow.ts`): in the refit's command buffer, before the refit, the leaves of
 * the placements it names — a pose a send moved, a park, a mark, an append — and of the composed
 * roots whose world the compose worlds pass wrote since (`ComposeState.owed`), each from the world
 * the GPU holds (`../roots/rootWorlds.ts`). The roots' command buffer
 * goes first (`../roots/rootPasses.ts`): a world the host moved is sent, a composed one written, before the
 * leaves read it. No leaf is taken on the CPU, and none is kept there. A session that draws copies of
 * models' instances that fade (`WebgpuVisState.fadesCopies`) writes them with its own kernel once it
 * is compiled (`treeLeavesWgsl`'s `copies`), over the placements' records sent before the cut
 * (`../../frame/render/placementTables.ts`): each such copy's leaf holds the point it is culled at.
 */
import { chainCompiled } from '../../lighting/deferred/fullscreen.ts'
import { treeRefitKernel } from '../../geometry/dag/tree/treeRefit.ts'
import { leafKernels } from '../../geometry/dag/tree/treeKernels.ts'
import type { TreeLeaves } from '../../geometry/dag/tree/treeFollow.ts'
import { bufferEntry, liveBuffer, resourceEntry } from '../../gpu/bind/liveEntries.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { TREE_LEAVES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  TREE_LEAVES_FRAMES_BINDING,
  TREE_LEAVES_NODES_BINDING,
  TREE_LEAVES_RECORDS_BINDING,
  TREE_LEAVES_WGSL,
  treeLeavesWgsl,
} from './treeLeavesWgsl.ts'
import {
  type RootList,
  createRootList,
  dispatchRootList,
  disposeRootList,
  rootListEntries,
  sendRootList,
  sendWords,
} from '../roots/rootListPass.ts'
import { takeComposed } from '../compose/gpuComposeState.ts'

const PASS: GPUComputePassDescriptor = { label: TREE_LEAVES_PASS }

/** The leaves kernel, made once a device for each width of leaf (`leafStride`).
 *  @internal Read by treeLeaves.test.ts, treeKernelsAhead.test.ts and growth.test.ts. */
export const leafKernel = leafKernels(TREE_LEAVES_PASS, TREE_LEAVES_WGSL)

/** The kernels a tree of leaves `parented` binds on `device`, its leaves' and its refit's, started
 *  by each frame's entry, no frame waiting for them and no list made: a tree fits once both landed
 *  and keeps its open boxes meanwhile, which no plane rejects
 *  (`../../geometry/dag/tree/treeFollow.ts`). */
export function startTreeKernels(device: GPUDevice, parented: boolean) {
  leafKernel(parented)(device).start()
  treeRefitKernel(device, parented).start()
}

/** The leaves kernels of a session that draws copies that fade (`treeLeavesWgsl`'s `copies`), their
 *  text made by the first that asks them. */
let copiesKernels: ReturnType<typeof leafKernels> | undefined
const leafCopiesKernel = (parented: boolean) =>
  (copiesKernels ??= leafKernels(TREE_LEAVES_PASS, treeLeavesWgsl(true)))(parented)

/** Whether the copies' leaves kernel of width `parented` is compiled on `device`, both widths
 *  started, no frame waiting for them: a tree made again at the other width (a growth that repacks
 *  it) fits the copies' leaves at once, while the cut's variant for copies runs on. Asked at every
 *  fit: no list made. */
function copiesCompiled(device: GPUDevice, parented: boolean) {
  leafCopiesKernel(!parented)(device).start()
  return leafCopiesKernel(parented)(device).start().ready
}

/** What the pass's groups read live while it binds them: the frame words and the nodes of the cut
 *  whose tree it writes the leaves of, its leaves, the composed roots they are owed and the
 *  placements' records the kernel of copies reads. */
type LeavesFrame = {
  frames?: GPUTextureView
  nodes?: GPUTextureView
  members?: GPUBuffer
  composed?: GPUBuffer
  records?: GPUBuffer
}

/** The pass over the named placements, then the composed roots (`../roots/rootListPass.ts`), its
 *  groups over `frame` (`treeLeavesWgsl.ts`), read live; with `copies`, the placements' records too. */
const leavesList = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  frame: LeavesFrame,
  copies: boolean,
) =>
  createRootList(device, TREE_LEAVES_PASS, (list, g) => [
    ...rootListEntries(
      list,
      g,
      [liveBuffer(() => rt.rootWorlds?.worlds), liveBuffer(() => frame.members)],
      () => frame.composed,
    ),
    resourceEntry(TREE_LEAVES_FRAMES_BINDING, () => frame.frames),
    resourceEntry(TREE_LEAVES_NODES_BINDING, () => frame.nodes),
    ...(copies ? [bufferEntry(TREE_LEAVES_RECORDS_BINDING, () => frame.records)] : []),
  ])

/** The pass of each kernel — the one of copies made by the first fit that writes them — over one
 *  `frame`. */
function createTreeLeavesGpu(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const frame: LeavesFrame = {}
  return {
    pass: leavesList(rt, device, frame, false),
    copies: undefined as RootList | undefined,
    frame,
  }
}
export type TreeLeavesGpu = ReturnType<typeof createTreeLeavesGpu>

/** The pass's buffers, destroyed with the session. */
export function disposeTreeLeaves(rt: Pick<WebgpuPagesRuntime, 'treeLeaves'>) {
  if (rt.treeLeaves) {
    disposeRootList(rt.treeLeaves.pass)
    if (rt.treeLeaves.copies) disposeRootList(rt.treeLeaves.copies)
    rt.treeLeaves.frame.composed?.destroy()
  }
  rt.treeLeaves = undefined
}

/** The pass of the kernel `copies` names on `gpu`: the one of copies made by the first fit that
 *  writes them. */
const leavesListOf = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  gpu: TreeLeavesGpu,
  copies: boolean,
) => (copies ? (gpu.copies ??= leavesList(rt, device, gpu.frame, true)) : gpu.pass)

/** Writes on `encoder` the leaves `named` names (`TreeLeaves.encode`), and the composed roots' the
 *  compose worlds pass owes, by the kernel `tables.copies` names, its groups over `tables`. */
function encodeLeaves(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  { members, nodes, frames, parented, copies }: Parameters<TreeLeaves['encode']>[1],
  { ranks, count, whole }: Parameters<TreeLeaves['encode']>[2],
) {
  const device = rt.gpu.device,
    roots = rt.rootWorlds?.held ?? 0
  if (!device || !roots) return
  // Compiled: the follower asks `ready` and `copies` before it takes what moved.
  const pipeline = (copies ? leafCopiesKernel : leafKernel)(parented)(device).get()!
  // A pass over every root writes the composed roots' leaves too: none is owed after it.
  const state = rt.compose,
    owed = state ? takeComposed(state, state.owed.leaves) : undefined,
    composed = whole || !owed ? 0 : owed.length,
    listed = whole ? roots : count
  if (!listed && !composed) return
  const gpu = (rt.treeLeaves ??= createTreeLeavesGpu(rt, device))
  const list = leavesListOf(rt, device, gpu, copies)
  if (count && !whole) sendRootList(device, list, ranks, count)
  if (owed && composed) {
    const label = 'Trillion3D placement tree leaves composed'
    gpu.frame.composed = sendWords(device, gpu.frame.composed, owed, composed, label)
  }
  const pass = encoder.beginComputePass(PASS)
  pass.setPipeline(pipeline)
  gpu.frame.frames = frames
  gpu.frame.nodes = nodes
  gpu.frame.members = members
  gpu.frame.records = copies ? rt.vis.placementGpu?.buffer : undefined
  if (listed) dispatchRootList(rt, device, pass, pipeline, list, 0, roots, listed, whole)
  if (composed) dispatchRootList(rt, device, pass, pipeline, list, 1, roots, composed, false)
  gpu.frame.frames = undefined
  gpu.frame.nodes = undefined
  gpu.frame.members = undefined
  gpu.frame.records = undefined
  pass.end()
}

/** The tree's leaves of runtime `rt`: what the follower of its cut's tree writes them by. */
export function treeLeaves(rt: WebgpuPagesRuntime): TreeLeaves {
  return {
    ready: (parented) =>
      !!rt.rootWorlds?.worlds &&
      !rt.rootWorlds.whole &&
      !!rt.gpu.device &&
      chainCompiled(leafKernel(parented)(rt.gpu.device)),
    // A session that draws copies that fade, its records sent: their kernel once compiled — started
    // here, both widths, no frame waiting for them —, the plain leaves until then: never a fit held.
    copies: (parented) =>
      rt.vis.fadesCopies &&
      !!rt.vis.placementGpu &&
      !!rt.gpu.device &&
      copiesCompiled(rt.gpu.device, parented),
    encode: (encoder, tables, named) => encodeLeaves(rt, encoder, tables, named),
  }
}
