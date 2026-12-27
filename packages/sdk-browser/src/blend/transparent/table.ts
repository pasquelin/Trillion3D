import { hierarchyOf } from '../../geometry/selection/actorShape.ts'
import { alignUp, workgroupCount } from '../../../../math/src/scalar/integers.ts'
import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'

import type { BlendGpuItem } from '../state.ts'
import { levelDiagnostic } from '../../visibility/pageInfo.ts'
import { readsVolume } from '../../materials/surface/blendLightSource.ts'
import { createPageCatalogue, type PageList } from '../../geometry/selection/catalogue.ts'
import { createSparseInts } from '../../geometry/cut/sparseInts.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { appendTo, entryOf } from '../../../../math/src/sequence/counts.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'
import {
  CULL_CHILD_COUNT,
  CULL_FIRST_CHILD,
  CULL_FIRST_PAGE,
  CULL_PAGE_COUNT,
} from '../../geometry/dag/types.ts'

/** Entries one counting group of the compaction covers, a lane each of one workgroup. Item ranges
 *  are aligned on it, so a group never spans two items and the per-item prefix is a walk over whole
 *  groups. */
export const TRANSPARENT_GROUP = WORKGROUP_THREADS

export type TransparentTable = ReturnType<typeof transparentTable>

/** The draw rank of a transparent cluster: the rank its source recorded, the catalogue rank else. */
const drawRank = (rec: PageRec) => rec.sourceOrder ?? rec.id

/**
 * The order the cluster cut visits a primitive's pages in, whatever it ends up keeping.
 *
 * Several clusters of one primitive share a source rank — a coarse cluster inherits the earliest
 * source triangle of the group it replaces — so the rank alone does not order them. What separated
 * them was the order the cut emitted them in, and that order is the culling walk's: a stack, so the
 * children of a node are visited last-pushed-first, and a leaf's pages in their own order. The walk
 * is a property of the tree, not of the camera, and the pages any image keeps are a subsequence of
 * it — which is exactly what a stable sort by rank needs to reproduce the draw order it had.
 */
function visitOrder(root: ClusterRoot<PageRec>) {
  const order = new Int32Array(root.pages.length).fill(root.pages.length)
  const culling = hierarchyOf(root)
  if (!culling) {
    for (let i = 0; i < order.length; i++) order[i] = i
    return order
  }
  const { nodes, stride } = culling
  const stack = [0]
  let rank = 0
  while (stack.length) {
    const base = stack.pop()! * stride,
      children = nodes[base + CULL_CHILD_COUNT]
    if (children > 0) {
      const first = nodes[base + CULL_FIRST_CHILD]
      for (let child = 0; child < children; child++) stack.push(first + child)
      continue
    }
    const firstPage = nodes[base + CULL_FIRST_PAGE]
    for (let i = 0; i < nodes[base + CULL_PAGE_COUNT]; i++) order[firstPage + i] = rank++
  }
  return order
}

/** A blended root and the packed rank of its first page. */
type Ranked = { base: number; root: ClusterRoot<PageRec> }

/** Per page list, what each surface draws of it (`surfaceOrder`): sorted once, however many times
 *  the table is laid. */
const orders = new WeakMap<readonly PageRec[], Map<unknown, readonly number[]>>()

/** The packed ranks of the pages `root` draws in `surface`, in draw order. */
function rootOrder({ base, root }: Ranked, surface: unknown) {
  const known = entryOf(orders, root.pages, () => new Map<unknown, readonly number[]>()),
    order = entryOf(known, root.mixed ? surface : undefined, () => surfaceOrder(root, surface))
  return order.map((index) => base + index)
}

/** The pages `root` draws in `surface` — a blended root's all, a mixed root's blended ones wearing
 *  it —, in draw order: source rank first, the cut's own walk to separate the clusters that share
 *  one. */
function surfaceOrder(root: ClusterRoot<PageRec>, surface: unknown): readonly number[] {
  const { pages, mixed } = root
  const local = pages.flatMap((page, index) =>
    !mixed || (page.transparent && page.material === surface) ? [index] : [],
  )
  const visited = visitOrder(root)
  return local.sort((a, b) => drawRank(pages[a]) - drawRank(pages[b]) || visited[a] - visited[b])
}

/** The blended roots of one world, by the surface their pages wear: a root that mixes none under
 *  every one (`undefined`), so an item meets the roots it draws alone. */
function rootsBySurface(ranked: readonly Ranked[]) {
  const worn = new Map<unknown, Ranked[]>()
  for (const one of ranked) {
    const { pages, mixed } = one.root
    const surfaces = mixed
      ? new Set(pages.flatMap((page) => (page.transparent ? [page.material] : [])))
      : [undefined]
    for (const surface of surfaces) appendTo(worn, surface, one)
  }
  return worn
}

/** Each paged item's catalogue ranks in draw order, and the entries they take once each item's is
 *  aligned on `TRANSPARENT_GROUP`: the roots of its world one after the other — a world's actors by
 *  their cell — each in its own order. `roots` are ranked from packed rank `base` on. */
