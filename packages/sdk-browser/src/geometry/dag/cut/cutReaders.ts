import type { CutListCaps } from '../lists/cutListCaps.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import type { DagSlots } from '../pack/packSlots.ts'
import type { DagCutLinks } from '../types.ts'
import type { DagReadTables } from '../shader/bindings.ts'
import type { DagResources } from '../resources.ts'
import { levelsDispatched, liveBlocks } from '../encode.ts'
import { instanceEntries, liveQueueZeroEntries } from '../flagSections.ts'
import type { PlacementTree } from '../placement/placementTree.ts'

/**
 * What a pass beside the cut reads of its tables where they lie (`../../../lighting/rays/rayQuery.ts`):
 * the record tables the culling reads — the nodes, the placements' frame words and records, the
 * placement tree —, bound at its bindings whatever the world's size (`../shader/bindings.ts`,
 * `dagReadEntries`); the tree's top, node 0, `NO_INDEX` without a tree (a node's worth of table
 * then, which no walk reads), and the placements the packing holds live.
 */
export type CutTables = {
  views: DagReadTables
  /** The clusters' hot records and the cold words (residency bits, cold records) the cut rule reads
   *  (`../cut/cutTables.ts`): what the shadow casters judge a cluster by, as the cut does. */
  clusters: GPUTextureView
  cold: GPUTextureView
  /** The pages its residency bits and cold records are laid out for: the packing's, the room a
   *  growth keeps included (`cutView.clusterCount`), where the pages it holds are fewer
   *  (`GpuSelection.pageCount`). */
  pages: number
  treeRoot: number
  /** The members the tree's list holds as last written (`TreeTable.alwaysWritten`): none without a
   *  tree. */
  always: number
  placements: number
  /** Each placement's first page and group links, the first placement of each share (a page array
   *  on a node array, `PackedDag.shares`), and its record shift: what names a page's shared record
   *  (`../layout.ts`, `recordOf`). */
  cutLinks: readonly DagCutLinks[]
  shares: readonly number[]
  /** The slots the world's HLOD actors take in turn, shares of their own (`PackedDag.slots`): what a
   *  reader that keeps what it read of the shares reads them again by, once `revision` moved. */
  slots?: DagSlots
  recordShift: Uint32Array
  /** What a page's index adds to reach its cluster record (`../info/clusterInfoLayout.ts`), and the
   *  records the packing holds room for. */
  infoShift: Uint32Array
  infoCount: number
  /** What a descent over other views reads of the cut (`../shader/descentShape.ts`,
   *  `../../../modules/shadows/pagedShadow/traversal/`): the main view's uniform block as its last cut wrote
   *  it (`../viewLayout.ts`), the levels its descent dispatches (`../encode.ts`), the entries of
   *  queue 0 a view opens now and those no node budget bounds (`../flagSections.ts`,
   *  `liveQueueZeroEntries`, `instanceEntries`), the blocks of its pages' masks
   *  (`../shader/blendMaskWgsl.ts`) and those of its live pages, a prepare's threads
   *  (`../encode.ts`, `liveBlocks`), the ranks its readout holds and the caps its lists hold
   *  (`cutMaxNodes`, ...), and the placement tree's nodes, its cells — every level above its groups,
   *  laid first — and its groups (`../placement/placementTree.ts`), none without a tree. */
  descent: {
    block: Uint32Array
    tree?: { cells: number; groups: number }
    levels: number
    rootSlots: number
    entries: number
    blockCount: number
    liveBlocks: number
    listCap: number
    caps: CutListCaps
  }
}

/** The shape of each tree a cut's tables were read for: its levels never move once laid out
 *  (`placementTreeShape`). */
const shapes = new WeakMap<PlacementTree, NonNullable<CutTables['descent']['tree']>>()

/** The cells and the groups of `tree` (`CutTables.descent.tree`), made once a tree: the shadow
 *  views' descent reads it every frame (`../../../modules/shadows/pagedShadow/traversal/traversalPass.ts`). */
function treeShape(tree?: PlacementTree) {
  if (!tree) return undefined
  let shape = shapes.get(tree)
  if (!shape) {
    const groups = tree.levels.at(-1)!
    shapes.set(tree, (shape = { cells: groups.base, groups: groups.count }))
  }
  return shape
}

