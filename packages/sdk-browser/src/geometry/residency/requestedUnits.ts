import type { PageRec } from '../selection/types.ts'
import type { GroupClosure } from '../cut/groupClosure.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { createKeyUnion } from '../cut/adoption/keyUnion.ts'
import { createDenseKeySet } from '../cut/adoption/denseKeys.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { hasPage } from '../rows/page/pageSlots.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { byteLengths } from '../../../../math/src/sequence/byteLengths.ts'
import { sortCounted } from '../dag/readoutWords.ts'
import type { PageUnits } from './pageUnits.ts'
import type { CoverKeys } from './coverKeys.ts'
import { liftsTo, type RequestList } from './requestReach.ts'
import { keptRanks, type RankMap } from '../../placement/ranks/rankMap.ts'

/** What the kept requests read: the catalogue's streaming pages, the root cover, and a counted
 *  closure of their own (`../cut/groupClosure.ts`). */
export type KeptOptions = {
  packedPages: PageList
  keyOf: (rec: PageRec) => number
  units: Pick<PageUnits, 'of' | 'keys' | 'records' | 'count'>
  /** The streaming pages a streaming page depends on (`./queueHold.ts`, `createUnitParents`). */
  parents: (unit: number) => readonly number[]
  /** True for a key of the root cover; its holders per key, read through their owner at each use
   *  (`./sets.ts`, `bootstrapKey`; `./coverKeys.ts`). */
  covers: (key: number) => boolean
  coverHolders: CoverKeys
  /** The keys the catalogue filed in all (`WebgpuPageTracking.filed`): a source added files its
   *  pages — a key a compaction gave back taken again too —, and a streaming page's parents may
   *  follow (`./queueHold.ts`, `createUnitParents`). */
  filed: () => number
  /** Calls `follow` with each key that joins (`on`) or leaves the root cover from now on. */
  followCover: (follow: (key: number, on: boolean) => void) => void
  closure: Pick<GroupClosure, 'apply' | 'delta' | 'hostBytes' | 'renumber'>
}

/** The state kept from one update to the next. */
type Kept = {
  o: KeptOptions
  recordOf: (packed: number) => PageRec | undefined
  /** This update's asked pages, sorted, read up to the count `listAsked` gives, and their
   *  difference with the last update's. */
  list: Uint32Array
  asked: ReturnType<typeof createCutDelta>
  /** The keys of the pages the closure holds, counted by holder, the cover's out of `members`. */
  pageKeys: ReturnType<typeof createKeyUnion>
  /** Per streaming page: its keys the closure holds, the cover's apart — 2 bytes, a streaming page
   *  holding 128 KiB at most. */
  held: Uint16Array
  /** The streaming pages whose `held` rose from 0 since the requests were last walked. */
  joined: ReturnType<typeof createDenseKeySet>
  /** Whether a streaming page's `held` crossed 0, or the cover moved, since the last walk. */
  moved: boolean
  /** The walk each streaming page was last requested in (`epoch`), 2 bytes, cleared as it wraps. */
  stamp: Uint16Array
  epoch: number
  /** The streaming pages requested, each once, and the previous update's (`walkRequested`). */
  requested: Int32Array
  count: number
  before: Int32Array
  /** The streaming pages the last walk let go: requested before, no longer. */
  left: Int32Array
  leftCount: number
  /** The streaming pages the walk visited, for the counters. */
  walked: number
}

/** `held` and `stamp` grown to `units` streaming pages: a source added numbers its own behind. */
function holdUnits(k: Kept, units: number) {
  if (k.held.length >= units) return
  const held = new Uint16Array(units),
    stamp = new Uint16Array(units)
  held.set(k.held)
  stamp.set(k.stamp)
  k.held = held
  k.stamp = stamp
}

/** `key`'s streaming page holds one more requested key (`by` 1) or one less. */
function countKey(k: Kept, key: number, by: 1 | -1) {
  const unit = k.o.units.of(key)
  holdUnits(k, Math.max(unit + 1, k.o.units.count))
  const held = (k.held[unit] += by)
  if (held !== (by > 0 ? 1 : 0)) return
  k.moved = true
  if (by > 0) k.joined.add(unit)
}

