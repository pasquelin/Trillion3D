import type { DagCutLinks, DagRoot, PackedDag } from '../types.ts'
import { COLD_WORDS, coldBase } from '../layout.ts'
import { linksFor } from '../../cut/links.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { packCullingNodes } from './packNodes.ts'
import type { createRecordTable } from './packRecords.ts'
import { infoAt } from '../../selection/placements.ts'
import { cullingOf, NO_SHAPE, nodesOf, placeUnseated, shapeOf, type Packing } from './packRoots.ts'
import type { WorldChain } from '../worlds/worldLinks.ts'

/**
 * THE CHUNK SLOTS OF THE WORLD'S HLOD ACTORS (`../../hlod/worldHlod.ts`): the nodes, the records and
 * the cluster records of an actor — all that weighs of it on the device — lie in slots only while a
 * loaded cell asks for it, and one cell's actor after another takes them
 * (`../runtime/runtimeSeats.ts`).
 *
 * An actor keeps its placement and its packed pages for the packing's life, seated or not: no base
 * moves, no rank changes hands, and a readback that names one of its pages names it whenever it is
 * read. Its shifts (`PackedDag.recordShift`, `infoShift`) and its root node lead to its slots;
 * unseated, it has no root node and its cluster records read none (`UNSEATED`), as a placement
 * whose pages are all missing.
 *
 * Every slot is one size, and an actor takes as many as it needs in a row (`slotsOf`), so any free
 * room serves any actor: none waits for a slot of its own size while others lie empty. A slot is a
 * share of the packing (`PackedDag.shares`), that of an actor's first the actor's, -1 in every other.
 *
 * An actor always loaded — a chain's top, which nothing coarser stands for (`../../hlod/hlodTops.ts`)
 * — takes none: it is packed whole, so it never waits (`slotted`).
 */

/** The clusters a slot holds. */
export const SLOT_CLUSTERS = 64

/** The slots a packing keeps: how many, the nodes of each, the most it takes as the cells loaded ask
 *  more (`../slotGrowth.ts`), and the clusters of the actors that take some. */
export type SlotRoom = { count: number; nodes: number; most: number; clusters: number }

/** Slots laid end to end: the first and how many, and where the first's share, nodes, records and
 *  cluster records lie. */
type SlotBlock = {
  at: number
  count: number
  firstShare: number
  nodeBase: number
  recordBase: number
  infoBase: number
}

/** The slots of a packing: how many, the nodes of each, the most it takes, and the blocks they lie
 *  in, a growth's behind whatever was packed before it. An actor's lie in one. */
export type DagSlots = SlotRoom & {
  blocks: SlotBlock[]
  /** The pages its roots name, every actor's, and the room it keeps past them; the packing names
   *  more, for the slots it comes to take. */
  names: number
  /** Per slot, the first of the actor's that sits in it: its own rank while none does. */
  heads: Int32Array
  /** Per slot, how many actors took it as their first: another number is another taking of it, the
   *  same actor's come back among them. */
  takes: Uint32Array
  /** Moves with each actor that takes slots or leaves them. */
  revision: number
}

/** The slots actor `root` takes in a row: those its clusters fill, one at least. */
export const slotsOf = (root: Pick<DagRoot, 'pages'>) =>
  Math.max(1, ceilDiv(root.pages.length, SLOT_CLUSTERS))

/** Whether `root` takes slots, where a packing keeps some: an HLOD actor of `chain` a cell above
 *  holds — not one always loaded. */
export const slotted = (root: Pick<DagRoot, 'hlod'>, { parent }: Pick<WorldChain, 'parent'>) =>
  !!root.hlod && parent[root.hlod.cell] >= 0

/** What a packing's slots are counted for: the cells `wanted` loaded now, the clusters `room` keeps
 *  at least, and whether it holds as much again as they take (`ahead`), or that alone. */
type SlotNeed = { wanted: ReadonlySet<number>; room: number; ahead: boolean }

/**
 * The slots a packing keeps for the actors among `roots`: twice what those of the cells wanted take,
 * at least `room`, never more than the world's own nor less than its largest actor. None where they
 * would hold as much as the whole world: it is packed whole, unless its actors' records come with their
 * cells (`LateActor`). Without `ahead`, what the cells wanted
 * take alone, where some are. In steps, a few roots each (`pack.ts`, `packSteps`).
 */
export function* slotRoom(
  roots: readonly DagRoot[],
  chain: Pick<WorldChain, 'parent'>,
  { wanted, room, ahead }: SlotNeed,
): Generator<void, SlotRoom | undefined> {
  const seen = new Set<number>()
  /** Whether an actor's records come with its cell: it has no place but a slot. */
  let late = false
  let [clusters, total, asked, largest, nodes] = [0, 0, 0, 1, 0]
  for (const [w, root] of roots.entries()) {
    if (w % 256 === 255) yield
    if (!slotted(root, chain) || seen.has(root.hlod!.cell)) continue
    seen.add(root.hlod!.cell)
    late ||= !!root.hlod!.late
    const slots = slotsOf(root)
    clusters += root.pages.length
    total += slots
    largest = Math.max(largest, slots)
    nodes = Math.max(nodes, ceilDiv(nodesOf(root), slots))
    if (wanted.has(root.hlod!.cell)) asked += slots
  }
  const least = ahead || !asked ? ceilDiv(room, SLOT_CLUSTERS) : 0
  const count = Math.min(total, Math.max(ahead ? 2 * asked : asked, least, largest))
  // Twice the world's own at most: every actor finds a row past the holes others leave.
  return late || count * SLOT_CLUSTERS < clusters
    ? { count, nodes, most: 2 * total, clusters }
    : undefined
}

