import type { DagCutLinks, DagRoot, PackedDag } from '../types.ts'
import { coldBase } from '../layout.ts'
import { linksFor } from '../../cut/links.ts'
import { pagesDisplacementReach } from '../../../visibility/tessellation/numbers.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import { packCullingNodes } from './packNodes.ts'
import type { createRecordTable } from './packRecords.ts'
import { cullingOf, placeUnseated, type Packing } from './packRoots.ts'

/**
 * THE CHUNK SLOTS OF THE WORLD'S HLOD ACTORS (`../../hlod/worldHlod.ts`): the nodes, the records and
 * the cluster records of an actor — all that weighs of it on the device — lie in a slot only while
 * a loaded cell asks for it, and one cell's actor after another takes the slot
 * (`../runtime/runtimeSeats.ts`).
 *
 * An actor keeps its placement and its packed pages for the packing's life, seated or not: no base
 * moves, no rank changes hands, and a readback that names one of its pages names it whenever it is
 * read. Its shifts (`PackedDag.recordShift`, `infoShift`) and its root node lead to its slot;
 * unseated, it has no root node and its cluster records read none (`UNSEATED`), as a placement
 * whose pages are all missing.
 *
 * A slot holds the actors of its class, a power of two of clusters, at the class's largest
 * clusters and nodes. It is a share of the packing (`PackedDag.shares`), whose first placement is its
 * actor's, -1 while it is empty.
 */

/** The clusters the smallest class holds; each class after it holds twice the one before. */
const SLOT_MIN = 64

/** The clusters every open keeps slots for, whatever the world: past them, a class keeps its part. */
const SLOT_ROOM = 1 << 16

/** The class of an actor of `clusters`: the least that holds them. */
const slotClass = (clusters: number) =>
  SLOT_MIN * 2 ** Math.max(0, Math.ceil(Math.log2(clusters / SLOT_MIN)))

/** The slots a packing keeps of one class: how many, the clusters and the nodes of each. */
export type SlotClass = { clusters: number; nodes: number; count: number }

/** The slots of a packing: the first of their shares, each slot's place in the tables, and a count
 *  that moves with each actor that takes or leaves one. */
export type DagSlots = {
  firstShare: number
  slots: readonly DagSlot[]
  /** Per slot, how many actors took it: another number is another taking of it, the same actor's
   *  come back among them. */
  takes: Uint32Array
  revision: number
}

/** A slot: the clusters and nodes it holds, and where its nodes, its records and its cluster records
 *  start. */
export type DagSlot = {
  clusters: number
  nodes: number
  nodeBase: number
  recordBase: number
  infoBase: number
}

/** The nodes of `root`'s hierarchy. */
const nodesOf = (root: DagRoot) => {
  const { nodes, stride } = cullingOf(root)
  return nodes.length / stride
}

/**
 * The slots a packing keeps for the actors among `roots`, those of the cells `wanted` loaded now:
 * by class, twice what they take, at least the class's part of `room` clusters, never more than the
 * world's own. None where the slots would hold as much as the whole world: it is packed whole.
 */
export function slotRoom(
  roots: readonly DagRoot[],
  wanted: ReadonlySet<number> = new Set(),
  room = SLOT_ROOM,
): SlotClass[] | undefined {
  const classes = new Map<number, SlotClass & { wanted: number }>(),
    seen = new Set<number>()
  let whole = 0
  for (const root of roots) {
    if (!root.hlod || seen.has(root.hlod.cell)) continue
    seen.add(root.hlod.cell)
    const clusters = root.pages.length,
      held = entryOf(classes, slotClass(clusters), () => ({
        ...{ clusters: 0, nodes: 0, count: 0, wanted: 0 },
      }))
    held.clusters = Math.max(held.clusters, clusters)
    held.nodes = Math.max(held.nodes, nodesOf(root))
    held.count++
    if (wanted.has(root.hlod.cell)) held.wanted++
    whole += clusters
  }
  let kept = 0
  const slots = [...classes.values()]
    .sort((a, b) => a.clusters - b.clusters)
    .map(({ clusters, nodes, count, wanted: taken }) => {
      const part = Math.max(2 * taken, ceilDiv(count * Math.min(room, whole), Math.max(1, whole)))
      kept += clusters * Math.min(count, part)
      return { clusters, nodes, count: Math.min(count, part) }
    })
  return kept < whole ? slots : undefined
}

