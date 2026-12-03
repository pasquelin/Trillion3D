import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import type { DagRoot, PackedDag } from '../types.ts'
import {
  memberShift,
  placementTreeShape,
  seatMembers,
  treeAsked,
  treeLevelCapacity,
  treeNodeCount,
} from '../placement/placementTree.ts'
import { cullingOf, emptyShared, levelSizesOf, type PackShared } from './packRoots.ts'
import { newParents } from './packParents.ts'

/** WHAT A PACKING HOLDS BEFORE ANY ROOT IS WRITTEN (`pack.ts`): its room, its live counts, its
 *  placement tree and its levels. */

/** Room a packing keeps past its live pages, queue entries (`nodes`: a placement's node each) and
 *  placements, for roots a growth appends (`appendDagRoots`): inert — no root names them — until
 *  one does. Placements of packed primitives add no node: they share theirs. */
export type DagCapacity = {
  pages: number
  nodes: number
  worlds: number
  /** Primitive nodes and records past the live ones, for the primitives a growth brings
   *  (`appendDagRoots`): none when absent, the live ones alone. `records` also bounds the clusters'
   *  records, a set a page array: the one of a source wearing another surface takes its own. */
  primitiveNodes?: number
  records?: number
  /** A growth's room: past what the roots hold, as many primitive nodes and records again
   *  (`grownLength`), at least `AHEAD_MIN` more, for the primitives and sources the growths after
   *  it bring — each doubling of them packs the roots again, O(log) times in all. The absolute
   *  counts above add to it. */
  ahead?: boolean
  /** An open's room (`openCapacity`): as many primitive nodes and records past the live ones,
   *  whatever they are. */
  past?: number
  /** The levels laid out at least, those past the roots' empty: a root as deep as they joins in
   *  place. None the descent reaches costs a dispatch (`../encode.ts`, `levelsDispatched`). */
  levels?: number
  /** The placements the session held before these roots, which the tree's rule reads
   *  (`treeAsked`): a growth's; none at an open. */
  held?: number
}

/** The placements `packed` holds — its live ones (`PackedDag.live`), its sources when it keeps no
 *  count of them —, as each of its readers counts them: the boxes the probes follow, the poses a
 *  cut adopted keeps. */
export const liveWorlds = (packed: Pick<PackedDag, 'live' | 'worldSources'>) =>
  packed.live?.worlds ?? packed.worldSources.length

/** THE ROOM A SESSION'S FIRST CUT KEEPS, for what joins it while it runs — a mesh added, a terrain
 *  chunk, the sources of a model —, appended in place and drawn in the very frame its roots join
 *  (`appendDagRoots`, `../../../placement/growth/grownCutStart.ts`): a reserve, as the GPU scene
 *  and the root pages keep one past what a level loads, but a fixed one, never a share of the
 *  world — about a mebibyte of tables whatever the world holds, inert until a root names it. Pages,
 *  and as many records and primitive nodes; queue entries for twice as many; placements up to the
 *  most the placement tree holds at its depth (`treeLevelCapacity`), its tree laid out for them —
 *  asleep until its rule asks it (`treeAsked`): a tree the room made or made deeper would add
 *  levels to every descent. Past it, a cut is made beside, at a grown capacity
 *  (`DagCapacity.ahead`). */
const OPEN_ROOM = { pages: 4096, placements: 4096, levels: 16 }

/** The capacity a session's first cut over `roots` is packed at (`OPEN_ROOM`). */
export function openCapacity(roots: readonly DagRoot[]): DagCapacity {
  const live = dagRootCounts(roots)
  return {
    pages: live.pages + OPEN_ROOM.pages,
    nodes: live.nodes + 2 * OPEN_ROOM.pages,
    worlds: placementRoom(roots),
    past: OPEN_ROOM.pages,
    levels: OPEN_ROOM.levels,
  }
}

/** The placements a cut over `roots` keeps room for at least — a session's first, and every one
 *  made beside it (`../../../placement/growth/grownCutStart.ts`) —: `OPEN_ROOM.placements` past its
 *  members, up to the most its placement tree holds at its depth. Each batch a growth appends fills
 *  groups of its own (`joinStart`), so a room of a few placements past its members would hold one
 *  join, and every join after it would wait for a cut made beside — out of the image that follows. */
export function placementRoom(roots: readonly DagRoot[]) {
  const world = roots.reduce((count, root) => count + (root.hlod ? 1 : 0), 0),
    members = roots.length - world
  return world + Math.min(members + OPEN_ROOM.placements, treeLevelCapacity(members))
}

/** The least primitive nodes and records a growth's room (`DagCapacity.ahead`) keeps past the
 *  live ones: a few primitives joining a large world pack nothing again. */
const AHEAD_MIN = 64
const roomAhead = (held: number) => Math.max(grownLength(held, held + 1), held + AHEAD_MIN)

/** Slots a packing keeps for `held` live ones: the room's absolute count, its growth's room past
 *  them when `room.ahead`, and an open's past them (`room.past`), whichever is larger. */
export const roomFor = (held: number, absolute: number | undefined, room?: DagCapacity) =>
  Math.max(held + (room?.past ?? 0), absolute ?? 0, room?.ahead ? roomAhead(held) : 0)