/** The slots of `room`, laid in `p` behind what it holds, each a share of its own, empty; `names`,
 *  the pages its roots name and its room's. */
export function reserveSlots(
  p: Packing,
  records: ReturnType<typeof createRecordTable>,
  { count, nodes, most, clusters }: SlotRoom,
  names: number,
): DagSlots {
  const slots: DagSlots = {
    ...{ count: 0, nodes, most, blocks: [], revision: 0, names, clusters },
    ...{ heads: new Int32Array(0), takes: new Uint32Array(0) },
  }
  laySlots(slots, count, p, records)
  return slots
}

/** `count` slots more in `slots`, empty, behind what the packing `p` holds: in the last block where
 *  nothing was packed since, else a block of their own. */
function laySlots(
  slots: DagSlots,
  count: number,
  { shares, live }: Pick<PackedDag, 'shares'> & { live: NonNullable<PackedDag['live']> },
  records: ReturnType<typeof createRecordTable>,
) {
  const at = slots.count,
    last = slots.blocks.at(-1),
    block: SlotBlock = {
      ...{ at, count, firstShare: shares.length, nodeBase: live.nodes },
      ...{ recordBase: records.reserve(count * SLOT_CLUSTERS), infoBase: live.infos },
    }
  if (last && follows(slots, last, block)) last.count += count
  else slots.blocks.push(block)
  slots.count += count
  const { heads, takes } = slots
  slots.heads = new Int32Array(slots.count)
  slots.heads.set(heads)
  for (let k = at; k < slots.count; k++) slots.heads[k] = k
  slots.takes = new Uint32Array(slots.count)
  slots.takes.set(takes)
  for (let k = 0; k < count; k++) shares.push(-1)
  live.nodes += count * slots.nodes
  live.infos += count * SLOT_CLUSTERS
}

/** Whether `next` starts where `block` ends, in every table. */
const follows = ({ nodes }: DagSlots, block: SlotBlock, next: SlotBlock) =>
  block.firstShare + block.count === next.firstShare &&
  block.nodeBase + block.count * nodes === next.nodeBase &&
  block.recordBase + block.count * SLOT_CLUSTERS === next.recordBase &&
  block.infoBase + block.count * SLOT_CLUSTERS === next.infoBase

/** The first record `packed` lays its next slots at: its next one, or the first past the world's
 *  links, which lie behind the records it was packed with (`pack.ts`, `recordTables`). */
function nextRecord({ shared, world, pageCount }: PackedDag) {
  const { count } = shared!.records!,
    word = (at: number) => at - coldBase(pageCount)
  return !world || count * COLD_WORDS > word(world.linkBase)
    ? count
    : Math.max(count, ceilDiv(word(world.fileBase + world.files.length), COLD_WORDS))
}

/** The pages a cut of `packed` lists at most, `more` slots taken: an actor's only while it lies in
 *  slots, so those of the slots and of what takes none, and never more than its roots name. */
export const listedPages = (
  { pageCount, slots }: Pick<PackedDag, 'pageCount' | 'slots'>,
  more = 0,
) =>
  slots
    ? Math.min(slots.names, slots.names - slots.clusters + (slots.count + more) * SLOT_CLUSTERS)
    : pageCount

/** What the tables of `packed` hold once it takes `count` slots more: its nodes, its records and its
 *  cluster records, the room it keeps past those its roots fill kept. */
export function withSlots(packed: PackedDag, count: number) {
  const { primitiveNodeCount, recordCount, infoCount, slots, shared } = packed
  return {
    nodes: primitiveNodeCount + count * slots!.nodes,
    records: nextRecord(packed) + count * SLOT_CLUSTERS + (recordCount - shared!.records!.count),
    infos: infoCount + count * SLOT_CLUSTERS,
  }
}

/** `packed`, whose tables hold what `withSlots` says, takes `count` slots more, empty. Nothing it holds
 *  moves: no actor in a slot, no placement, no record. */
export function addSlots(packed: PackedDag, count: number) {
  const sizes = withSlots(packed, count),
    records = packed.shared!.records!
  records.reserve(nextRecord(packed) - records.count)
  laySlots(packed.slots!, count, { shares: packed.shares, live: packed.live! }, records)
  packed.primitiveNodeCount = sizes.nodes
  packed.recordCount = sizes.records
  packed.infoCount = sizes.infos
}

