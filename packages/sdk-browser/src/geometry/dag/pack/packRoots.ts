import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { rootMark } from '../placement/rootReach.ts'
import { parentErrorOf } from '../../selection/helpers.ts'
import { openBuckets, UNSEATED, type PlacementIndex } from '../../selection/placements.ts'
import {
  DAG_NODE_FLOATS,
  type DagCutLinks,
  type DagPackShared,
  type DagRoot,
  type PackedDag,
} from '../types.ts'
import { linksFor, type CullingLinks } from '../../cut/links.ts'
import { packCullingNodes } from './packNodes.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import { hierarchyLevelSizes, pageDepths } from '../hierarchy.ts'
import { hierarchyOf, structureOf } from '../../selection/actorShape.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { DagCapacity } from './packCapacity.ts'
import { WORLD_ROOT_MARK } from '../worlds/worldLinks.ts'
import {
  drawDistanceMarks,
  ROOT_PARENT_MARK,
  STAND_IN_FREE,
  STAND_IN_WAITING,
} from '../frameTable.ts'
import { DRAW_DISTANCE_STRIDE, writeDrawDistanceAt } from '../drawDistance.ts'
import { placeParentNode } from './packParents.ts'
import { rootParentOf, standInOf } from '../../../placement/rows/rows.ts'

/** A ROOT PLACED IN A PACKING (`pack.ts`): its primitive's nodes, shared by its placements, its
 *  world, mark, draw distance and links, and the shift that leads its pages to their records. */

/** The first page of a placement the room holds and no root filled: past every page. */
const ROOM_BASE = 0x7fffffff

export type Culling = NonNullable<DagRoot['culling']>

export type PackShared = DagPackShared
export const emptyShared = (): PackShared => ({
  firstOf: new Map(),
  nodeBlocks: new Map(),
})

/** The tables a packing writes a root into, and its live counts (`placeRoot`). */
export type Packing = Pick<
  PackedDag,
  | 'nodes'
  | 'worlds'
  | 'rootNodes'
  | 'rootBases'
  | 'mark'
  | 'drawDistance'
  | 'parentNode'
  | 'standIn'
  | 'parentNodes'
  | 'recordShift'
  | 'infoShift'
> & {
  nodeInts: Uint32Array
  pageIndex: PlacementIndex
  cutLinks: DagCutLinks[]
  shares: number[]
  live: NonNullable<PackedDag['live']>
  shared: PackShared
  rootClusters: number
}

/** Every root descends the hierarchy its pages were built with, by the one builder
 *  (`page-codec-wasm/src/culling.rs`): a compiled primitive's manifest, an HLOD actor's, a run-time
 *  cut's. A root without one comes from a cache older than the cut it is packed for. */
export function cullingOf(root: DagRoot) {
  const culling = hierarchyOf(root)
  if (culling) return culling
  throw new EngineError('STALE_CACHE', 'A cluster root without its culling hierarchy: recompile', {
    pages: root.pages.length,
  })
}

/** The nodes of `root`'s hierarchy: an HLOD actor's known before its records are in. */
export function nodesOf(root: DagRoot) {
  if (root.hlod?.late) return root.hlod.late.nodes
  const { nodes, stride } = cullingOf(root)
  return nodes.length / stride
}

/** Per hierarchy's links — one of each shape among a world's actors (`../../hlod/worldHlod.ts`) —,
 *  its level sizes and its pages' depths, for every packing: a cut made beside the running one walks
 *  no hierarchy again. */
const levelSizes = new WeakMap<CullingLinks, readonly number[]>(),
  depths = new WeakMap<CullingLinks, Uint8Array>()

/** The level sizes of `root`'s hierarchy, walked once per shape: every placement shares it. */
export function levelSizesOf(root: DagRoot) {
  if (root.hlod?.late) return lateLevels(root.hlod.late.nodes)
  const culling = cullingOf(root)
  return entryOf(levelSizes, linksFor(culling, root.pages.length), () =>
    hierarchyLevelSizes(culling.nodes, culling.stride),
  )
}

/** The levels of a hierarchy of `nodes` nodes, its shape not known: as many as the builder makes at
 *  most (`page-codec-wasm/src/culling.rs`) — under the root, a tree of `CULLING_FANOUT` children a
 *  node over the levels' trees, each such a tree over its parts —, one node counted in each. Only how
 *  many there are is read of a packing's levels (`../encode.ts`, `levelsOf`): the passes a frame runs
 *  are those of the pages resident (`PackedDag.residentLevels`). */
const lateLevels = (nodes: number) =>
  new Array<number>(nodes > 1 ? 2 + 2 * ceilDiv(Math.log2(nodes), 2) : 1).fill(1)