/** The live counts of `roots` — pages, queue entries (a placement's node each), nodes, each
 *  primitive's once and none a packing already `holds`, `parents`, one for each distinct group above
 *  an instance's root that no node holds yet (`packParents.ts`), and the nodes' total —, their
 *  levels summed level by level: pass
 *  `L`'s queue only holds entries of level `L`, so this total upper-bounds it, and the pass launches
 *  flat. Placement `w`'s levels lie `shift(w)` below the placement tree's (`../placement/placementTree.ts`). */
export function countRoots(
  roots: readonly DagRoot[],
  shared: PackShared,
  shift: (w: number) => number = () => 0,
  holds: (nodes: Float64Array) => boolean = () => false,
  parentNodes: ReadonlyMap<string, number> = new Map(),
) {
  let pages = 0,
    entries = 0,
    nodes = 0
  const levels: number[] = [],
    seen = new Set<Float64Array>()
  roots.forEach((root, w) => {
    const culling = cullingOf(root),
      sizes = levelSizesOf(culling, shared),
      below = shift(w),
      count = culling.nodes.length / culling.stride
    pages += root.pages.length
    entries += count
    if (!seen.has(culling.nodes) && !holds(culling.nodes)) nodes += count
    seen.add(culling.nodes)
    for (let level = 0; level < sizes.length; level++)
      levels[level + below] = (levels[level + below] ?? 0) + sizes[level]
  })
  const parents = newParents(roots, parentNodes)
  return { pages, entries, nodes: nodes + parents, parents, levels }
}

/** The pages, queue entries (`nodes`) and placements `roots` fill: what a growth's capacity starts
 *  from. */
export function dagRootCounts(roots: readonly DagRoot[]): DagCapacity {
  const { pages, entries } = countRoots(roots, emptyShared())
  return { pages, nodes: entries, worlds: roots.length }
}

/**
 * What a packing of `roots` at `capacity` holds before any is written: its live counts, the
 * placement tree over every placement but the world DAG's — wherever they sit, each starting its
 * own descent —, laid out for the capacity's placements and seated when its rule asks
 * (`treeAsked`), and its levels: a member's lie below a seated tree's. The world DAG's ranks are
 * named (`PackedWorld.roots`), so a packing that holds it keeps room as any other, its links laid
 * out for every placement the room takes.
 */
export function packPlan(roots: readonly DagRoot[], shared: PackShared, capacity?: DagCapacity) {
  const worldRoots = worldRanks(roots),
    isWorld = new Set(worldRoots),
    room = capacity,
    worlds = Math.max(roots.length, room?.worlds ?? 0),
    members = worlds - worldRoots.length
  // The tree's nodes follow the primitives' shared ones: an append adds none of either.
  const first = countRoots(roots, shared)
  // A growth's room for a packing that names groups above instances' roots also keeps a node for
  // every placement it takes: the most distinct groups they can name, so that a placement seated
  // in the room finds its group's node and no cut is made again for the want of one.
  const parentRoom = room?.ahead && first.parents > 0 ? Math.max(0, worlds - roots.length) : 0
  const primitiveNodes = roomFor(first.nodes, room?.primitiveNodes, room) + parentRoom
  // Laid out for the room's members, the tree is seated when the placements ask it, else it sleeps
  // in the room (`roomTree`) and adds no level until an append wakes it (`packAppend.ts`).
  const laid = placementTreeShape({ members, worlds }, primitiveNodes),
    asked = laid && treeAsked(room?.held ?? 0, roots.length, worldRoots.length)
  if (asked) seatMembers(laid, roots, isWorld)
  const tree = asked ? laid : undefined,
    roomTree = asked ? undefined : laid
  const shift = memberShift(tree)
  const counted = shift ? countRoots(roots, shared, (w) => (isWorld.has(w) ? 0 : shift)) : first
  tree?.levels.forEach(({ count }, l) => (counted.levels[l] = (counted.levels[l] ?? 0) + count))
  const treeNodes = treeNodeCount(laid),
    nodes = primitiveNodes + treeNodes
  // Every placement's entry for each of its nodes — the room's included —, one at least for each
  // placement's root slot (`dagPrepare`), then the tree's.
  const entries = Math.max(first.entries, room?.nodes ?? 0, worlds) + treeNodes
  // The levels laid out: the room's, and the roots' below the tree asleep in it, which wakes over
  // them in place (`packWake.ts`).
  const levelsLaid = Math.max(room?.levels ?? 0, first.levels.length + memberShift(roomTree))
  return {
    ...{ ...counted, nodes, primitiveNodes, entries, tree, roomTree },
    ...{ worldRoots, room, worlds, levelsLaid },
  }
}

/** The ranks of `roots` that place the world DAG (an `hlod`), by the row each is placed by —
 *  instance `k` the root of row `k`, the placement of its model it draws (`placeInCell`). */
const worldRanks = (roots: readonly DagRoot[]) =>
  roots
    .flatMap((root, w) => (root.hlod ? [w] : []))
    .sort((a, b) => (roots[a].placement?.index ?? 0) - (roots[b].placement?.index ?? 0))
