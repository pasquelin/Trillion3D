import type { DagCutLinks, DagRoot, PackedDag } from '../types.ts'
import { coldBase } from '../layout.ts'
import { linksFor } from '../../cut/links.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { packCullingNodes } from './packNodes.ts'
import type { createRecordTable } from './packRecords.ts'
import { cullingOf, placeUnseated, type Packing } from './packRoots.ts'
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

/** The clusters a slot holds. @internal Read by the tests of the slots. */
export const SLOT_CLUSTERS = 64

/** The slots a packing keeps: how many, and the nodes of each. */
export type SlotRoom = { count: number; nodes: number }

/** The slots of a packing, laid end to end: their first share, how many, the nodes of each, and
 *  where the first's nodes, records and cluster records start. */
export type DagSlots = SlotRoom & {
  firstShare: number
  nodeBase: number
  recordBase: number
  infoBase: number
  /** Per slot, the first of the actor's that sits in it: its own rank while none does. */
  heads: Int32Array
  /** Per slot, how many actors took it as their first: another number is another taking of it, the
   *  same actor's come back among them. */
  takes: Uint32Array
  /** Moves with each actor that takes slots or leaves them. */
  revision: number
}

/** The nodes of `root`'s hierarchy. */
const nodesOf = (root: DagRoot) => {
  const { nodes, stride } = cullingOf(root)
  return nodes.length / stride
}

/** The slots actor `root` takes in a row: those its clusters fill, one at least. */
export const slotsOf = (root: Pick<DagRoot, 'pages'>) =>
  Math.max(1, ceilDiv(root.pages.length, SLOT_CLUSTERS))

/** Whether `root` takes slots, where a packing keeps some: an HLOD actor of `chain` a cell above
 *  holds — not one always loaded. */
export const slotted = (root: DagRoot, { parent }: Pick<WorldChain, 'parent'>) =>
  !!root.hlod && parent[root.hlod.cell] >= 0

/** What a packing's slots are counted for: the cells `wanted` loaded now, the clusters `room` keeps
 *  at least, and whether it holds as much again as they take (`ahead`), or that alone. */
type SlotNeed = { wanted: ReadonlySet<number>; room: number; ahead: boolean }

/**
 * The slots a packing keeps for the actors among `roots`: twice what those of the cells wanted take,
 * at least `room`, never more than the world's own nor less than its largest actor. None where they
 * would hold as much as the whole world: it is packed whole. Without `ahead`, what the cells wanted
 * take alone, where some are.
 */
export function slotRoom(
  roots: readonly DagRoot[],
  chain: Pick<WorldChain, 'parent'>,
  { wanted, room, ahead }: SlotNeed,
): SlotRoom | undefined {
  const seen = new Set<number>()
  let [whole, total, asked, largest, nodes] = [0, 0, 0, 1, 0]
  for (const root of roots) {
    if (!slotted(root, chain) || seen.has(root.hlod!.cell)) continue
    seen.add(root.hlod!.cell)
    const slots = slotsOf(root)
    whole += root.pages.length
    total += slots
    largest = Math.max(largest, slots)
    nodes = Math.max(nodes, ceilDiv(nodesOf(root), slots))
    if (wanted.has(root.hlod!.cell)) asked += slots
  }
  const least = ahead || !asked ? ceilDiv(room, SLOT_CLUSTERS) : 0
  const count = Math.min(total, Math.max(ahead ? 2 * asked : asked, least, largest))
  return count * SLOT_CLUSTERS < whole ? { count, nodes } : undefined
}

/** The slots of `room`, laid in `p` behind what it holds, each a share of its own, empty. */
export function reserveSlots(
  p: Packing,
  records: ReturnType<typeof createRecordTable>,
  { count, nodes }: SlotRoom,
): DagSlots {
  const slots = {
    ...{ count, nodes, firstShare: p.shares.length, nodeBase: p.live.nodes },
    ...{ recordBase: records.reserve(count * SLOT_CLUSTERS), infoBase: p.live.infos },
    ...{ heads: Int32Array.from({ length: count }, (_, at) => at), takes: new Uint32Array(count) },
    revision: 0,
  }
  for (let k = 0; k < count; k++) p.shares.push(-1)
  p.live.nodes += count * nodes
  p.live.infos += count * SLOT_CLUSTERS
  return slots
}

/** Slot `at`'s first cluster record. */
export const slotInfoBase = ({ infoBase }: DagSlots, at: number) => infoBase + at * SLOT_CLUSTERS

/** The nodes, the records and the cluster records of actor `root`'s slots from `at` on. */
export function slotSpans(slots: DagSlots, at: number, root: DagRoot) {
  const taken = slotsOf(root),
    span = (base: number, each: number): [number, number] => [
      base + at * each,
      base + (at + taken) * each,
    ]
  return {
    nodes: span(slots.nodeBase, slots.nodes),
    records: span(slots.recordBase, SLOT_CLUSTERS),
    infos: span(slots.infoBase, SLOT_CLUSTERS),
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
    const { pageBase } = packed.cutLinks[w]
    packed.recordShift[w] = (recordBase - pageBase) >>> 0
    packed.infoShift[w] = (infoBase - pageBase) >>> 0
    packed.rootBases[w] = nodeBase
  }
  packed.shares[slots.firstShare + at] = placements[0]
  headSlots(slots, at, root, true)
  slots.takes[at]++
  slots.revision++
}

/** The actor `placements` place leaves its slots, `at` the first, which hold none from now on. */
export function unseatActor(packed: PackedDag, at: number, placements: readonly number[]) {
  const slots = packed.slots!
  for (const w of placements) placeUnseated(packed, w)
  packed.shares[slots.firstShare + at] = -1
  headSlots(slots, at, packed.worldSources[placements[0]] as DagRoot, false)
  slots.revision++
}

/** What an empty slot holds: no page. */
export const NO_PAGES: DagCutLinks = Object.freeze({
  ...{ structure: undefined, links: linksFor({ nodes: new Float64Array(0), stride: 1 }, 0) },
  ...{ depth: new Uint8Array(0), pageBase: 0, pageCount: 0, nodeBase: 0, nodeCount: 0 },
})
