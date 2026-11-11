/**
 * THE PLACEMENT TREE REFIT, ON THE GPU: the one pass that fits the tree's nodes again once a
 * change moved what they bound (`treeRefitWgsl.ts`). A caller names the groups its change touched;
 * the pass fits them and every node above them, bottom up, in one compute pass of one command
 * buffer — a dispatch a level, a thread a node, the engine's one level loop (`treeRefitLevels.ts`) —
 * and nothing else of the tree is read or written.
 * The leaves it fits over are the table `members` holds, `leafStride` doubles a placement, which the GPU
 * alone writes (`../../../placement/tree/treeLeaves.ts`, through `treeFollow.ts`) before `run`: no leaf is
 * taken nor kept on the CPU. The pass is the one entry point of a refit — the placement tree's, and
 * whatever else bounds its boxes the same way.
 *
 * The pass reads and writes the tree's record table in place (`treeTable.ts`), and reads the frame
 * words in theirs (`../frameTable.ts`). Nothing is ever left unfitted, and no group is held open for
 * want of a binding.
 */
import { chainReady } from '../../../lighting/deferred/fullscreen.ts'
import { TREE_REFIT_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { leafStride, treeNodeCount, type PlacementTree } from '../placement/placementTree.ts'
import { leafKernels } from './treeKernels.ts'
import { refitLevels } from '../refitSchedule.ts'
import { REFIT_PARAM_WORDS, TREE_REFIT_WGSL } from './treeRefitWgsl.ts'
import type { PackedDag } from '../types.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { createRefitLevels } from './treeRefitLevels.ts'

/** What a refit reads and writes: the tree's record table (`treeTable.ts`), and the frame words
 *  (`../frameTable.ts`). */
export type RefitTables = { tree: GPUTextureView; frames: GPUTextureView }

export function createTreeRefit(
  device: GPUDevice,
  packed: Pick<PackedDag, 'worldCount' | 'parentNode'>,
  tree: PlacementTree,
  tables: RefitTables,
) {
  const worlds = Math.max(1, packed.worldCount),
    // A packing that names no group above an instance's root holds the box alone in each leaf.
    parented = !!packed.parentNode
  // Written by the leaves pass alone; a proof of the refit on a device sends the leaves it fits.
  const members = device.createBuffer({
    label: 'Trillion3D placement tree leaf boxes',
    size: worlds * leafStride(parented) * 8,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  /** A level's own parameters past its ids (`Params`): what it fits and the level below it. */
  const extra = new Uint32Array(REFIT_PARAM_WORDS - 2)
  // Compiled off the thread as the tree is followed: the frames wait for it, none compiles it.
  const kernel = refitKernel(parented)(device).ask()
  let program: ReturnType<typeof refitProgram> | undefined
  return {
    members,
    /** Whether each leaf holds the ball of its group above an instance's root (`leafStride`). */
    parented,
    /** Whether the refit kernel is compiled (asked now where not): a fit runs it or takes nothing. */
    ready: () => chainReady(kernel),
    /** The groups `groups` and every node above them fit again, encoded in `encoder`: the leaves
     *  they hold are those `members` holds when it runs. */
    run(encoder: GPUCommandEncoder, groups: Iterable<number>) {
      const levels = refitLevels(tree, groups)
      if (!levels.length) return
      program ??= refitProgram(device, tree, tables, members, kernel.get()!)
      const { groups: bound, steps } = program
      let at = 0
      for (let step = 0; step < levels.length; step++) {
        const { level, ids } = levels[step]
        const below = tree.levels[level + 1],
          here = tree.levels[level]
        extra[0] = here.base
        extra[1] = tree.count
        extra[2] = below?.base ?? 0
        extra[3] = below?.count ?? 0
        extra[4] = below ? 1 : 0
        steps.set(step, at, ids.length, extra)
        device.queue.writeBuffer(program.ids, at * 4, ids)
        at += ids.length
      }
      const pass = encoder.beginComputePass({ label: TREE_REFIT_PASS })
      pass.setPipeline(program.pipeline)
      pass.setBindGroup(0, program.tables)
      steps.encode(pass, levels.length, (open, step) => open.setBindGroup(1, bound[step]))
      pass.end()
    },
    dispose() {
      members.destroy()
      program?.ids.destroy()
      program?.steps.dispose()
    },
  }
}

/** The refit kernel of a device, made once for each width of leaf. */
const refitKernel = leafKernels(TREE_REFIT_PASS, TREE_REFIT_WGSL)

/** The refit kernel of leaves `parented` asked of `device` before a tree is followed: the one a cut
 *  wakes in its room (`PackedDag.roomTree`) fits at once. */
export const askTreeRefit = (device: GPUDevice, parented: boolean) =>
  void refitKernel(parented)(device).ask()

/** The refit kernel of leaves `parented` compiled ahead on `device`, no frame waiting for it: the one
 *  a tree whose leaves widen fits by (`../../../placement/roots/rootPasses.ts`, `askRootPasses`). */
export const startTreeRefit = (device: GPUDevice, parented: boolean) =>
  void refitKernel(parented)(device).start()

/** The pipeline's lists and parameters, made when the first pass runs: the tables' group once, and
 *  one group of the pass's own per level — the tree's depth is fixed. */
function refitProgram(
  device: GPUDevice,
  tree: PlacementTree,
  { tree: table, frames }: RefitTables,
  members: GPUBuffer,
  pipeline: GPUComputePipeline,
) {
  const ids = device.createBuffer({
    label: 'Trillion3D placement tree refit ids',
    size: Math.max(1, treeNodeCount(tree)) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const steps = createRefitLevels(
    device,
    'Trillion3D placement tree refit params',
    tree.levels.length,
    REFIT_PARAM_WORDS,
  )
  // The tree's record table, read and written in place, and the frame words.
  const tables = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: sequentialEntries([table, frames]),
  })
  const groups = tree.levels.map((_, step) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(1),
      entries: sequentialEntries([
        {
          buffer: steps.params,
          offset: steps.slots.offset(step)[0],
          size: REFIT_PARAM_WORDS * 4,
        },
        { buffer: ids },
        { buffer: members },
      ]),
    }),
  )
  return { pipeline, ids, steps, tables, groups }
}