/** The share of `pages` on the hierarchy `nodes`, when one of its placements is packed. */
export function shareOf(
  { firstOf }: PackShared,
  pages: DagRoot['pages'],
  nodes: Float64Array,
): ReturnType<PackShared['firstOf']['get']> {
  let share = firstOf.get(pages)
  while (share && share.nodes !== nodes) share = share.next
  return share
}

/**
 * The nodes of `root`'s primitive in the node table, packed behind the live ones at its first
 * placement and shared by every later one: each node's first page counted from the primitive's.
 */
function nodeBlockOf(p: Packing, root: DagRoot, culling: Culling) {
  const known = p.shared.nodeBlocks.get(culling.nodes)
  if (known) return known
  const nodeBase = p.live.nodes,
    place = { nodeBase, pageBase: 0 }
  const grow = pagesDisplacementReach(root.pages)
  const nodeCount = packCullingNodes(p.nodes, p.nodeInts, culling, place, grow)
  const block = { nodeBase, nodeCount }
  p.shared.nodeBlocks.set(culling.nodes, block)
  p.live.nodes += nodeCount
  return block
}

/**
 * Placement `w`'s mark — its reach in its high bits (`rootMark`) — and its columns, from its root.
 * An HLOD actor's placement is marked so, whatever its root's own bits (`WORLD_ROOT_MARK`), one
 * that names a distance (`DRAW_DISTANCE_MARK`, `DRAW_INSTANCE_MARK`), and one that is an instance of
 * an assembly (`ROOT_PARENT_MARK`). The distances' column is made by the first placement that names some, the parents' likewise: the node
 * that holds the group above an instance's root — its row's, read where it lies (`rootParentOf`) —,
 * shared by the placements that read the same group (`packParents.ts`).
 */
function placeMark(p: Packing, root: DagRoot, w: number) {
  const distance = root.drawDistance,
    parent = rootParentOf(root)
  // Its mark and reach as every sender builds them (`rootMark`) — a sprite's turn from its
  // collection, which no send follows until it moves.
  p.mark[w] =
    rootMark(root) |
    (root.hlod ? WORLD_ROOT_MARK : 0) |
    drawDistanceMarks(distance) |
    (parent ? ROOT_PARENT_MARK : 0)
  if (distance || p.drawDistance) {
    p.drawDistance ??= new Float32Array(DRAW_DISTANCE_STRIDE * p.mark.length)
    writeDrawDistanceAt(p.drawDistance, w, distance)
  }
  if (parent || p.parentNode) {
    p.parentNode ??= new Uint32Array(p.mark.length).fill(NO_INDEX)
    const node = parent && placeParentNode(p, parent)
    p.parentNode[w] = node ?? NO_INDEX
    // A group the table has no node for names none: the instance opens whatever the group says.
    if (parent && node === undefined) p.mark[w] &= ~ROOT_PARENT_MARK
    // A run-time assembly's mesh stands in for it: waited on until an adoption or a flip names
    // its rank (`writeRootParentWords`), never given way to on a packing's word.
    if (node !== undefined && standInOf(root)) {
      p.standIn ??= new Uint32Array(p.mark.length)
      p.standIn[w] = STAND_IN_WAITING
    } else if (p.standIn) p.standIn[w] = STAND_IN_FREE
  }
}

/** What `placeRoot` packs an HLOD actor in, when the packing keeps slots for them: none yet. */
type Unseated = 'unseated'

/**
 * Root `root` packed as placement `w`, behind the live pages: its world, root node — its
 * primitive's, shared — and mark, its links, its pages' placement words, and the shifts that lead
 * its pages to their records, the first record `recordBase` gives for its leaves, and to their
 * cluster records, the first of its share's own (`PackedDag.shares`). An HLOD actor of a packing that
 * keeps slots for them is packed in none (`packSlots.ts`): it has no node, no record, no share.
 */
export function placeRoot(
  p: Packing,
  root: DagRoot,
  w: number,
  recordBase: ((nodes: Float64Array, leafOf: Int32Array) => number) | Unseated,
) {
  if (recordBase === 'unseated') return placeActor(p, root, w)
  const culling = cullingOf(root),
    { nodeBase, nodeCount } = nodeBlockOf(p, root, culling),
    shape = shapeOf(root),
    { pageBase, pageCount: count } = placeSpan(p, root, w, { ...shape, nodeBase, nodeCount })
  p.rootBases[w] = nodeBase
  p.rootNodes[w] = root.parked ? NO_INDEX : nodeBase
  // A page array placed before on the same nodes — a share — has its records and its cluster
  // records: one lookup, nothing written. On other nodes, it is a share of its own.
  let first = shareOf(p.shared, root.pages, culling.nodes)
  if (!first) {
    first = {
      nodes: culling.nodes,
      recordBase: recordBase(culling.nodes, shape.links.leafOfPage),
      infoBase: p.live.infos,
      rootClusters: rootClusterCount(root),
      next: p.shared.firstOf.get(root.pages),
    }
    p.shared.firstOf.set(root.pages, first)
    p.shares.push(w)
    p.live.infos += count
  }
  p.recordShift[w] = (first.recordBase - pageBase) >>> 0
  p.infoShift[w] = (first.infoBase - pageBase) >>> 0
  p.rootClusters += first.rootClusters
}

