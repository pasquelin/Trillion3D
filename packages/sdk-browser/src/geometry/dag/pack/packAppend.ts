import type { DagRoot, PackedDag } from '../types.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import { coldBase } from '../layout.ts'
import { joinPlacementTree, joinStart } from '../placement/placementTreePack.ts'
import { laidTree, memberShift, treeAsked, treeNodeCount } from '../placement/placementTree.ts'
import { wakeRoomTree } from './packWake.ts'
import { deepestLevel } from '../hierarchy.ts'
import { cullingOf, levelSizesOf, placeRoot, type Packing, type PackShared } from './packRoots.ts'
import { countRoots } from './packCapacity.ts'
import { takesParents } from './packParents.ts'
import { forgetStandIns } from '../standIns.ts'
import { rootParentOf } from '../../../placement/rows/rows.ts'

/** The live ranges `appendDagRoots` filled: pages and placements `[from, to)`, the primitive nodes
 *  and records of the primitives it brought — none of them for placements of a primitive the
 *  packing held —, and the placement tree's nodes it rewrote and member slots it filled; or the
 *  tree of its room it woke (`woke`), seated whole. */
export type DagAppended = {
  pages: readonly [number, number]
  worlds: readonly [number, number]
  nodes: readonly [number, number]
  records: readonly [number, number]
  tree: { nodes: Int32Array; members: readonly [number, number] }
  woke: boolean
}

/**
 * `roots` packed in place behind the live ones, into the room `packed` kept (`DagCapacity`): each
 * a later placement of a primitive it holds — the page array of a root already packed, or another
 * of the same nodes whose records are the same words —, so its records are that root's; or the
 * first of a primitive it does not hold, whose nodes and records are written behind the live ones,
 * in the room. The tables then read as a packing of every root at that capacity would: the same
 * words, appended. `undefined` when they do not fit — the caller packs them all again, at a grown
 * capacity.
 */
export function appendDagRoots(
  packed: PackedDag,
  roots: readonly DagRoot[],
): DagAppended | undefined {
  if (!fitsDagRoots(packed, roots)) return undefined
  const shared = packed.shared!,
    live = packed.live!,
    wakes = wakesWith(packed, live, roots.length)
  const from = { ...live },
    blocks = shared.records!.blocks,
    recordsFrom = shared.records!.count,
    tree = packed.placementTree,
    batch: number[] = []
  const p: Packing = {
    ...packed,
    nodeInts: new Uint32Array(packed.nodes.buffer, packed.nodes.byteOffset, packed.nodes.length),
    live,
    shared,
    rootClusters: packed.rootCount,
  }
  for (const root of roots) {
    // Its records are its template's, or new ones.
    placeRoot(p, root, live.worlds, (culling, owner, nodeBase) =>
      shared.records!.place(root.pages, culling.nodes, owner, nodeBase),
    )
    const sizes = levelSizesOf(cullingOf(root), shared),
      shift = memberShift(tree)
    for (let level = 0; level < sizes.length; level++)
      packed.levelSizes[level + shift] += sizes[level]
    const sources = packed.worldSources as DagRoot[]
    sources.push(root)
    batch.push(live.worlds - 1)
  }
  packed.rootCount = p.rootClusters
  // The distances' and the parents' columns, when a placement appended is the first to name one.
  packed.drawDistance = p.drawDistance
  packed.parentNode = p.parentNode
  packed.standIn = p.standIn
  // The stand-ins the appended name are counted again at the next cut (`../standIns.ts`).
  forgetStandIns(packed)
  const recordsTo = shared.records!.count
  shared.records!.finish(packed.clusters, packed.coldWords, coldBase(packed.pageCount), blocks)
  // Members of the tree from now on, in new groups (`joinPlacementTree`): their order words sent
  // with the tree nodes they rewrote. The tree the room woke seats every member at once.
  if (wakes) wakeRoomTree(packed, shared)
  const joined = tree ? joinPlacementTree(packed, tree, batch) : undefined
  return {
    pages: [from.pages, live.pages],
    worlds: [from.worlds, live.worlds],
    nodes: [from.nodes, live.nodes],
    records: [recordsFrom, recordsTo],
    tree: { nodes: joined?.nodes ?? new Int32Array(0), members: joined?.members ?? [0, 0] },
    woke: wakes,
  }
}