/** The closure's difference into the requested keys: what entered, what left. */
function followClosure(k: Kept) {
  const { delta } = k.o.closure
  for (let i = 0; i < delta.exitedCount; i++) {
    const rec = k.recordOf(delta.exited[i])
    if (rec && hasPage(rec)) k.pageKeys.release(k.o.keyOf(rec))
  }
  for (let i = 0; i < delta.enteredCount; i++) {
    const rec = k.recordOf(delta.entered[i])
    if (rec && hasPage(rec)) k.pageKeys.retain(k.o.keyOf(rec))
  }
}

/** Whether packed page `page` is drawn by a view still: one whose record was let go for good is
 *  named by the readbacks cut before it left, a few frames more, its page out of the streamer's
 *  catalogue — asked, it would be started for nothing and its read refused. */
const drawn = (k: Kept, page: number) => !k.recordOf(page)?.left

/** Every page the request lists `lists` and the prefetches `asking` name, but those let go for
 *  good (`drawn`), sorted, into `k.list`, and how many: a request names its page and the ones its
 *  count takes from there. Sorted in place by the readbacks' own sort (`sortCounted`, a radix sort
 *  past a few thousand pages), never the native sort of a view of the list: one integer order,
 *  whichever sort gives it. */
function listAsked(k: Kept, lists: readonly RequestList[], asking: readonly (readonly number[])[]) {
  let n = 0
  for (const { pages, counts, count } of lists) {
    for (let i = 0; i < count; i++) {
      const named = Math.max(1, counts[i] | 0)
      if (k.list.length < n + named) k.list = resized(k.list, n + named)
      for (let p = 0; p < named; p++) if (drawn(k, pages[i] + p)) k.list[n++] = pages[i] + p
    }
  }
  for (const pages of asking) {
    if (k.list.length < n + pages.length) k.list = resized(k.list, n + pages.length)
    for (const page of pages) if (drawn(k, page)) k.list[n++] = page
  }
  sortCounted(k.list, n)
  return n
}

/** `unit` requested in this walk, then each streaming page it depends on, as the lifts reach them:
 *  never the root cover, never one with no page. */
function request(k: Kept, unit: number) {
  if (k.stamp[unit] === k.epoch) return
  k.stamp[unit] = k.epoch
  k.requested = resized(k.requested, k.count + 1)
  k.requested[k.count++] = unit
  k.walked++
  for (const parent of k.o.parents(unit))
    if (k.stamp[parent] !== k.epoch && liftsTo(k.o, parent)) request(k, parent)
}

/** The requested streaming pages walked again from those a request holds — the last ones and those
 *  that joined —, and those no longer requested listed (`left`). */
function walkRequested(k: Kept) {
  const before = k.requested,
    beforeCount = k.count
  k.requested = k.before
  k.before = before
  k.count = 0
  holdUnits(k, k.o.units.count)
  if (++k.epoch > 0xffff) {
    k.stamp.fill(0)
    k.epoch = 1
  }
  for (let at = 0; at < beforeCount; at++) if (k.held[before[at]] > 0) request(k, before[at])
  const { list, count } = k.joined
  for (let at = 0; at < count; at++) if (k.held[list[at]] > 0) request(k, list[at])
  k.leftCount = 0
  k.left = resized(k.left, beforeCount)
  for (let at = 0; at < beforeCount; at++)
    if (k.stamp[before[at]] !== k.epoch) k.left[k.leftCount++] = before[at]
  k.joined.clear()
  k.moved = false
}

/** `k` at the ranks a compaction gives (`../../placement/ranks/rankMap.ts`), between two images
 *  while the old ranks stand: the pages asked of the roots let go leave first, the closure and the
 *  keys following as any page leaves; then the asked list and the closure take their new packed
 *  ranks. The streaming pages and the keys are the catalogue's, which a compaction keeps. */