/** HLOD actor `root` packed as placement `w` in no slot: its world, its mark and its pages, whose
 *  links come with the slots when its records are not in (`LateActor`, `packSlots.ts`). */
function placeActor(p: Packing, root: DagRoot, w: number) {
  const shape = root.hlod!.late ? NO_SHAPE : shapeOf(root)
  placeSpan(p, root, w, { ...shape, nodeBase: 0, nodeCount: 0 })
  placeUnseated(p, w)
  p.rootClusters += rootClusterCount(root)
}

/** What `root`'s records say of its pages: their groups, their hierarchy's links, and the levels
 *  they need reached once resident, walked once per shape. */
export function shapeOf(root: DagRoot) {
  const culling = cullingOf(root),
    structure = structureOf(root),
    links = linksFor(culling, root.pages.length)
  const depth = entryOf(depths, links, () =>
    pageDepths(culling.nodes, culling.stride, links, structure),
  )
  return { structure, links, depth }
}

/** What is said of the pages of an actor whose records are not in. */
export const NO_SHAPE: ReturnType<typeof shapeOf> = Object.freeze({
  structure: undefined,
  links: linksFor({ nodes: new Float64Array(0), stride: 1 }, 0),
  depth: new Uint8Array(0),
})

/** Placement `w` of `root` behind the live ones: its world, its mark, and the span of its pages,
 *  linked as `links` say. */
function placeSpan(
  p: Packing,
  root: DagRoot,
  w: number,
  links: Omit<DagCutLinks, 'pageBase' | 'pageCount'>,
) {
  const span = { ...links, pageBase: p.live.pages, pageCount: root.pages.length }
  p.worlds.set(root.world.elements, w * 16)
  placeMark(p, root, w)
  p.cutLinks.push(span)
  p.pageIndex.baseOfRoot[w] = span.pageBase
  p.live.pages += span.pageCount
  p.pageIndex.packedCount = p.live.pages
  openBuckets(p.pageIndex, w, span.pageBase)
  p.live.entries += nodesOf(root)
  p.live.worlds = w + 1
  return span
}

/** Placement `w`, an HLOD actor, in no slot: no root node, no record, no cluster record. */
export function placeUnseated(
  p: Pick<PackedDag, 'rootBases' | 'rootNodes' | 'recordShift' | 'infoShift'>,
  w: number,
) {
  p.rootBases[w] = NO_INDEX
  p.rootNodes[w] = NO_INDEX
  p.recordShift[w] = 0
  p.infoShift[w] = UNSEATED
}

/** The pages of `root` whose parent error is not finite: the clusters a view starts a descent on. */
function rootClusterCount(root: DagRoot) {
  let count = 0
  for (const rec of root.pages) if (parentErrorOf(rec) === null) count++
  return count
}

/** A packing's tables at `capacity`: every placement past the live ones parked, every page past
 *  them in no placement (`NO_INDEX`). */
export function allocatePacking(capacity: DagCapacity, shared: PackShared): Packing {
  const nodes = new Float32Array(Math.max(1, capacity.nodes) * DAG_NODE_FLOATS),
    worldSlots = Math.max(1, capacity.worlds)
  return {
    nodes,
    nodeInts: new Uint32Array(nodes.buffer),
    // Each placement's first page; the room past the live ones names no page (`rootOfPacked`).
    pageIndex: {
      baseOfRoot: new Int32Array(worldSlots).fill(ROOM_BASE),
      packedCount: 0,
      bucketRoot: new Int32Array(0),
    },
    worlds: new Float32Array(worldSlots * 16),
    recordShift: new Uint32Array(worldSlots),
    infoShift: new Uint32Array(worldSlots),
    // Each primitive's root, which prepare deposits in pass 0's queue; a parked row deposits none,
    // and `rootBases` keeps the node it takes back.
    rootNodes: new Uint32Array(worldSlots).fill(NO_INDEX),
    rootBases: new Uint32Array(worldSlots).fill(NO_INDEX),
    // The whole frame word: the mark's bits, and the deformation reach above them (`rootMark`).
    mark: new Uint32Array(worldSlots),
    parentNodes: new Map(),
    cutLinks: [],
    shares: [],
    live: { pages: 0, nodes: 0, worlds: 0, entries: 0, infos: 0 },
    shared,
    rootClusters: 0,
  }
}
