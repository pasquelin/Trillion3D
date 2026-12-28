/**
 * THE PLACEMENT TREE KEPT TO THE POSES IT BOUNDS: a selection's tree (`../placement/placementTree.ts`) fitted
 * again where a change lands, and only there, once before the next cut is encoded — a placement
 * parked or taken back, marked past what a box holds, one whose pose a send moved (`updateWorlds`,
 * a call's or a host walk's alike), one a parent composes on the GPU
 * (`../../../placement/compose/gpuCompose.ts`) whose parent moved, or one appended. The refit is the GPU's, the
 * engine's one (`treeRefit.ts`), and so are the leaves it fits over (`TreeLeaves`): this module
 * names the placements whose leaves are written and the groups to fit, and holds no box. Each
 * placement named is weighed by the seats first (`treeSeats.ts`): a partition's row a cell placed
 * sits in a group of its cell, the order words of the slots it traded sent before the refit.
 */
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { drawnAlways, treeMarkMoved, TREE_SPAN } from '../placement/placementTree.ts'
import { type PackedDag } from '../types.ts'
import { mirrorKey } from '../../cut/adoption/denseKeys.ts'
import { createChangedRuns } from '../../residency/ranges.ts'
import { createTreeRefit } from './treeRefit.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import type { TreeTable } from './treeTable.ts'
import { createTreeSeats, type TreeSeats } from './treeSeats.ts'

/** The one writer of the tree's leaves (`../../../placement/tree/treeLeaves.ts`): each placement's root
 *  node box, grown by its reach, carried by the world the GPU holds of it. `encode` writes into
 *  `members` the leaves of the `count` placements `ranks` names — every placement's when `whole` —
 *  and of every root a parent composes; nothing is written, and nothing fits, until it is `ready`:
 *  every world it reads on the GPU. A leaf holds the ball of the group above its root only where
 *  the cut's packing named some (`parented`, `leafStride`), and the point a copy that fades is
 *  culled at by its draw distance where it writes them (`copies`). */
export type TreeLeaves = {
  /** Whether it can write: the worlds on the GPU and the leaves kernel of that width compiled
   *  (asked now where not). */
  ready(parented: boolean): boolean
  /** Whether the leaves it writes now hold each copy that fades' cull point in their boxes
   *  (`../../../placement/tree/treeLeavesWgsl.ts`'s `copies`): in a session that draws such copies,
   *  once that kernel is compiled (started now where not, no frame waiting for it). None for a
   *  writer that never does. */
  copies?(parented: boolean): boolean
  encode(
    encoder: GPUCommandEncoder,
    tables: {
      members: GPUBuffer
      nodes: GPUTextureView
      frames: GPUTextureView
      parented: boolean
      /** The leaves hold the copies' cull points (`copies`). */
      copies: boolean
    },
    named: { ranks: Int32Array<ArrayBuffer>; count: number; whole: boolean },
  ): void
}

type Tree = NonNullable<PackedDag['placementTree']>

/** What a sync fits: the tree and its refit, the writer of leaves, the tables the leaves read,
 *  what moved since the tree was last read, each placement once, the groups a composition moved
 *  (fitted once, before the next cut reads the tree; the first cut fits every group: the tree
 *  packs open (`packPlacementTree`), the refit is the one fit there is), the placements whose leaf
 *  is written, ascending — one scratch for every sync —, whether the next fit writes every leaf
 *  (the first, or one whose leaves change kernel), and whether the leaves hold the copies' cull
 *  points (`TreeLeaves.copies`). */
type Fit = {
  device: GPUDevice
  tree: Tree
  refit: ReturnType<typeof createTreeRefit>
  leaves: TreeLeaves | undefined
  /** The node table, whose view a growth makes again (`../slotGrowth.ts`). */
  nodes: { view: GPUTextureView }
  frames: GPUTextureView
  dirty: ReturnType<typeof createChangedRuns>
  groups: Set<number>
  /** The set the next groups gather in: it trades places with `groups` at each fit, so a fit that
   *  throws has let its groups go all the same. */
  spare: Set<number>
  written: Int32Array<ArrayBuffer>
  whole: boolean
  copies: boolean
  /** The seats of a partition's rows (`treeSeats.ts`): the member slots they traded (`traded`) go up
   *  to `table` before the refit. */
  seats: TreeSeats
  traded: ReturnType<typeof createChangedRuns>
  table: Pick<TreeTable, 'writeMembers'>
}

