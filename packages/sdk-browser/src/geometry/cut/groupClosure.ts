import { structureOf } from '../selection/actorShape.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { PageRec, ClusterRoot } from '../selection/types.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'

import type { PlacementIndex } from '../selection/placements.ts'
import type { IdDelta } from './adoption/delta.ts'
import { createSparseInts } from './sparseInts.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { byteLengths } from '../../../../math/src/sequence/byteLengths.ts'
import { rootOfPacked } from '../selection/placements.ts'
import { renumberRanks, renumberSparse, type RankMap } from '../../placement/ranks/rankMap.ts'

/**
 * What the cache must hold for the cut to draw what it asks for: whole groups, closed upward.
 *
 * The cut rule reads residency by group (`./readiness.ts`): a cluster is drawn once
 * every cluster of its group is resident and so, up to the roots, is every group that replaces
 * its outputs. A cut that asked only for the clusters it draws would leave the group-mates a view
 * never keeps — past the frustum — outside the cache, and its surface drawn one
 * level coarser forever. So each page the cut names brings its group and the groups above it.
 *
 * Held by reference count per group, so a group many cut pages share is walked once: holding a
 * group holds its members and, for each of its outputs, the output's own group — or the output
 * itself when nothing replaces it. The difference it publishes is the one of the pages held, in
 * the same shape as the cut's (`IdDelta`), so every reader downstream is unchanged.
 *
 * Every placement of a primitive shares its records (#1235), and what the cache holds is a record,
 * never an instance: so a group is held once per primitive, named at the packed ranks of the first
 * placement that asked for it, however many placements the cut selects it on (#1232). The tables
 * follow the records the cut closes over — bounded by the view —, never the world's instances.
 */
export type GroupClosure = ReturnType<typeof createGroupClosure>

/** A visitor a `closeOver` walk hands each page to, with the priority it is reached at. */
type Visitor = (id: number, rec: PageRec, priority: number) => void

/**
 * The closure's state: holders per group and per page, the pages whose count moved in this
 * difference with whether each was held before it (`seen`: 1 no, 2 yes), the groups one
 * `closeOver` walk reached at the highest priority it reached them at (a u32 held in an int's
 * bits), and what a walk does — counts `step` on what it reaches, or hands each page to `visitor`.
 * `holder` is the placement a shared page list is held at: the first that asked, while it still
 * places it. An HLOD actor is named by its own record (`ClusterRoot.hlod`): its page list is another
 * each time its cell's records come (`frame/prepare/lateActors.ts`).
 */
function createWalk(
  roots: readonly ClusterRoot<PageRec>[],
  placement: PlacementIndex,
  packedPages: PageList,
) {
  const heldPages = createSparseInts()
  return {
    roots,
    placement,
    recordOf: createPageCatalogue(packedPages).recordOf,
    heldGroups: createSparseInts(),
    heldPages,
    seen: createSparseInts(),
    walked: createSparseInts(),
    touched: [] as number[],
    delta: {
      entered: new Int32Array(8),
      exited: new Int32Array(8),
      enteredCount: 0,
      exitedCount: 0,
      has: (id: number) => heldPages.get(id) > 0,
    },
    step: 0,
    visitor: undefined as Visitor | undefined,
    holder: new Map<object, number>(),
  }
}

type Walk = ReturnType<typeof createWalk>

const baseOf = (w: Walk, r: number) => w.placement.baseOfRoot[r] ?? 0

/** The placement root `r`'s pages are held at: the first that asked, while it still places them. */
function holderOf(w: Walk, r: number) {
  const { pages, hlod } = w.roots[r],
    primitive = hlod ?? pages,
    known = w.holder.get(primitive)
  if (known !== undefined && w.roots[known]?.pages === pages) return known
  w.holder.set(primitive, r)
  return r
}

function touchId(w: Walk, id: number, rec: PageRec, priority: number) {
  if (w.visitor) return w.visitor(id, rec, priority)
  if (!w.seen.get(id)) {
    w.seen.set(id, w.heldPages.get(id) > 0 ? 2 : 1)
    w.touched.push(id)
  }
  w.heldPages.add(id, w.step)
}

const touch = (w: Walk, r: number, page: number, priority: number) =>
  touchId(w, baseOf(w, r) + page, w.roots[r].pages[page], priority)

/** Group `g` of placement `r` and what it holds: its members, and each output's own group — the
 *  output itself when nothing replaces it —, all at `priority`: what a page of a group is asked at
 *  is the page's own, the streaming page's hop one higher is the residency's
 *  (`../residency/pageRequests.ts`). A counted group is walked when it is first held or last
 *  released; a visited one once per walk, again only for a higher priority. */
function reach(w: Walk, r: number, g: number, priority: number) {
  const s = structureOf(w.roots[r])!,
    key = baseOf(w, r) + s.children[s.childOffsets[g]]
  if (w.visitor) {
    if (w.walked.get(key) >>> 0 >= priority) return
    w.walked.set(key, priority | 0)
  } else {
    const count = w.heldGroups.add(key, w.step)
    if (count - w.step > 0 === count > 0) return
  }
  for (let i = s.childOffsets[g]; i < s.childOffsets[g + 1]; i++)
    touch(w, r, s.children[i], priority)
  for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++) {
    const output = s.outputs[i],
      owner = s.owners[output]
    if (owner >= 0) reach(w, r, owner, priority)
    else touch(w, r, output, priority)
  }
}