function renumberKept(k: Kept, map: RankMap) {
  const { asked } = k,
    staying = keptRanks(asked.ids, asked.count, map.packed)
  if (staying) {
    asked.apply(staying)
    k.o.closure.apply(asked)
    followClosure(k)
  }
  asked.renumber(map.packed)
  k.o.closure.renumber(map)
}

/** The kept state over `o`, nothing requested yet. */
function keptState(o: KeptOptions) {
  const k: Kept = {
    o,
    recordOf: createPageCatalogue(o.packedPages).recordOf,
    list: new Uint32Array(64),
    asked: createCutDelta(),
    pageKeys: createKeyUnion({
      members: createDenseKeySet(),
      covered: o.coverHolders,
      onListed: (key) => countKey(k, key, 1),
      onUnlisted: (key) => countKey(k, key, -1),
    }),
    held: new Uint16Array(0),
    joined: createDenseKeySet(),
    moved: false,
    stamp: new Uint16Array(0),
    epoch: 1,
    requested: new Int32Array(64),
    count: 0,
    before: new Int32Array(64),
    left: new Int32Array(8),
    leftCount: 0,
    walked: 0,
  }
  return k
}

/**
 * THE STREAMING PAGES REQUESTED, KEPT FROM ONE UPDATE TO THE NEXT (#1563). Every page the views'
 * readbacks ask for — the drawn capture's, the views', the shadow views', the imprints' — and the
 * prefetches', listed, sorted, and differenced with the last update's (`../cut/adoption/delta.ts`),
 * enter a counted closure of their own: what the cut rule needs of them, up to the roots
 * (`../cut/groupClosure.ts`, `apply`). Its keys are counted by holder, the root cover's apart
 * (`../cut/adoption/keyUnion.ts`), and each streaming page by its keys held: one holding one is
 * requested, and so is each streaming page it depends on (`parents`), as the lifts of
 * `./pageRequests.ts` reach them. An update pays its list, and what moved: the pages that entered
 * and left the closure and, when a streaming page started or stopped holding one, a walk of the
 * requested ones up their parents. The same set as the table rebuilt from the whole cut each
 * update; the order of `keys` is the walk's.
 */
export function createRequestedUnits(o: KeptOptions) {
  const k = keptState(o)
  // A key that joins the cover is no request, one that leaves it is again while held; and either
  // moves what the lifts skip.
  o.followCover((key, on) => {
    k.pageKeys.cover(key, on)
    k.moved = true
  })
  let filed = -1
  return {
    /** The pages the readbacks' requests `lists` and the prefetches `asking` name this update:
     *  the requested streaming pages follow. */
    take(lists: readonly RequestList[], asking: readonly (readonly number[])[]) {
      k.walked = 0
      // Listed first: the list may grow into another array.
      const asked = listAsked(k, lists, asking)
      k.asked.apply(k.list, asked)
      if (k.asked.enteredCount + k.asked.exitedCount) {
        o.closure.apply(k.asked)
        followClosure(k)
      }
      k.leftCount = 0
      // A key filed since may give a streaming page another parent: walked again.
      if (k.moved || filed !== o.filed()) walkRequested(k)
      filed = o.filed()
    },
    /** The streaming pages requested, in the walk's order: read up to `count`. */
    get keys() {
      return k.requested
    },
    get count() {
      return k.count
    },
    /** Whether streaming page `unit` is requested: one this update uses, never a victim. */
    requested: (unit: number) => k.stamp[unit] === k.epoch,
    /** Whether the closure holds `key`, the root cover's apart. */
    holds: (key: number) => k.pageKeys.members.has(key),
    /** The streaming pages the last update stopped requesting, `leftCount` of them. */
    get left() {
      return k.left
    },
    get leftCount() {
      return k.leftCount
    },
    /** Streaming pages the last update's walk visited: none when no streaming page moved. */
    get walked() {
      return k.walked
    },
    get byteLength() {
      return (
        byteLengths(k.list, k.held, k.stamp, k.requested, k.before, k.left, k.pageKeys, k.joined) +
        k.asked.hostBytes +
        o.closure.hostBytes
      )
    },
    /** Follows a compaction of the session's ranks (`renumberKept`). */
    renumber: (map: RankMap) => renumberKept(k, map),
  }
}