/** Every group of `tree`, the level the refit fits first. */
const everyGroup = (tree: Tree) => Array.from({ length: tree.levels.at(-1)!.count }, (_, g) => g)

/** What moved fitted again, its leaves written first, in a command buffer of its own. */
function fitMoved(f: Fit) {
  const { tree } = f
  const placements = f.dirty.count ? f.dirty.take() : undefined
  if (!placements?.length && !f.groups.size) return
  // The groups named so far are this fit's; the next ones gather in the other set, emptied.
  const fit = f.groups
  f.groups = f.spare
  f.groups.clear()
  f.spare = fit
  let count = 0
  if (placements) f.written = resized(f.written, placements.length)
  // Each placement weighed before its group is named: both groups a trade touched fit (`treeSeats.ts`).
  const traded = { slots: f.traded, groups: fit }
  for (const w of placements ?? []) {
    if (tree.slot[w] === NO_INDEX) continue
    f.seats.follow(w, traded)
    fit.add(Math.floor(tree.slot[w] / TREE_SPAN))
    f.written[count++] = w
  }
  // A row that found no group free takes one a park freed: its leaf stands, both groups fit.
  f.seats.retry(traded)
  writeTraded(f)
  const encoder = f.device.createCommandEncoder({ label: 'Trillion3D placement tree refit' })
  f.leaves!.encode(
    encoder,
    {
      members: f.refit.members,
      nodes: f.nodes.view,
      frames: f.frames,
      parented: f.refit.parented,
      copies: f.copies,
    },
    { ranks: f.written, count, whole: f.whole },
  )
  f.whole = false
  f.refit.run(encoder, fit)
  f.device.queue.submit([encoder.finish()])
}

/** The order words of the member slots the seats traded since the last fit, one write a run of
 *  them, before the refit reads them. */
function writeTraded(f: Fit) {
  if (!f.traded.count) return
  const { count, pairs } = f.traded.runs()
  for (let r = 0; r < count; r++) f.table.writeMembers(pairs[r * 2], pairs[r * 2 + 1] + 1)
  f.traded.clear()
}

/** What moved fitted again (`fitMoved`) once both kernels are compiled, with a writer of leaves:
 *  leaves written by the other kernel hold other boxes, so where they change kernel
 *  (`TreeLeaves.copies`) every leaf is written again and every group fitted, in this fit. */
function fitWhenReady(f: Fit) {
  const { leaves, refit } = f
  if (!leaves) return
  // Both kernels asked, then both needed: a fit that takes what moved runs its two steps.
  const written = leaves.ready(refit.parented)
  if (!refit.ready() || !written) return
  const copies = !!leaves.copies?.(refit.parented)
  if (copies !== f.copies) {
    f.whole = true
    for (const g of everyGroup(f.tree)) f.groups.add(g)
    f.copies = copies
  }
  fitMoved(f)
}

/** Placement `w`'s group fits again at the next cut: parked or taken back, posed by a send,
 *  appended, or composed on the GPU by a parent from now on or no longer. */
function touchPlacement(f: Fit, w: number) {
  if (w < f.tree.slot.length) f.dirty.mark(w)
}

/** Placement `w`, whose mark is now `mark`, moved from `before`. */
function markPlacement(f: Fit, mark: number, w: number, before: number) {
  const { tree } = f
  if (!treeMarkMoved(before, mark)) return
  touchPlacement(f, w)
  if (w < tree.slot.length && tree.slot[w] !== NO_INDEX)
    mirrorKey(tree.always, w, drawnAlways(mark))
}

/** The member group of placement `w`, none outside the tree. */
function groupOfPlacement(tree: Tree, w: number) {
  const slot = w < tree.slot.length ? tree.slot[w] : NO_INDEX
  return slot === NO_INDEX ? -1 : Math.floor(slot / TREE_SPAN)
}

/** What a follower fits before its first sync: nothing moved yet, every group of the tree named —
 *  the first cut fits every group —, every leaf written at the first fit, by the plain kernel. */
const firstFit = (
  given: Pick<Fit, 'device' | 'tree' | 'refit' | 'leaves' | 'nodes' | 'frames' | 'seats' | 'table'>,
): Fit => ({
  ...given,
  dirty: createChangedRuns(),
  groups: new Set<number>(everyGroup(given.tree)),
  spare: new Set<number>(),
  written: new Int32Array(8),
  whole: true,
  copies: false,
  traded: createChangedRuns(),
})