function itemOrders(
  roots: ReadonlyArray<ClusterRoot<PageRec>>,
  paged: readonly BlendGpuItem[],
  base: number,
) {
  /** The blended roots of each world: a paged item and the roots of its placement read one. */
  const rootsOf = new Map<object, Ranked[]>(),
    wornOf = new Map<object, ReturnType<typeof rootsBySurface>>()
  for (const root of roots) {
    if (rootBlends(root)) appendTo(rootsOf, root.world, { base, root })
    base += root.pages.length
  }
  const orders: number[][] = []
  let length = 0
  for (const { matrix, surface } of paged) {
    const worn = entryOf(wornOf, matrix, () => rootsBySurface(rootsOf.get(matrix) ?? []))
    const order = (worn.get(surface) ?? worn.get(undefined) ?? []).flatMap((one) =>
      rootOrder(one, surface),
    )
    orders.push(order)
    length += alignUp(order.length, TRANSPARENT_GROUP)
  }
  return { orders, length }
}

/**
 * The static draw order of every transparent cluster, item by item.
 *
 * A transparent primitive draws its clusters in the order its source recorded — `sourceOrder`, the
 * rank the compiler wrote on each page — and that order is a property of the scene, not of the
 * image: the set selected changes every frame, the order it must be drawn in never does. So the
 * whole catalogue is sorted once here, and what an image adds is only *which* of those entries it
 * keeps. A compaction that preserves the order of its input therefore preserves the draw order
 * exactly, with no sort and no CPU list per image.
 *
 * Each item owns a range aligned on `TRANSPARENT_GROUP`, and its instance list is written in place
 * inside that range, so an item's base is known before the image starts and never moves.
 *
 * The table is the open's order of the items it holds, and `append` is the same function run on the
 * items a session brings later: their ranges follow the held ones, so a table appended to is the
 * table an open of all of them makes. A table full doubles; the rows it holds stay where they are.
 */
export function createTransparentTable(
  roots: ReadonlyArray<ClusterRoot<PageRec>>,
  packedPages: PageList,
  items: readonly BlendGpuItem[],
) {
  const table = transparentTable(createPageCatalogue(packedPages).recordOf)
  table.append(roots, 0, items)
  return table
}

/** An empty table over the catalogue `recordOf` reads. */
function transparentTable(recordOf: (packed: number) => PageRec | undefined) {
  // Each blended instance's entry, plus one: held for them alone, never one word a page.
  const entryPlus = createSparseInts()
  const table = {
    entries: new Uint32Array(0),
    /** Words of the resident page, then the index words it holds: what one instance draws. */
    spans: new Uint32Array(0),
    pageOfEntry: new Int32Array(0),
    itemRanges: new Uint32Array(2),
    /** The entry packed page `page` draws from, -1 when it is no blended instance. */
    entryOf: (page: number) => entryPlus.get(page) - 1,
    /** Whether entry `entry` draws a cluster of the finest level (level 0; a coarse cluster of a root is not): what a draw of the whole object from another place keeps. */
    isFinest: (entry: number) => {
      const record = recordOf(table.pageOfEntry[entry]!)
      return !!record && levelDiagnostic(record) === 0
    },
    /** Items the table describes, in the order the transparent pass draws them. */
    pagedItems: [] as BlendGpuItem[],
    /** Items of `pagedItems` lit from the translucent light volume (`readsVolume`), but those a
     *  class move retired, which it counts out and in again (`classMoveParked.ts`): the frame asks
     *  it in O(1). */
    volumeReaders: 0,
    /** Entries in use, including alignment padding. */
    length: 0,
    capacity: 0,
    groupCount: 0,
    /** Vertices one instance draws: the longest index run any transparent cluster holds. */
    maxVertexWords: 0,
    /**
     * `items` join the table behind those it holds, their pages ranked from packed rank `base` on
     * in `roots`: O(entries added), and the rows of a table that fills are copied once into one
     * twice as long.
     */
    append(
      roots: ReadonlyArray<ClusterRoot<PageRec>>,
      base: number,
      items: readonly BlendGpuItem[],
    ): void {
      appendItems(table, recordOf, entryPlus, roots, base, items)
    },
    /** The items it holds, in their order, over the pages `roots` have now — an HLOD actor's came
     *  with its cell's records, or went with them —: the table an open of them makes. */
    lay(roots: ReadonlyArray<ClusterRoot<PageRec>>): void {
      const items = table.pagedItems.splice(0)
      clearEntries(table, 0, table.length)
      entryPlus.clear()
      table.length = table.volumeReaders = 0
      appendItems(table, recordOf, entryPlus, roots, 0, items)
      for (const item of items) if (item.retired && readsVolume(item)) table.volumeReaders--
    },
    /** The items `items` keeps (`../../placement/ranks/rankMap.ts`), their pages at the packed
     *  ranks `packed` gives them: the table an open of them makes, made in place
     *  (`renumberTable`). */
    renumber(items: Renumbering, packed: Renumbering) {
      renumberTable(table, entryPlus, items, packed)
    },
  }
  return table
}

