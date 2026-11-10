import type { PageRec, ClusterRoot, ClusterStructureIndex } from '../selection/types.ts'
import { rootOfPacked, type PlacementIndex } from '../selection/placements.ts'
import { createSparseInts } from '../cut/sparseInts.ts'
import { hasPage } from '../rows/page/pageSlots.ts'
import type { PageUnits } from './pageUnits.ts'

/** A readback's requests, or a part of them: pages, the pages each names, priorities beside. */
export type RequestList = {
  pages: ArrayLike<number>
  counts: ArrayLike<number>
  priorities: ArrayLike<number>
}

/** What the reach of the requests reads: the placements' structures, the catalogue's streaming
 *  pages, and the lifts' edges. */
export type ReachOptions = {
  roots: readonly ClusterRoot<PageRec>[]
  placement: PlacementIndex
  /** A record's first packed rank, where its primitive's structure is found
   *  (`../selection/pageParents.ts`); -1 for one no placement holds. */
  rankOf: (rec: PageRec) => number
  recordOf: (packed: number) => PageRec | undefined
  keyOf: (rec: PageRec) => number
  units: Pick<PageUnits, 'of' | 'keys' | 'records'>
  parents: (unit: number) => readonly number[]
  covers: (key: number) => boolean
}

/** A key's marks: its record is reached (`RECORD`), its record heads a group walked down
 *  (`GROUP`). */
const RECORD = 1,
  GROUP = 2

type Reach = {
  o: ReachOptions
  /** The streaming pages whose priority the update ranks by: missing, or lifting one that is. */
  ranked: ReturnType<typeof createSparseInts>
  marks: ReturnType<typeof createSparseInts>
  /** The requests that reach a ranked streaming page, a list per readback. */
  lists: { pages: number[]; counts: number[]; priorities: number[] }[]
  requests: number
}

/** Whether the lifts go from a streaming page to `parent`: not the cover's, one with a page. */
export const liftsTo = (o: Pick<ReachOptions, 'units' | 'covers'>, parent: number) =>
  !o.covers(o.units.keys(parent)[0]) && o.units.records(parent).some(hasPage)

/** The requested streaming pages `units` whose priority the starts read: each `missing` one, and
 *  each that a lift reaches one of from (`./pageRequests.ts`): its priority lifts theirs. */
function markRanked(
  r: Reach,
  units: ArrayLike<number>,
  count: number,
  missing: (unit: number) => boolean,
) {
  const { o, ranked } = r
  ranked.clear()
  for (let at = 0; at < count; at++) if (missing(units[at])) ranked.set(units[at], 1)
  if (!ranked.size) return false
  // Up to a fixed point: a streaming page joins once a parent it lifts is ranked.
  for (let moved = true; moved;) {
    moved = false
    for (let at = 0; at < count; at++) {
      const unit = units[at]
      if (ranked.get(unit)) continue
      for (const parent of o.parents(unit))
        if (ranked.get(parent) && liftsTo(o, parent)) {
          ranked.set(unit, 1)
          moved = true
          break
        }
    }
  }
  return true
}

/** Group `g` of `structure`, whose pages `pages` hold, walked down: its members' records reached,
 *  and each group that output one of them, in turn — every group whose closure holds `g`
 *  (`../cut/groupClosure.ts`, `reach`). */
function markDown(
  r: Reach,
  structure: ClusterStructureIndex,
  pages: readonly PageRec[],
  g: number,
) {
  const { children, childOffsets, sources } = structure,
    first = r.o.keyOf(pages[children[childOffsets[g]]])
  if (r.marks.get(first) & GROUP) return
  r.marks.set(first, r.marks.get(first) | GROUP)
  for (let i = childOffsets[g]; i < childOffsets[g + 1]; i++) {
    const key = r.o.keyOf(pages[children[i]])
    r.marks.set(key, r.marks.get(key) | RECORD)
  }
  for (let i = childOffsets[g]; i < childOffsets[g + 1]; i++) {
    const source = sources[children[i]]
    if (source >= 0) markDown(r, structure, pages, source)
  }
}

