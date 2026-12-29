import type { PageRec } from '../selection/types.ts'
import { postPackedBases, rootOfPacked, type PlacementIndex } from '../selection/placements.ts'
import { hasPage, pageAddress } from './page/pageSlots.ts'
import type { PageList } from '../selection/catalogue.ts'
import { appendTo, countBy } from '../../../../math/src/sequence/counts.ts'

type Root = {
  readonly pages: readonly PageRec[]
  readonly culling?: { readonly nodes: ArrayLike<number> }
}
/** One page of a primitive: the root ranks of the primitive's placements, shared by all its pages,
 *  and the page's offset in each of them. */
type PrimitivePage = { readonly placements: number[]; readonly offset: number }

/**
 * The packed ranks of each pool address, stored per PRIMITIVE page: one entry per page of
 * a primitive, whatever the number of its placements, and each rank derived from a placement's
 * packed base plus the page's offset: an instance stores nothing per page, its clusters being its
 * primitive's page range read from the instance's base.
 */
export type PackedInstances = ReturnType<typeof createPackedInstances>

/** What the index keeps: the entries of each address, the placements of each primitive, and the
 *  counts. */
interface InstanceIndex {
  byAddress: Map<string, PrimitivePage[]>
  /** One list of placements for each hierarchy the primitive's pages are placed under: each has
   *  cluster records of its own (`../dag/pack/packRoots.ts`, `shareOf`). */
  placementsOf: Map<readonly PageRec[], number[][]>
  /** How many packed ranks each address holds: the rows its pool slot feeds. */
  counts: Map<string, number>
  indexed: number
  entries: number
  copiesMax: number
}

/** The pages of a primitive that `placements` place, indexed: a record without a page feeds no row. */
function indexPages(ix: InstanceIndex, pages: readonly PageRec[], placements: number[]) {
  for (let offset = 0; offset < pages.length; offset++) {
    if (!hasPage(pages[offset])) continue
    appendTo(ix.byAddress, pageAddress(pages[offset]), { placements, offset })
    ix.entries++
  }
}

/** Each page of `pages` counted `by` packed ranks more. */
function countPages(ix: InstanceIndex, pages: readonly PageRec[], by: number) {
  for (const page of pages) {
    if (!hasPage(page)) continue
    const address = pageAddress(page)
    ix.copiesMax = Math.max(ix.copiesMax, countBy(ix.counts, address, by))
  }
}

/** The primitive of pages `was` reads `now`: the pages it had leave the index, those it has join it. */
function replacePages(ix: InstanceIndex, was: readonly PageRec[], now: readonly PageRec[]) {
  const groups = ix.placementsOf.get(was)
  if (!groups) return
  const count = groups.reduce((sum, { length }) => sum + length, 0)
  countPages(ix, was, -count)
  for (const page of was) {
    if (!hasPage(page)) continue
    const address = pageAddress(page),
      stay = ix.byAddress.get(address)?.filter((entry) => !groups.includes(entry.placements)) ?? []
    // An address several of its pages share left whole at the first of them.
    if (stay.length) ix.byAddress.set(address, stay)
    else ix.byAddress.delete(address)
    ix.entries -= groups.length
  }
  ix.placementsOf.delete(was)
  ix.placementsOf.set(now, groups)
  for (const placements of groups) indexPages(ix, now, placements)
  countPages(ix, now, count)
}

/** The placements of root `rank`'s primitive under the same hierarchy as it, itself among them; none
 *  before it is indexed. */
function placementsWith(ix: InstanceIndex, roots: readonly Root[], rank: number) {
  const { pages, culling } = roots[rank],
    groups = ix.placementsOf.get(pages)
  return groups?.find(([first]) => roots[first].culling?.nodes === culling?.nodes)
}

/** Root `rank` joins its primitive's placements, the primitive's pages indexed at its first. */
function indexRoot(ix: InstanceIndex, roots: readonly Root[], rank: number) {
  const { pages } = roots[rank]
  let placements = placementsWith(ix, roots, rank)
  if (!placements) {
    appendTo(ix.placementsOf, pages, (placements = []))
    indexPages(ix, pages, placements)
  }
  placements.push(rank)
  return pages
}

/** Indexes the roots ranked from the last call on: those a growth appended. Each primitive
 *  that took placements counts each of its pages once, by those placements (#1235). */