/** The tables of `resources` as a pass beside the cut reads them (`CutTables`), as they stand now,
 *  written into `into`: each view the one a growth made last (`RecordTexture.hold`), `block` the
 *  main view's uniform block. */
function writeTables(resources: DagResources, block: Uint32Array, into: CutTables) {
  const { cutTables, frames, treeTable, packed } = resources
  const { views, descent } = into
  views.nodes = cutTables.nodes.view
  views.frames = frames.rows.view
  views.worlds = frames.worlds.view
  views.tree = treeTable.view
  into.clusters = cutTables.clusters.view
  into.cold = cutTables.cold.view
  into.pages = resources.pageCount
  into.treeRoot = packed.placementTree ? 0 : NO_INDEX
  into.always = treeTable.alwaysWritten
  into.placements = packed.live?.worlds ?? packed.worldCount
  into.cutLinks = packed.cutLinks
  into.shares = packed.shares
  into.slots = packed.slots
  into.recordShift = packed.recordShift
  into.infoShift = packed.infoShift
  into.infoCount = packed.infoCount
  descent.block = block
  descent.tree = treeShape(packed.placementTree)
  descent.levels = levelsDispatched(resources)
  descent.rootSlots = liveQueueZeroEntries(packed)
  descent.entries = instanceEntries(packed)
  descent.blockCount = resources.blockCount
  descent.liveBlocks = liveBlocks(resources)
  descent.listCap = resources.listCap
  descent.caps = resources.listCaps
  return into
}

/** The fields two readings are told apart by: those `writeTables` wrote, the reading's own but the
 *  two objects it holds, and each of theirs. */
type ReadingKeys = {
  top: (keyof CutTables)[]
  views: (keyof CutTables['views'])[]
  descent: (keyof CutTables['descent'])[]
}

/** The fields of `written`, a reading as `writeTables` wrote it. */
const readingKeys = (written: CutTables): ReadingKeys => ({
  top: (Object.keys(written) as (keyof CutTables)[]).filter(
    (key) => key !== 'views' && key !== 'descent',
  ),
  views: Object.keys(written.views) as ReadingKeys['views'],
  descent: Object.keys(written.descent) as ReadingKeys['descent'],
})

/** Whether `a` and `b` hold the same value at each of `keys`. */
function sameAt<T>(a: T, b: T, keys: readonly (keyof T)[]) {
  for (let i = 0; i < keys.length; i++) if (a[keys[i]] !== b[keys[i]]) return false
  return true
}

/** Whether the readings `a` and `b` hold the same value at every field of `keys`. */
const sameReading = (a: CutTables, b: CutTables, keys: ReadingKeys) =>
  sameAt(a, b, keys.top) &&
  sameAt(a.views, b.views, keys.views) &&
  sameAt(a.descent, b.descent, keys.descent)

/** A reading of its own, which no later write moves. */
const copyOf = (now: CutTables): CutTables => ({
  ...now,
  views: { ...now.views },
  descent: { ...now.descent },
})

/**
 * What the passes beside a camera cut read of it (`GpuSelection`): its tables (`cutTables`), read
 * again at each call, none once `live` says it is released. A reading is the same object for as long
 * as each of its fields holds — the views a growth makes again, the placement tree a packing lays or
 * wakes, the levels the residency reaches, the placements its roots fill, the lists' caps —, a new
 * one from the first call after one moved: a reading handed out never changes, so a reader that
 * keeps one keeps what it read (`../../../lighting/rays/rayRecords.ts`), and two readings are one
 * object only where every field is the same.
 */
export function cutReaders({ resources }: { resources: DagResources }, live: () => boolean) {
  // The main view's block, one view of it for the cut's life: each cut writes its words.
  const block = new Uint32Array(resources.uniformData.buffer)
  let now: CutTables | undefined, held: CutTables | undefined, keys: ReadingKeys | undefined
  return {
    cutTables() {
      if (!live()) return undefined
      now = writeTables(resources, block, now ?? ({ views: {}, descent: {} } as CutTables))
      keys ??= readingKeys(now)
      if (!held || !sameReading(held, now, keys)) held = copyOf(now)
      return held
    },
  }
}
