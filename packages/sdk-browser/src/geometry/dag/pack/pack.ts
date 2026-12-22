import { rootOfPacked, type PlacementIndex } from '../../selection/placements.ts'
import { atOnce } from '../../../frame/scheduling.ts'
import type { DagCutLinks, DagRoot, PackedDag } from '../types.ts'
import { CLUSTER_WORDS, COLD_WORDS, coldBase } from '../layout.ts'
import { createRecordTable } from './packRecords.ts'
import { packWorldLinks, worldLinkWords, type WorldChain } from '../worlds/worldLinks.ts'
import { packPlacementTree } from '../placement/placementTreePack.ts'
import { allocatePacking, emptyShared, placeRoot, type Packing } from './packRoots.ts'
import { packPlan, roomFor, type DagCapacity, type PackPlan } from './packCapacity.ts'
import { reserveSlots, SLOT_CLUSTERS, slotted, type SlotRoom } from './packSlots.ts'

/** The pages the roots of a packing of `plan` name, at least the room's. */
const namesOf = ({ pages, room }: PackPlan) => Math.max(pages, room?.pages ?? 0)

/** What a packing of `plan` holds: its pages, at least the room's, its nodes and placements. */
const sizeOf = (plan: PackPlan, slots?: SlotRoom): DagCapacity => ({
  pages: Math.max(namesOf(plan), slots ? mostInfos(plan, slots) : 0),
  nodes: plan.nodes,
  worlds: plan.worlds,
})

/** The most cluster records a packing of `slots` comes to hold, each a bit of its residency: its slots
 *  taken to their most (`../slotGrowth.ts`), nothing it holds moves. */
const mostInfos = ({ pages, room }: PackPlan, slots: SlotRoom) =>
  roomFor(pages - slots.clusters + slots.count * SLOT_CLUSTERS, room?.records, room) +
  (slots.most - slots.count) * SLOT_CLUSTERS

/**
 * Pack the cluster bands, their box records and the per-primitive culling nodes, at
 * `capacity` — exactly the roots' when none is given.
 *
 * Records are stored once per unique cluster (`packRecords.ts`): the placements of one
 * primitive share them, and the working table names each page's placement, whose record
 * shift leads the page to its record (`../layout.ts`). Nodes are each primitive's once, shared by its
 * placements — a queue entry names the placement beside the node (`../shader/levelWgsl.ts`) —, and the
 * placement tree's are named after them all, held in the tree (`../placement/placementTree.ts`). A packing with room past its roots (a growth's,
 * `grownLength`) takes later placements of its primitives in place (`appendDagRoots`), each a
 * member of its tree and linked to the world's HLOD as the others. `chain` is that of the session's
 * world HLOD, whose switch the cut follows whatever actors of it are among `roots`. With `slots`
 * (`packSlots.ts`), the actors that take some are packed in none, for the loaded cells' to take.
 */
export function packDagSelection(...asked: PackAsked): PackedDag {
  return atOnce(packSteps(...asked))
}

/** What a packing is asked over (`packDagSelection`). */
type PackAsked = [
  roots: readonly DagRoot[],
  capacity?: DagCapacity,
  chain?: WorldChain,
  slots?: SlotRoom,
]

/** `packDagSelection` in steps, a root placed or a table laid each: for a cut packed beside the
 *  running one, whose images go on (`../../../frame/scheduling.ts`, `runInSlices`). */
export function* packSteps(
  ...[roots, capacity, chain, room]: PackAsked
): Generator<void, PackedDag, void> {
  const shared = emptyShared()
  // An actor takes a slot after the packing: into its room, with what the room keeps to write one.
  const kept = capacity && chain && room && { slots: room, chain }
  const plan = yield* packPlan(roots, capacity, kept),
    { tree, roomTree } = plan
  yield
  const size = sizeOf(plan, kept?.slots)
  // The table holds the placements' own nodes; the tree's live in its own (`../tree/treeTable.ts`).
  const p = allocatePacking({ ...size, nodes: plan.primitiveNodes }, shared),
    records = createRecordTable()
  yield* placeRoots(p, roots, records, kept?.chain)
  const slots = kept && reserveSlots(p, records, kept.slots, namesOf(plan))
  shared.records = records
  const worldSources = [...roots]
  if (tree) packPlacementTree({ ...p, worldSources }, tree)
  yield
  const infoSlots = roomFor(p.live.infos, plan.room?.records, plan.room)
  const { clusters, coldWords, cold, linkBase, recordSlots } = yield* recordTables(
    p,
    records,
    size.pages,
    plan,
    chain,
  )
  yield
  return {
    kind: 'dag',
    clusters,
    ...placedTables(p),
    coldWords,
    worldSources,
    levelSizes: paddedLevels(plan.levels, plan.levelsLaid),
    nodeCount: size.nodes,
    entryCount: plan.entries,
    worldCount: size.worlds,
    pageCount: size.pages,
    recordCount: recordSlots,
    infoCount: infoSlots,
    primitiveNodeCount: plan.primitiveNodes,
    pageUrlOf: pageUrlReader(worldSources, p.cutLinks, p.pageIndex),
    ...(slots && { slots }),
    ...(plan.room && { shared }),
    ...(tree && { placementTree: tree }),
    ...(roomTree && { roomTree }),
    ...(chain && { world: packWorldLinks(chain, roots, plan.worlds, { cold, at: linkBase }) }),
  }
}

