import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import { atOnce } from '../../../frame/atOnce.ts'
import type { DagRoot, PackedDag } from '../types.ts'
import {
  memberShift,
  placementTreeShape,
  memberSteps,
  treeAsked,
  treeLevelCapacity,
  treeNodeCount,
} from '../placement/placementTree.ts'
import { cullingOf, levelSizesOf, nodesOf } from './packRoots.ts'
import { newParents } from './packParents.ts'
import { slotted, type SlotRoom } from './packSlots.ts'
import type { WorldChain } from '../worlds/worldLinks.ts'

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
export const OPEN_ROOM = { pages: 4096, placements: 4096, levels: 16 }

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
export const placementRoom = ({ length }: readonly DagRoot[]) =>
  Math.min(length + OPEN_ROOM.placements, treeLevelCapacity(length))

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
 *  flat. A placement's levels lie `shift` below the placement tree's (`../placement/placementTree.ts`). */
export const countRoots = (...asked: Parameters<typeof countSteps>) => atOnce(countSteps(...asked))

/** The roots one step of a count reads. */
const PIECE = 256

/** `countRoots` in steps, a few roots each: for a cut packed between the frames. */
function* countSteps(
  roots: readonly DagRoot[],
  shift = 0,
  holds: (nodes: Float64Array) => boolean = () => false,
  parentNodes: ReadonlyMap<string, number> = new Map(),
): Generator<void, RootCounts> {
  let pages = 0,
    entries = 0,
    nodes = 0,
    parents = 0
  const levels: number[] = [],
    seen = new Set<Float64Array>(),
    groups = new Set<string>()
  for (const [w, root] of roots.entries()) {
    if (w % PIECE === 0) {
      parents = newParents(roots.slice(w, w + PIECE), parentNodes, groups)
      yield
    }
    const sizes = levelSizesOf(root),
      count = nodesOf(root),
      // An actor whose records are not in lies in slots alone: it has no nodes of its own.
      held = unmade(root) ? undefined : cullingOf(root).nodes
    pages += root.pages.length
    entries += count
    if (held && !seen.has(held) && !holds(held)) nodes += count
    if (held) seen.add(held)
    for (let level = 0; level < sizes.length; level++)
      levels[level + shift] = (levels[level + shift] ?? 0) + sizes[level]
  }
  return { pages, entries, nodes: nodes + parents, parents, levels }
}

/** What `countRoots` counts. */
type RootCounts = {
  pages: number
  entries: number
  nodes: number
  parents: number
  levels: number[]
}

/** What a packing whose actors take slots keeps: the slots, and the chain of the actors that do. */
export type KeptSlots = { slots: SlotRoom; chain: WorldChain }

/** Whether `root` is an HLOD actor whose records are not in (`LateActor`). */
const unmade = ({ hlod }: DagRoot) => !!hlod?.late && !hlod.late.made

/** The nodes no placement holds a copy of where the actors of `roots` take slots: those actors'. */
function* actorNodes(
  roots: readonly DagRoot[],
  { chain }: KeptSlots,
): Generator<void, (held: Float64Array) => boolean> {
  const nodes = new Set<Float64Array>()
  for (const [w, root] of roots.entries()) {
    if (slotted(root, chain) && !unmade(root)) nodes.add(cullingOf(root).nodes)
    if (w % PIECE === PIECE - 1) yield
  }
  return (held: Float64Array) => nodes.has(held)
}

/** The pages, queue entries (`nodes`) and placements `roots` fill: what a growth's capacity starts
 *  from. */
export function dagRootCounts(roots: readonly DagRoot[]): DagCapacity {
  const { pages, entries } = countRoots(roots)
  return { pages, nodes: entries, worlds: roots.length }
}

/**
 * What a packing of `roots` at `capacity` holds before any is written: its live counts, the
 * placement tree over every placement, laid out for the capacity's placements and seated when its
 * rule asks (`treeAsked`), and its levels: a member's lie below a seated tree's. Where its actors take
 * slots (`kept`), their nodes are the slots', every actor's entries and levels counted all the same. In
 * steps, a few roots each.
 */
export function* packPlan(roots: readonly DagRoot[], capacity?: DagCapacity, kept?: KeptSlots) {
  const room = capacity,
    worlds = Math.max(roots.length, room?.worlds ?? 0)
  // The tree's nodes follow the primitives' shared ones: an append adds none of either.
  const first = yield* countSteps(roots, 0, kept && (yield* actorNodes(roots, kept)))
  if (kept) first.nodes += kept.slots.count * kept.slots.nodes
  // A growth's room for a packing that names groups above instances' roots also keeps a node for
  // every placement it takes: the most distinct groups they can name, so that a placement seated
  // in the room finds its group's node and no cut is made again for the want of one.
  const parentRoom = room?.ahead && first.parents > 0 ? Math.max(0, worlds - roots.length) : 0
  const primitiveNodes = roomFor(first.nodes, room?.primitiveNodes, room) + parentRoom
  // Laid out for the room's placements, the tree is seated when the placements ask it, else it sleeps
  // in the room (`roomTree`) and adds no level until an append wakes it (`packAppend.ts`).
  // The queue names its nodes past those of every slot the packing may come to take.
  const named =
    primitiveNodes + (kept ? (kept.slots.most - kept.slots.count) * kept.slots.nodes : 0)
  const laid = placementTreeShape(worlds, named),
    asked = laid && treeAsked(room?.held ?? 0, roots.length)
  if (asked) yield* memberSteps(laid, roots)
  const tree = asked ? laid : undefined,
    roomTree = asked ? undefined : laid
  const shift = memberShift(tree)
  const counted = shift ? yield* countSteps(roots, shift) : first
  tree?.levels.forEach(({ count }, l) => (counted.levels[l] = (counted.levels[l] ?? 0) + count))
  const treeNodes = treeNodeCount(laid),
    nodes = named + treeNodes
  // Every placement's entry for each of its nodes — the room's included —, one at least for each
  // placement's root slot (`dagPrepare`), then the tree's.
  const entries = Math.max(first.entries, room?.nodes ?? 0, worlds) + treeNodes
  // The levels laid out: the room's, and the roots' below the tree asleep in it, which wakes over
  // them in place (`packWake.ts`).
  const levelsLaid = Math.max(room?.levels ?? 0, first.levels.length + memberShift(roomTree))
  return {
    ...{ ...counted, nodes, primitiveNodes, entries, tree, roomTree },
    ...{ room, worlds, levelsLaid },
  }
}

/** What `packPlan` lays out. */
export type PackPlan =
  ReturnType<typeof packPlan> extends Generator<unknown, infer Plan> ? Plan : never