/** Entries `[from, to)` of `table` named no cluster: never selected, never drawn. */
function clearEntries(table: TransparentTable, from: number, to: number) {
  table.entries.fill(NO_INDEX, from, to)
  table.pageOfEntry.fill(-1, from, to)
  table.spans.fill(0, from * 4, to * 4)
}

/**
 * `table` at a compaction of the session's ranks, between two images (`renumber`): each item `items`
 * keeps takes the first ranks in its order, its entries moved down to the end of those before it in
 * their draw order, its range aligned as an open aligns it (`appendItems`), each entry naming its
 * page at its new packed rank — one `packed` lets go names none —, its span with it: the page it
 * draws stays where the pool holds it. The entries past them name none again, the readers of the
 * translucent light volume are counted again (`volumeReaders`). O(entries), once a compaction.
 */
function renumberTable(
  table: TransparentTable,
  entryPlus: ReturnType<typeof createSparseInts>,
  items: Renumbering,
  packed: Renumbering,
) {
  const { pagedItems, itemRanges, entries, pageOfEntry, spans } = table,
    length = table.length
  let at = 0,
    kept = 0
  entryPlus.clear()
  table.volumeReaders = 0
  for (let old = 0; old < pagedItems.length; old++) {
    if (items.of(old) < 0) continue
    const from = itemRanges[old * 2],
      count = itemRanges[old * 2 + 1],
      item = pagedItems[old]
    pageOfEntry.copyWithin(at, from, from + count)
    spans.copyWithin(at * 4, from * 4, (from + count) * 4)
    for (let entry = at; entry < at + count; entry++) {
      const page = packed.of(pageOfEntry[entry])
      if (page < 0) clearEntries(table, entry, entry + 1)
      else entryPlus.set((entries[entry] = pageOfEntry[entry] = page), entry + 1)
    }
    clearEntries(table, at + count, at + alignUp(count, TRANSPARENT_GROUP))
    itemRanges[kept * 2] = at
    itemRanges[kept * 2 + 1] = count
    item.pagedIndex = kept
    pagedItems[kept++] = item
    if (readsVolume(item) && !item.retired) table.volumeReaders++
    at += alignUp(count, TRANSPARENT_GROUP)
  }
  clearEntries(table, at, length)
  pagedItems.length = kept
  table.length = at
}

/** `items` written into `table` behind those it holds (`append`), their pages ranked from packed
 *  rank `base` on in `roots`: each item's range and paged rank, each entry's page, its entry plus
 *  one in `entryPlus`, and the longest index run a page of the catalogue `recordOf` reads holds. */
function appendItems(
  table: TransparentTable,
  recordOf: (packed: number) => PageRec | undefined,
  entryPlus: ReturnType<typeof createSparseInts>,
  roots: ReadonlyArray<ClusterRoot<PageRec>>,
  base: number,
  items: readonly BlendGpuItem[],
) {
  const { orders, length } = itemOrders(roots, items, base)
  growEntries(table, table.length + length)
  growItems(table, table.pagedItems.length + items.length)
  let at = table.length
  for (let item = 0; item < items.length; item++) {
    const order = orders[item],
      rank = table.pagedItems.length
    items[item].pagedIndex = rank
    table.pagedItems.push(items[item])
    if (readsVolume(items[item])) table.volumeReaders++
    table.itemRanges[rank * 2] = at
    table.itemRanges[rank * 2 + 1] = order.length
    for (let i = 0; i < order.length; i++) {
      const pageIndex = order[i],
        entry = at + i,
        words = recordOf(pageIndex)!.triangles * 3
      table.entries[entry] = pageIndex
      table.pageOfEntry[entry] = pageIndex
      entryPlus.set(pageIndex, entry + 1)
      if (words > table.maxVertexWords) table.maxVertexWords = words
    }
    at += alignUp(order.length, TRANSPARENT_GROUP)
  }
  table.length = at
}

/** The entries of `table` made room for `needed` of them, a group at least, by the one growth rule
 *  of a table (`resized`): the spans and pages beside them at the entries' new capacity. */
function growEntries(table: TransparentTable, needed: number) {
  if (table.capacity && needed <= table.capacity) return
  // Padding entries name no cluster: never selected, never drawn.
  const entries = resized(table.entries, Math.max(TRANSPARENT_GROUP, needed), NO_INDEX),
    capacity = entries.length
  table.entries = entries
  table.spans = resized(table.spans, capacity * 4)
  table.pageOfEntry = resized(table.pageOfEntry, capacity, -1)
  table.capacity = capacity
  table.groupCount = workgroupCount(capacity, TRANSPARENT_GROUP)
}

/** The item ranges of `table` made room for `needed` items (`resized`). */
function growItems(table: TransparentTable, needed: number) {
  table.itemRanges = resized(table.itemRanges, needed * 2)
}