/** The tables of `p` its placements wrote, as the packing hands them over. */
const placedTables = (p: Packing) => ({
  nodes: p.nodes,
  worlds: p.worlds,
  rootNodes: p.rootNodes,
  rootBases: p.rootBases,
  mark: p.mark,
  drawDistance: p.drawDistance,
  pageIndex: p.pageIndex,
  recordShift: p.recordShift,
  infoShift: p.infoShift,
  rootCount: p.rootClusters,
  cutLinks: p.cutLinks,
  shares: p.shares,
  live: p.live,
  parentNodes: p.parentNodes,
  ...(p.parentNode && { parentNode: p.parentNode }),
  ...(p.standIn && { standIn: p.standIn }),
})

/** Each level's node count, laid out for `laid` levels at least (`packPlan`, `levelsLaid`): the
 *  levels past the roots' empty. */
const paddedLevels = (levels: readonly (number | undefined)[], laid: number) =>
  Uint32Array.from({ length: Math.max(levels.length, laid) }, (_, l) => levels[l] ?? 0)

/** Every root placed in `p`, its records shared with an earlier placement's where they match; an HLOD
 *  actor that takes slots of the packing (`chain`, `slotted`) in none yet. */
function* placeRoots(
  p: Packing,
  roots: readonly DagRoot[],
  records: ReturnType<typeof createRecordTable>,
  chain?: WorldChain,
) {
  for (let w = 0; w < roots.length; w++) {
    const root = roots[w]
    placeRoot(
      p,
      root,
      w,
      chain && slotted(root, chain)
        ? 'unseated'
        : (nodes, leafOf) => records.place(root.pages, nodes, leafOf),
    )
    yield
  }
}

/**
 * The hot records and the cold table of a packing of `pages` pages. The hot record only holds what
 * all five passes of a frame reread; the owner node, the box and the triangles go to the cold. The
 * cold table opens on the residency bits, one word for thirty-two pages, written by delta, then the
 * cold records: no word per page. The placements' links to the world's HLOD cells follow the cold records
 * (`../worlds/worldLinks.ts`).
 */
function* recordTables(
  p: Packing,
  records: ReturnType<typeof createRecordTable>,
  pages: number,
  { worlds, room }: PackPlan,
  chain?: WorldChain,
) {
  const recordSlots = roomFor(records.count, room?.records, room),
    coldAt = coldBase(pages)
  const linkBase = coldAt + Math.max(1, recordSlots) * COLD_WORDS
  const worldWords = chain ? worldLinkWords(worlds, chain) : 0
  const clusters = new Float32Array(Math.max(1, recordSlots) * CLUSTER_WORDS),
    coldWords = new Float32Array(linkBase + worldWords),
    cold = new Uint32Array(coldWords.buffer)
  yield* records.finish(clusters, coldWords, coldAt)
  return { clusters, coldWords, cold, linkBase, recordSlots }
}

/**
 * A page's url is its placement's shared record, the placement read from the page's world word
 * (as `../readiness.ts` does): nothing more is stored per page, as an instance reads
 * its primitive's clusters from its base. Built outside `packDagSelection` so the reader keeps
 * only these, not the packing's working state.
 */
function pageUrlReader(
  roots: readonly DagRoot[],
  cutLinks: readonly DagCutLinks[],
  pageIndex: PlacementIndex,
) {
  return (page: number) => {
    const w = rootOfPacked(pageIndex, page)
    return w < 0 ? undefined : roots[w]?.pages[page - cutLinks[w].pageBase]?.url
  }
}
