import { structureOf } from '../selection/actorShape.ts'
import type { PageRec, ClusterRoot, ClusterStructureIndex } from '../selection/types.ts'
import { rootOfPacked, type PlacementIndex } from '../selection/placements.ts'
import { createSparseInts } from '../cut/sparseInts.ts'
import { finerGroup } from '../cut/links.ts'
import { hasPage } from '../rows/page/pageSlots.ts'
import type { PageUnits } from './pageUnits.ts'
import type { CutRequests } from '../../gpu/core/selection.ts'

/** A readback's requests, or a part of them: pages, the pages each names, priorities beside, read
 *  by their count (`../../gpu/core/selection.ts`). */
export type RequestList = CutRequests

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
  units: Pick<PageUnits, 'of' | 'keys' | 'records' | 'count'>
  parents: (unit: number) => readonly number[]
  covers: (key: number) => boolean
  /** Whether the requests' own closure holds `key`, the cover apart (`./requestedUnits.ts`). */
  holds: (key: number) => boolean
}

/** A key's marks: its record is reached (`RECORD`), its record heads a group walked down
 *  (`GROUP`). */
const RECORD = 1,
  GROUP = 2

type Reach = {
  o: ReachOptions
  /** The streaming pages whose priority the update ranks by — missing, or lifting one that is —:
   *  stamped by the select (`epoch`), 2 bytes a streaming page, cleared as it wraps; and how many. */
  ranked: Uint16Array
  epoch: number
  rankedCount: number
  marks: ReturnType<typeof createSparseInts>
  /** The requests that reach a ranked streaming page, a list per readback, read by its count:
   *  rewritten in place, never cut. */
  lists: { pages: number[]; counts: number[]; priorities: number[]; count: number }[]
  requests: number
}

/** The requests of `list` that reach a reached record, written over `out`'s first ranks; how many. */
function keepReaching(r: Reach, list: RequestList, out: Reach['lists'][number]) {
  let kept = 0
  for (let at = 0; at < list.count; at++)
    if (reaches(r, list, at)) {
      out.pages[kept] = list.pages[at]
      out.counts[kept] = list.counts[at]
      out.priorities[kept++] = list.priorities[at]
    }
  return kept
}

/** Whether the lifts go from a streaming page to `parent`: not the cover's, one with a page. */
export const liftsTo = (o: Pick<ReachOptions, 'units' | 'covers'>, parent: number) =>
  !o.covers(o.units.keys(parent)[0]) && o.units.records(parent).some(hasPage)

/** What `markRanked` found: no requested page missing, some ranked, or most of them — more than
 *  half of the requested pages, where marking would cost more than walking every request. */
const NONE = 0,
  SOME = 1,
  MOST = 2

/** The requested streaming pages `units` whose priority the starts read: each `missing` one, and
 *  each that a lift reaches one of from (`./pageRequests.ts`): its priority lifts theirs. Stops
 *  once most of them are (`MOST`). */
function markRanked(
  r: Reach,
  units: ArrayLike<number>,
  count: number,
  missing: (unit: number) => boolean,
) {
  const { o } = r
  if (r.ranked.length < o.units.count) r.ranked = new Uint16Array(o.units.count)
  if (++r.epoch > 0xffff) {
    r.ranked.fill(0)
    r.epoch = 1
  }
  const { ranked, epoch } = r
  r.rankedCount = 0
  for (let at = 0; at < count; at++) {
    if (!missing(units[at])) continue
    ranked[units[at]] = epoch
    r.rankedCount++
  }
  if (!r.rankedCount) return NONE
  // Up to a fixed point: a streaming page joins once a parent it lifts is ranked. The requested
  // pages list each page before what it depends on (`./requestedUnits.ts`): read from the end, one
  // pass decides each after its parents, and the next finds nothing more but in a loop.
  for (let moved = true; moved;) {
    moved = false
    for (let at = count - 1; at >= 0; at--) {
      const unit = units[at]
      if (ranked[unit] === epoch) continue
      for (const parent of o.parents(unit))
        if (ranked[parent] === epoch && liftsTo(o, parent)) {
          ranked[unit] = epoch
          r.rankedCount++
          moved = true
          break
        }
      if (r.rankedCount * 2 > count) return MOST
    }
  }
  return r.rankedCount * 2 > count ? MOST : SOME
}

/** Whether the requests' closure holds group `g`: its first member with a page held, or the cover's.
 *  A group of no page is held, the walk going on through it. */