/** Whether `roots`, appended as one batch, fit the room `packed` kept (`appendDagRoots`): nothing
 *  written. */
export function fitsDagRoots(packed: PackedDag, roots: readonly DagRoot[]) {
  const { shared, live } = packed
  return (
    !!shared && !!live && fitsRoom(packed, roots, shared, wakesWith(packed, live, roots.length))
  )
}

/** Whether the tree asleep in `packed`'s room wakes with `count` placements more: when the
 *  placements, these with them, ask it (`treeAsked`). */
const wakesWith = (packed: PackedDag, live: NonNullable<PackedDag['live']>, count: number) =>
  !!packed.roomTree && treeAsked(live.worlds, live.worlds + count, packed.world?.roots.length ?? 0)

const newNodeSet = () => new Set<Float64Array>()

/** The first record of `root`'s pages when they are an earlier placement's: those of the same page
 *  array on the same nodes — its share —, or of another array of the same primitive whose records
 *  are the same words — a source wearing another surface —; -1 when the packing holds none of
 *  them. */
function recordsOf(root: DagRoot, shared: PackShared) {
  const nodes = cullingOf(root).nodes,
    first = shared.firstOf.get(root.pages)?.get(nodes)
  if (first) return first.recordBase
  const block = shared.nodeBlocks.get(nodes)
  return block ? (shared.records?.find(root.pages, nodes, block.owner, block.nodeBase) ?? -1) : -1
}

/** Whether `roots` fit the room `packed` kept: no deeper than its levels — below the tree they
 *  wake (`wakes`), as every root it holds —, within its pages, queue entries and placements — and,
 *  for a primitive it does not hold, within the nodes and records it kept, for the groups above
 *  instances' roots as for the primitives'. */
function fitsRoom(
  packed: PackedDag,
  roots: readonly DagRoot[],
  shared: PackShared,
  wakes: boolean,
) {
  // The world DAG's links are laid out over every placement at once (`packWorldLinks`): it is
  // packed with them all, never appended.
  if (roots.some((root) => root.hlod)) return false
  // The leaves of a tree that named no group hold no ball (`takesParents`): packed again, wide.
  if (!takesParents(packed) && roots.some((root) => rootParentOf(root))) return false
  const live = packed.live!,
    laid = laidTree(packed),
    shift = memberShift(wakes ? laid : packed.placementTree),
    added = countRoots(
      roots,
      shared,
      () => shift,
      (nodes) => shared.nodeBlocks.has(nodes),
      packed.parentNodes,
    )
  if (added.levels.length > packed.levelSizes.length) return false
  if (wakes && deepestLevel(packed.levelSizes) + shift > packed.levelSizes.length) return false
  const pages = live.pages + added.pages,
    entries = live.entries + added.entries,
    nodes = live.nodes + added.nodes
  let records = shared.records!.count,
    infos = live.infos
  // The placements of one share — a page array on a node array — read its records once; a share
  // the packing holds has them, and its cluster records: any other brings one of each per page.
  const counted = new Map<DagRoot['pages'], Set<Float64Array>>()
  for (const root of roots) {
    const array = cullingOf(root).nodes,
      seen = entryOf(counted, root.pages, newNodeSet)
    if (seen.has(array)) continue
    seen.add(array)
    if (recordsOf(root, shared) < 0) records += root.pages.length
    if (!shared.firstOf.get(root.pages)?.has(array)) infos += root.pages.length
  }
  // Its member slots take the batch from a new group on (`joinStart`).
  const tree = packed.placementTree
  if (tree && joinStart(tree) + roots.length > tree.capacity) return false
  return (
    pages <= packed.pageCount &&
    entries <= packed.entryCount - treeNodeCount(laid) &&
    live.worlds + roots.length <= packed.worldCount &&
    nodes <= packed.primitiveNodeCount &&
    records <= packed.recordCount &&
    infos <= packed.infoCount
  )
}