/** The follower of `packed`'s tree on `resources`; none without a tree. A member of the run
 *  (`../runtime/runtime.ts`): its operations tell it what moved, and every cut fits the tree again first
 *  (`sync`). */
export function createTreeFollower(
  resources: {
    device: GPUDevice
    packed: PackedDag
    cutTables: { nodes: { view: GPUTextureView } }
    treeTable: TreeTable
    frames: { rows: { view: GPUTextureView } }
  },
  leaves?: TreeLeaves,
) {
  const { device, packed, treeTable } = resources,
    tree = packed.placementTree,
    frames = resources.frames.rows.view
  if (!tree) return undefined
  const refit = createTreeRefit(device, packed, tree, { tree: treeTable.view, frames })
  const fitting = firstFit({
    device,
    tree,
    refit,
    leaves,
    nodes: resources.cutTables.nodes,
    frames,
    seats: createTreeSeats(packed, tree),
    table: treeTable,
  })
  // The drawn rows the build left among another cell's are seated at the first fit.
  for (const w of fitting.seats.unseated()) touchPlacement(fitting, w)
  return followerOf(fitting, packed, treeTable, leaves)
}

/** The follower's operations on `fitting`, the fit of `packed`'s tree written to `treeTable`. */
function followerOf(fitting: Fit, packed: PackedDag, treeTable: TreeTable, leaves?: TreeLeaves) {
  const { tree, refit } = fitting
  const touch = (w: number) => touchPlacement(fitting, w)
  return {
    /** Whether the leaves hold the balls of the groups above instances' roots (`leafStride`). */
    parented: refit.parented,
    /** Whether every group's box holds its fading copies' cull points (`TreeLeaves.copies`), which
     *  the cut's variant for copies waits for (`../cutCopies.ts`); no writer of leaves, no fit. */
    get holdsCopyPoints() {
      return !leaves || fitting.copies
    },
    touch,
    /** Placement `w`'s mark moved from `before`: its leaf fits again where its reach moved, and it
     *  joins or leaves the members drawn whatever the view (`drawnAlways`). */
    marked: (w: number, before: number) => markPlacement(fitting, packed.mark[w], w, before),
    /** The poses a send moved (`updateWorlds`), a host walk's as a call's. */
    moved(ranks: ArrayLike<number>) {
      for (let k = 0; k < ranks.length; k++) touch(ranks[k])
    },
    /** The member group of placement `w`, none outside the tree: what a composition names the
     *  groups of the roots a parent moves by, again once `seating` moved. */
    groupOf: (w: number) => groupOfPlacement(tree, w),
    /** How many trades the seats made (`treeSeats.ts`): a group `groupOf` named before it moved may
     *  no longer hold that placement. */
    get seating() {
      return fitting.seats.seating
    },
    /** The placements the seats traded since last taken, each once (`treeSeats.ts`). */
    takeTraded: (visit: (w: number) => void) => fitting.seats.takeTraded(visit),
    /** The groups `named` fit again: those of the roots a parent composed, which moved with it. */
    groupsMoved(named: ArrayLike<number>) {
      for (let k = 0; k < named.length; k++) fitting.groups.add(named[k])
    },
    /** Before every cut on the tables, the main view's or one aside: what moved fitted again, its
     *  leaves written first, in a command buffer of its own that the cut's follows. Without a
     *  writer of leaves, or before the worlds they read are on the GPU, nothing fits: the nodes
     *  keep the boxes they hold — the whole world before the first fit, which no plane rejects. */
    sync() {
      // The members drawn whatever the view, their places moved since sent.
      treeTable.writeAlways()
      fitWhenReady(fitting)
    },
    /** Whether, past `sync`, a move of its members waits for a fit the kernels are not ready for:
     *  its cells' boxes are not their members', and the cut reads none of them
     *  (`OCCLUSION_TREE_STALE`, `../shader/occlusionWgsl.ts`). Without a writer of leaves nothing
     *  ever fits: the boxes hold the whole world, never stale. */
    get stale() {
      return !!leaves && (fitting.dirty.count > 0 || fitting.groups.size > 0)
    },
    dispose: refit.dispose,
  }
}

export type TreeFollower = NonNullable<ReturnType<typeof createTreeFollower>>