function addRoots(ix: InstanceIndex, roots: readonly Root[]) {
  const grown = new Map<readonly PageRec[], number>()
  for (; ix.indexed < roots.length; ix.indexed++) {
    const pages = indexRoot(ix, roots, ix.indexed)
    countBy(grown, pages, 1)
  }
  for (const [pages, by] of grown) countPages(ix, pages, by)
}

/** The ranks a packed page takes in the placements that share its cluster record. */
function placedTogether(ix: InstanceIndex, roots: readonly Root[], placement: PlacementIndex) {
  /** Those placements, and the page's offset in each. */
  const sharing = (page: number) => {
    const rank = rootOfPacked(placement, page),
      placements = rank < 0 ? undefined : placementsWith(ix, roots, rank)
    return placements && { placements, offset: page - placement.baseOfRoot[rank] }
  }
  return {
    /** The rank that names packed page `page` for every placement of its primitive: the least of
     *  them, which `eachPrimitive` hands; `page` itself where no root indexed holds it. */
    own(page: number) {
      const held = sharing(page)
      return held ? placement.baseOfRoot[held.placements[0]] + held.offset : page
    },
    /** Hands `visit` the rank of packed page `page` in each placement of its primitive, in
     *  increasing order, till one answers true; how many placements there are. */
    placed(page: number, visit?: (packed: number) => unknown) {
      const held = sharing(page)
      if (!held) return (visit?.(page), 1)
      if (visit)
        for (const root of held.placements)
          if (visit(placement.baseOfRoot[root] + held.offset) === true) break
      return held.placements.length
    },
  }
}

export function createPackedInstances(roots: readonly Root[], placement: PlacementIndex) {
  const ix: InstanceIndex = {
    byAddress: new Map<string, PrimitivePage[]>(),
    placementsOf: new Map<readonly PageRec[], number[][]>(),
    counts: new Map<string, number>(),
    indexed: 0,
    entries: 0,
    copiesMax: 1,
  }
  const { byAddress } = ix
  const instances = {
    /** The most packed ranks one address holds, 1 at least: what the page table sizes by. */
    get copiesMax() {
      return ix.copiesMax
    },
    add: () => addRoots(ix, roots),
    /** Every root indexed again, from the first: their ranks renumbered by a compaction
     *  (`../../placement/ranks/compactSession.ts`), the roots let go out of the list. */
    rebuild() {
      byAddress.clear()
      ix.placementsOf.clear()
      ix.counts.clear()
      ix.indexed = ix.entries = 0
      ix.copiesMax = 1
      addRoots(ix, roots)
    },
    /** The placements of the primitive of pages `was` read `now` in their place, as many
     *  (`../../frame/prepare/lateActors.ts`). */
    replace: (was: readonly PageRec[], now: readonly PageRec[]) => replacePages(ix, was, now),
    /** Hands `visit` the least packed rank of each primitive page at `address`: one call a
     *  primitive, whatever its placements — what a table kept per primitive follows. */
    eachPrimitive(address: string, visit: (packed: number) => void) {
      for (const { placements, offset } of byAddress.get(address) ?? [])
        visit(placement.baseOfRoot[placements[0]] + offset)
    },
    ...placedTogether(ix, roots, placement),
    /** The least packed rank at `address`, the one that names it: the address's first entry's
     *  first placement. Entries follow the root order their primitive first appears in, roots are
     *  only appended, and packed bases grow with the root rank (`postPackedBases`), so no later
     *  entry or placement ranks lower. */
    first(address: string) {
      const page = byAddress.get(address)?.[0]
      return page && placement.baseOfRoot[page.placements[0]] + page.offset
    },
    /** Entries stored: one per primitive page, never one per packed rank. */
    get size() {
      return ix.entries
    },
  }
  instances.add()
  return instances
}

/** The instances of a flat list of pages, each its own rank: one root holds them all. A layout
 *  hands its own instead (`createWebgpuPagesLayout`): this is a table built without one. */
export function flatInstances(list: PageList) {
  const pages =
    'recordOf' in list ? Array.from({ length: list.length }, (_, i) => list.recordOf(i)!) : list
  const roots = [{ pages }]
  return createPackedInstances(roots, postPackedBases(roots))
}