/** The nodes `slots` hold, all of them. */
export const slotNodes = (slots: readonly SlotClass[]) =>
  slots.reduce((sum, { nodes, count }) => sum + nodes * count, 0)

/** The slots `classes` keep, laid in `p` behind what it holds, each a share of its own, empty. */
export function reserveSlots(
  p: Packing,
  records: ReturnType<typeof createRecordTable>,
  classes: readonly SlotClass[],
): DagSlots {
  const firstShare = p.shares.length,
    slots: DagSlot[] = []
  for (const { clusters, nodes, count } of classes)
    for (let k = 0; k < count; k++) {
      slots.push({
        ...{ clusters, nodes, nodeBase: p.live.nodes },
        ...{ recordBase: records.reserve(clusters), infoBase: p.live.infos },
      })
      p.shares.push(-1)
      p.live.nodes += nodes
      p.live.infos += clusters
    }
  return { firstShare, slots, takes: new Uint32Array(slots.length), revision: 0 }
}

/** Whether actor `root` fits slot `slot`. */
export const fitsSlot = (slot: DagSlot, root: DagRoot) =>
  root.pages.length <= slot.clusters && nodesOf(root) <= slot.nodes

/**
 * The actor `placements` place — one a placement of its model, sharing its pages — takes slot `at` of
 * `packed`: its nodes and its records written there, its placements' shifts and node bases leading
 * to them. Its root nodes are left to who draws it (`rootNodes`).
 */
export function seatActor(packed: PackedDag, at: number, placements: readonly number[]) {
  const { slots, firstShare } = packed.slots!,
    slot = slots[at],
    root = packed.worldSources[placements[0]] as DagRoot,
    culling = cullingOf(root)
  if (!fitsSlot(slot, root)) throw new Error('SLOT_TOO_SMALL')
  const { nodes, clusters, coldWords } = packed
  packCullingNodes(
    nodes,
    new Uint32Array(nodes.buffer, nodes.byteOffset, nodes.length),
    culling,
    { nodeBase: slot.nodeBase, pageBase: 0 },
    pagesDisplacementReach(root.pages),
  )
  const { leafOfPage } = linksFor(culling, root.pages.length)
  const into = { clusters, coldWords, coldAt: coldBase(packed.pageCount) }
  packed.shared!.records!.write(slot.recordBase, root.pages, leafOfPage, into)
  for (const w of placements) {
    const { pageBase } = packed.cutLinks[w]
    packed.recordShift[w] = (slot.recordBase - pageBase) >>> 0
    packed.infoShift[w] = (slot.infoBase - pageBase) >>> 0
    packed.rootBases[w] = slot.nodeBase
  }
  packed.shares[firstShare + at] = placements[0]
  packed.slots!.takes[at]++
  packed.slots!.revision++
}

/** The actor `placements` place leaves slot `at`, which holds none from now on. */
export function unseatActor(packed: PackedDag, at: number, placements: readonly number[]) {
  for (const w of placements) placeUnseated(packed, w)
  packed.shares[packed.slots!.firstShare + at] = -1
  packed.slots!.revision++
}

/** What an empty slot holds: no page. */
export const NO_PAGES: DagCutLinks = Object.freeze({
  ...{ structure: undefined, links: linksFor({ nodes: new Float64Array(0), stride: 1 }, 0) },
  ...{ depth: new Uint8Array(0), pageBase: 0, pageCount: 0, nodeBase: 0, nodeCount: 0 },
})