/** A page enters through its own group, or alone when nothing replaces it, at its primitive's
 *  holder, at `priority`. */
function enter(w: Walk, id: number, priority: number) {
  const rec = w.recordOf(id)
  if (!rec) return
  const placed = rootOfPacked(w.placement, id)
  if (placed < 0 || !w.roots[placed]) return touchId(w, id, rec, priority)
  const r = holderOf(w, placed),
    page = id - baseOf(w, placed),
    owner = structureOf(w.roots[r])?.owners[page] ?? -1
  if (owner >= 0) reach(w, r, owner, priority)
  else touchId(w, baseOf(w, r) + page, rec, priority)
}

/** Counts `step` on the `count` first pages of `ids` and on what they close over. */
function enterAll(w: Walk, ids: ArrayLike<number>, count: number, step: number) {
  w.step = step
  for (let i = 0; i < count; i++) enter(w, ids[i], 1)
}

/** The difference of the pages held: each page touched that is held now and was not, or was and
 *  is not; the touched pages then forgotten. */
function settleDelta(w: Walk) {
  const { delta, touched, heldPages, seen } = w
  if (delta.entered.length < touched.length) delta.entered = resized(delta.entered, touched.length)
  if (delta.exited.length < touched.length) delta.exited = resized(delta.exited, touched.length)
  delta.enteredCount = delta.exitedCount = 0
  for (const id of touched) {
    const now = heldPages.get(id) > 0,
      before = seen.get(id) === 2
    if (now && !before) delta.entered[delta.enteredCount++] = id
    else if (!now && before) delta.exited[delta.exitedCount++] = id
  }
  seen.clear()
  touched.length = 0
}

/** `w` at the ranks a compaction gives (`../../placement/ranks/rankMap.ts`), between two images:
 *  the groups and pages held at their new packed ranks, the difference last published too, and each
 *  shared page list's holder at its new rank — those let go dropped, a page list being shared by
 *  the placements of one source, which leave together. What a walk touches is empty between two. */
function renumberWalk(w: Walk, { roots, packed }: RankMap) {
  renumberSparse(w.heldGroups, packed)
  renumberSparse(w.heldPages, packed)
  const { delta } = w
  delta.enteredCount = renumberRanks(delta.entered, packed, delta.enteredCount)
  delta.exitedCount = renumberRanks(delta.exited, packed, delta.exitedCount)
  for (const [pages, rank] of w.holder) {
    const now = roots.of(rank)
    if (now < 0) w.holder.delete(pages)
    else w.holder.set(pages, now)
  }
}

/**
 * Every table is sparse (`./sparseInts.ts`): it holds the groups and pages the cut closes over,
 * never the placements' catalogue (#483 rule 6). A placement's pages are packed contiguously from
 * its root's packed base (`postPackedBases`, #1235), and a group is keyed by its first member's
 * packed id, which no other group shares.
 */
export function createGroupClosure(
  roots: readonly ClusterRoot<PageRec>[],
  /** The per-placement tables: the packed base of each root, the root of each packed rank (#1235). */
  placement: PlacementIndex,
  /** The packed catalogue ids resolve in. */
  packedPages: PageList = [],
) {
  const w = createWalk(roots, placement, packedPages)
  return joined({
    delta: w.delta as IdDelta,
    /** Bytes of the tables above, sized by what the cut closes over: the CPU budget holds them on
     *  WebGPU (`../../session/memory/memoryBudget.ts`). */
    get hostBytes() {
      return byteLengths(
        w.heldGroups,
        w.heldPages,
        w.seen,
        w.walked,
        w.delta.entered,
        w.delta.exited,
      )
    },
    /**
     * Visits every page `ids` close over, themselves included, each group once per call. Given
     * `priorities`, beside `ids`, each page is handed the highest priority a request reaches it at:
     * its own request's for a request, its group-mates and every group up to the roots, a group
     * walked again only when a request reaches it higher: what the residency's requests read
     * (`../residency/pageRequests.ts`), which raises the streaming pages the requests depend on.
     * Without them every page is handed 1. A list read by its count is handed `count`.
     */
    closeOver(
      ids: ArrayLike<number>,
      visit: Visitor,
      priorities?: ArrayLike<number>,
      count = ids.length,
    ) {
      w.visitor = visit
      for (let i = 0; i < count; i++)
        enter(w, ids[i], priorities ? Math.max(1, priorities[i] >>> 0) : 1)
      w.visitor = undefined
      w.walked.clear()
    },
    /** Turns the cut's difference into the difference of the pages it closes over. */
    apply(cut: IdDelta) {
      // Entries first: a group one page leaves and another joins is never let go in between.
      enterAll(w, cut.entered, cut.enteredCount, 1)
      enterAll(w, cut.exited, cut.exitedCount, -1)
      settleDelta(w)
    },
    /** Packed page `page` as the pages held name it: at the placement its primitive is held at. */
    heldAt(page: number) {
      const r = rootOfPacked(placement, page),
        at = r < 0 ? undefined : w.holder.get(roots[r].hlod ?? roots[r].pages)
      return at === undefined ? page : baseOf(w, at) + page - baseOf(w, r)
    },
    /** Follows a compaction of the session's ranks (`renumberWalk`), the pages of the roots it lets
     *  go left first, through `apply`, by the cut that holds them. */
    renumber: (map: RankMap) => renumberWalk(w, map),
  })
}