function heldGroup(
  r: Reach,
  structure: ClusterStructureIndex,
  pages: readonly PageRec[],
  g: number,
) {
  const { children, childOffsets } = structure
  for (let i = childOffsets[g]; i < childOffsets[g + 1]; i++) {
    const rec = pages[children[i]]
    if (!hasPage(rec)) continue
    const key = r.o.keyOf(rec)
    return r.o.covers(key) || r.o.holds(key)
  }
  return true
}

/** Group `g` of `structure`, whose pages `pages` hold, walked down: its members' records reached,
 *  and each group that output one of them and holds a member (`finerGroup`), in turn — every group
 *  whose closure holds `g` (`../cut/groupClosure.ts`, `reach`). Only the groups the requests'
 *  closure holds: one it does not hold is no request's, and neither is any below it, so the walk
 *  follows the requests, never the primitive's whole DAG. `g` holds a member, its first the key it
 *  is marked by: a group of none — an HLOD actor's roots joined alone (`../hlod/worldHlod.ts`,
 *  `actorGroups`), an assembly's over its instances' roots — is no request's closure, which
 *  enters a group through a member, so no request reaches a page through it. */
function markDown(
  r: Reach,
  structure: ClusterStructureIndex,
  pages: readonly PageRec[],
  g: number,
) {
  const { children, childOffsets } = structure,
    first = r.o.keyOf(pages[children[childOffsets[g]]])
  if (r.marks.get(first) & GROUP) return
  r.marks.set(first, r.marks.get(first) | GROUP)
  if (!heldGroup(r, structure, pages, g)) return
  for (let i = childOffsets[g]; i < childOffsets[g + 1]; i++) {
    const key = r.o.keyOf(pages[children[i]])
    r.marks.set(key, r.marks.get(key) | RECORD)
  }
  for (let i = childOffsets[g]; i < childOffsets[g + 1]; i++) {
    const finer = finerGroup(structure, children[i])
    if (finer >= 0) markDown(r, structure, pages, finer)
  }
}

/** Record `rec`, of a ranked streaming page, reached: by a request of its own, and by every request
 *  whose closure holds it — its group's, or for a page no group replaces, the group that output it
 *  when that one holds a member (`markDown`). */
function markRecord(r: Reach, rec: PageRec) {
  const { o } = r,
    key = o.keyOf(rec)
  r.marks.set(key, r.marks.get(key) | RECORD)
  const rank = o.rankOf(rec),
    root = rank < 0 ? -1 : rootOfPacked(o.placement, rank),
    placed = root < 0 ? undefined : o.roots[root],
    structure = placed && structureOf(placed)
  if (!placed || !structure) return
  const page = rank - (o.placement.baseOfRoot[root] ?? 0),
    owner = structure.owners[page],
    group = owner >= 0 ? owner : finerGroup(structure, page)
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
 * one, through the group that output each member when it holds a member of its own (`finerGroup`,
 * `markDown`) —; a request naming a reached record is one whose walk gives a ranked page its
 * priority. The others are left unwalked: on a converged view, all of them.
 */
export function createRequestReach(o: ReachOptions) {
  const r: Reach = {
    o,
    ranked: new Uint16Array(0),
    epoch: 0,
    rankedCount: 0,
    marks: createSparseInts(),
    lists: [],
    requests: 0,
  }
  /** Each record of ranked streaming page `unit` reached, the cover's apart. */
  const markUnit = (unit: number) => {
    for (const rec of o.units.records(unit))
      if (hasPage(rec) && !o.covers(o.keyOf(rec))) markRecord(r, rec)
  }
  return {
    /** The requests of `lists` that reach a streaming page of `units` that is `missing` or lifts
     *  one that is, a list per readback; none when no requested page is missing, every one when
     *  most are — at the load —, as the table rebuilt from the whole cut walked them. */
    select(
      lists: readonly RequestList[],
      units: ArrayLike<number>,
      count: number,
      missing: (unit: number) => boolean,
    ): readonly RequestList[] {
      r.requests = 0
      r.marks.clear()
      const ranked = markRanked(r, units, count, missing)
      if (ranked === MOST) {
        for (const list of lists) r.requests += list.count
        return lists
      }
      const any = ranked === SOME
      if (any)
        for (let at = 0; at < count; at++) if (r.ranked[units[at]] === r.epoch) markUnit(units[at])
      for (let l = 0; l < lists.length; l++) {
        const out = (r.lists[l] ??= { pages: [], counts: [], priorities: [], count: 0 })
        out.count = any ? keepReaching(r, lists[l], out) : 0
        r.requests += out.count
      }
      r.lists.length = lists.length
      return r.lists
    },
    /** The requests the last `select` kept. */
    get requests() {
      return r.requests
    },
    get byteLength() {
      return r.ranked.byteLength + r.marks.byteLength
    },
  }
}