/** The block slot `at` lies in. */
function blockOf({ blocks }: DagSlots, at: number) {
  let k = blocks.length - 1
  while (blocks[k].at > at) k--
  return blocks[k]
}

/** Slot `at`'s share. */
export function slotShare(slots: DagSlots, at: number) {
  const block = blockOf(slots, at)
  return block.firstShare + at - block.at
}

/** The slot share `s` is, -1 for any other share. */
export function slotOfShare(slots: DagSlots | undefined, s: number) {
  if (slots)
    for (const { at, count, firstShare } of slots.blocks)
      if (s >= firstShare && s < firstShare + count) return at + s - firstShare
  return -1
}

/** Slot `at`'s first cluster record. */
export function slotInfoBase(slots: DagSlots, at: number) {
  const block = blockOf(slots, at)
  return block.infoBase + (at - block.at) * SLOT_CLUSTERS
}

/** The first cluster record of share `s` of `packed`: a slot's lies there whoever sits in it. */
export function shareInfoBase({ slots, shares, cutLinks, infoShift }: PackedDag, s: number) {
  const at = slotOfShare(slots, s),
    w = shares[s]
  return at < 0 ? infoAt(infoShift, w, cutLinks[w].pageBase) : slotInfoBase(slots!, at)
}

/** The share that holds the records of share `s`: a slot past an actor's first is of the share of
 *  that one. */
export function sittingShare(slots: DagSlots | undefined, s: number) {
  const at = slotOfShare(slots, s)
  return at < 0 ? s : slotShare(slots!, slots!.heads[at])
}

/** The nodes, the records and the cluster records of actor `root`'s slots from `at` on. */
export function slotSpans(slots: DagSlots, at: number, root: DagRoot) {
  const taken = slotsOf(root),
    block = blockOf(slots, at),
    span = (base: number, each: number): [number, number] => [
      base + (at - block.at) * each,
      base + (at - block.at + taken) * each,
    ]
  return {
    nodes: span(block.nodeBase, slots.nodes),
    records: span(block.recordBase, SLOT_CLUSTERS),
    infos: span(block.infoBase, SLOT_CLUSTERS),
  }
}

/** Slots `at` on of actor `root` lead to `at`, or, let go, each to itself. */
function headSlots({ heads }: DagSlots, at: number, root: DagRoot, seated: boolean) {
  for (let k = at; k < at + slotsOf(root); k++) heads[k] = seated ? at : k
}

/**
 * The actor `placements` place — one a placement of its model, sharing its pages — takes the slots of
 * `packed` from `at` on: its nodes and its records written there, its placements' shifts and node
 * bases leading to them. Its root nodes are left to who draws it (`rootNodes`).
 */
export function seatActor(packed: PackedDag, at: number, placements: readonly number[]) {
  const slots = packed.slots!,
    root = packed.worldSources[placements[0]] as DagRoot,
    culling = cullingOf(root),
    taken = slotsOf(root)
  if (at + taken > slots.count || nodesOf(root) > taken * slots.nodes)
    throw new Error('SLOT_TOO_SMALL')
  const spans = slotSpans(slots, at, root),
    [nodeBase] = spans.nodes,
    [recordBase] = spans.records,
    [infoBase] = spans.infos
  const { nodes, clusters, coldWords } = packed
  packCullingNodes(
    nodes,
    new Uint32Array(nodes.buffer, nodes.byteOffset, nodes.length),
    culling,
    { nodeBase, pageBase: 0 },
    pagesDisplacementReach(root.pages),
  )
  const { leafOfPage } = linksFor(culling, root.pages.length)
  const into = { clusters, coldWords, coldAt: coldBase(packed.pageCount) }
  packed.shared!.records!.write(recordBase, root.pages, leafOfPage, into)
  for (const w of placements) {
    const links = packed.cutLinks[w],
      { pageBase } = links
    if (root.hlod!.late) Object.assign(links, shapeOf(root))
    packed.recordShift[w] = (recordBase - pageBase) >>> 0
    packed.infoShift[w] = (infoBase - pageBase) >>> 0
    packed.rootBases[w] = nodeBase
  }
  packed.shares[slotShare(slots, at)] = placements[0]
  headSlots(slots, at, root, true)
  slots.takes[at]++
  slots.revision++
}

/** The actor `placements` place leaves its slots, `at` the first, which hold none from now on. */
export function unseatActor(packed: PackedDag, at: number, placements: readonly number[]) {
  const slots = packed.slots!
  for (const w of placements) {
    placeUnseated(packed, w)
    if (packed.worldSources[w].hlod?.late) Object.assign(packed.cutLinks[w], NO_SHAPE)
  }
  packed.shares[slotShare(slots, at)] = -1
  headSlots(slots, at, packed.worldSources[placements[0]] as DagRoot, false)
  slots.revision++
}

/** What an empty slot holds: no page. */
export const NO_PAGES: DagCutLinks = Object.freeze({
  ...{ ...NO_SHAPE, pageBase: 0, pageCount: 0, nodeBase: 0, nodeCount: 0 },
})
