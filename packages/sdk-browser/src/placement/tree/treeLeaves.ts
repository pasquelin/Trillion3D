/**
 * THE PLACEMENT TREE'S LEAVES ON THE GPU (`treeLeavesWgsl.ts`), the tree follower's one writer of
 * them (`../../geometry/dag/tree/treeFollow.ts`): in the refit's command buffer, before the refit, the leaves of
 * the placements it names — a pose a send moved, a park, a mark, an append — and of the composed
 * roots whose world the compose worlds pass wrote since (`ComposeState.owed`), each from the world
 * the GPU holds (`../roots/rootWorlds.ts`). The roots' command buffer
 * goes first (`../roots/rootPasses.ts`): a world the host moved is sent, a composed one written, before the
 * leaves read it. No leaf is taken on the CPU, and none is kept there.
 */
import { chainCompiled } from '../../lighting/deferred/fullscreen.ts'
import { treeRefitKernel } from '../../geometry/dag/tree/treeRefit.ts'
import { leafKernels } from '../../geometry/dag/tree/treeKernels.ts'
import type { TreeLeaves } from '../../geometry/dag/tree/treeFollow.ts'
import { liveBuffer, resourceEntry } from '../../gpu/bind/liveEntries.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { TREE_LEAVES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  TREE_LEAVES_FRAMES_BINDING,
  TREE_LEAVES_NODES_BINDING,
  TREE_LEAVES_WGSL,
} from './treeLeavesWgsl.ts'
import {
  createRootList,
  dispatchRootList,
  disposeRootList,
  rootListEntries,
  sendRootList,
  sendWords,
} from '../roots/rootListPass.ts'
import { takeComposed } from '../compose/gpuComposeState.ts'

const PASS: GPUComputePassDescriptor = { label: TREE_LEAVES_PASS }

/** The leaves kernel, made once a device for each width of leaf (`leafStride`). */
export const leafKernel = leafKernels(TREE_LEAVES_PASS, TREE_LEAVES_WGSL)

/** The kernels a tree of leaves `parented` binds on `device`: its leaves' and its refit's. */
const treeKernels = (device: GPUDevice, parented: boolean) => [
  leafKernel(parented)(device),
  treeRefitKernel(device, parented),
]

/** Those kernels compiled ahead, no frame waiting for them: a tree fits once both landed and keeps
 *  its open boxes meanwhile, which no plane rejects (`../../geometry/dag/tree/treeFollow.ts`). Each
 *  frame's entry starts them: no list is made. */
export function startTreeKernels(device: GPUDevice, parented: boolean) {
  leafKernel(parented)(device).start()
  treeRefitKernel(device, parented).start()
}

/** Settles once those kernels landed or were refused, no frame waiting for them: what a cut made
 *  beside the running one waits for before its adoption (`../growth/grownCutStart.ts`). */
export const treeKernelsLanded = (device: GPUDevice, parented: boolean) =>
  Promise.allSettled(treeKernels(device, parented).map((kernel) => kernel.prepare()))

/** The pass over the named placements, then the composed roots (`../roots/rootListPass.ts`), and what its
 *  groups read live while it binds them: the frame words and the nodes of the cut whose tree it
 *  writes the leaves of, and its leaves. */
function createTreeLeavesGpu(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const frame = {
    frames: undefined as GPUTextureView | undefined,
    nodes: undefined as GPUTextureView | undefined,
    members: undefined as GPUBuffer | undefined,
    /** The composed roots the leaves are owed. */
    composed: undefined as GPUBuffer | undefined,
  }
  // Each dispatch's entries (`treeLeavesWgsl.ts`), read live.
  const pass = createRootList(device, TREE_LEAVES_PASS, (list, g) => [
    ...rootListEntries(
      list,
      g,
      [liveBuffer(() => rt.rootWorlds?.worlds), liveBuffer(() => frame.members)],
      () => frame.composed,
    ),
    resourceEntry(TREE_LEAVES_FRAMES_BINDING, () => frame.frames),
    resourceEntry(TREE_LEAVES_NODES_BINDING, () => frame.nodes),
  ])
  return { pass, frame }
}
export type TreeLeavesGpu = ReturnType<typeof createTreeLeavesGpu>

/** The pass's buffers, destroyed with the session. */
export function disposeTreeLeaves(rt: Pick<WebgpuPagesRuntime, 'treeLeaves'>) {
  if (rt.treeLeaves) {
    disposeRootList(rt.treeLeaves.pass)
    rt.treeLeaves.frame.composed?.destroy()
  }
  rt.treeLeaves = undefined
}

/** The tree's leaves of runtime `rt`: what the follower of its cut's tree writes them by. */
export function treeLeaves(rt: WebgpuPagesRuntime): TreeLeaves {
  return {
    ready: (parented) =>
      !!rt.rootWorlds?.worlds &&
      !rt.rootWorlds.whole &&
      !!rt.gpu.device &&
      chainCompiled(leafKernel(parented)(rt.gpu.device)),
    encode(encoder, { members, nodes, frames, parented }, { ranks, count, whole }) {
      const device = rt.gpu.device,
        roots = rt.rootWorlds?.held ?? 0
      if (!device || !roots) return
      // Compiled: the follower asks `ready` before it takes what moved.
      const pipeline = leafKernel(parented)(device).get()!
      // A pass over every root writes the composed roots' leaves too: none is owed after it.
      const state = rt.compose,
        owed = state ? takeComposed(state, state.owed.leaves) : undefined,
        composed = whole || !owed ? 0 : owed.length,
        listed = whole ? roots : count
      if (!listed && !composed) return
      const gpu = (rt.treeLeaves ??= createTreeLeavesGpu(rt, device))
      if (count && !whole) sendRootList(device, gpu.pass, ranks, count)
      if (owed && composed) {
        const label = 'Trillion3D placement tree leaves composed'
        gpu.frame.composed = sendWords(device, gpu.frame.composed, owed, composed, label)
      }
      const pass = encoder.beginComputePass(PASS)
      pass.setPipeline(pipeline)
      gpu.frame.frames = frames
      gpu.frame.nodes = nodes
      gpu.frame.members = members
      if (listed) dispatchRootList(rt, device, pass, pipeline, gpu.pass, 0, roots, listed, whole)
      if (composed)
        dispatchRootList(rt, device, pass, pipeline, gpu.pass, 1, roots, composed, false)
      gpu.frame.frames = undefined
      gpu.frame.nodes = undefined
      gpu.frame.members = undefined
      pass.end()
    },
  }
}