/** Record `rec`, of a ranked streaming page, reached: by a request of its own, and by every request
 *  whose closure holds it — its group's, or for a page no group replaces, the group that output it. */
function markRecord(r: Reach, rec: PageRec) {
  const { o } = r,
    key = o.keyOf(rec)
  r.marks.set(key, r.marks.get(key) | RECORD)
  const rank = o.rankOf(rec),
    root = rank < 0 ? -1 : rootOfPacked(o.placement, rank),
    placed = root < 0 ? undefined : o.roots[root],
    structure = placed?.structure
  if (!placed || !structure) return
  const page = rank - (o.placement.baseOfRoot[root] ?? 0),
    owner = structure.owners[page],
    group = owner >= 0 ? owner : structure.sources[page]
  if (group >= 0) markDown(r, structure, placed.pages, group)
}

/** Whether a request of `list`, at `at`, names a reached record. Its pages are the clusters of one
 *  group (`../dag/request/request.ts`): its first answers for them all, marked with its group; only
 *  pages no group replaces — roots — are each their own. */
function reaches(r: Reach, list: RequestList, at: number) {
  const named = Math.max(1, list.counts[at] | 0)
  for (let p = 0; p < named; p++) {
    const rec = r.o.recordOf(list.pages[at] + p)
    if (!rec) continue
    if (r.marks.get(r.o.keyOf(rec)) & RECORD) return true
    if ((rec.group ?? -1) >= 0) return false
  }
  return false
}

/**
 * THE REQUESTS AN UPDATE RANKS BY (#1563): the starts read the priority of the streaming pages
 * neither started nor resident alone (`./queueStarts.ts`, `highest`), and such a page's priority is
 * the highest any request reaching it gives, through its group closure or a lift
 * (`./pageRequests.ts`). So the streaming pages ranked are the missing ones and those that lift one
 * of them; their records are reached, and walked down the groups — each group whose closure holds
 * one, through the group that output each member (`sources`) —; a request naming a reached record
 * is one whose walk gives a ranked page its priority. The others are left unwalked: on a converged
 * view, all of them.
 */
export function createRequestReach(o: ReachOptions) {
  const r: Reach = {
    o,
    ranked: createSparseInts(),
    marks: createSparseInts(),
    lists: [],
    requests: 0,
  }
  return {
    /** The requests of `lists` that reach a streaming page of `units` that is `missing` or lifts
     *  one that is, a list per readback; none when no requested page is missing. */
    select(
      lists: readonly RequestList[],
      units: ArrayLike<number>,
      count: number,
      missing: (unit: number) => boolean,
    ) {
      r.requests = 0
      r.marks.clear()
      const any = markRanked(r, units, count, missing)
      if (any)
        r.ranked.forEach((unit) => {
          for (const rec of o.units.records(unit))
            if (hasPage(rec) && !o.covers(o.keyOf(rec))) markRecord(r, rec)
        })
      for (let l = 0; l < lists.length; l++) {
        const list = lists[l],
          out = (r.lists[l] ??= { pages: [], counts: [], priorities: [] })
        out.pages.length = out.counts.length = out.priorities.length = 0
        if (!any) continue
        for (let at = 0; at < list.pages.length; at++)
          if (reaches(r, list, at)) {
            out.pages.push(list.pages[at])
            out.counts.push(list.counts[at])
            out.priorities.push(list.priorities[at])
          }
        r.requests += out.pages.length
      }
      r.lists.length = lists.length
      return r.lists
    },
    /** Whether streaming page `unit` is ranked this update: missing, or lifting one that is. */
    ranked: (unit: number) => r.ranked.get(unit) !== 0,
    /** The requests the last `select` kept. */
    get requests() {
      return r.requests
    },
    get byteLength() {
      return r.ranked.byteLength + r.marks.byteLength
    },
  }
}
