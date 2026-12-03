import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import type { GroupClosure } from '../cut/groupClosure.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { hasPage } from '../rows/page/pageSlots.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { byteLengths } from '../../../../math/src/sequence/byteLengths.ts'
import { REQUEST_PRIORITY_MAX } from '../dag/request/request.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { createRequestedUnits, type KeptOptions } from './requestedUnits.ts'
import { createRequestReach, liftsTo, type ReachOptions, type RequestList } from './requestReach.ts'
import { holdRanks, renumberRanks, type RankMap } from '../../placement/ranks/rankMap.ts'

/** The highest priority a lift hands: a u32's. */
const PRIORITY_MAX = 0xffffffff

/** The updates a prefetch asks its pages for at most, whatever its asker names: a wrong count
 *  never keeps one for good. */
const PREFETCH_UPDATES_MAX = 30

/** The last epoch a walk takes before the stamps start again: the one above it, a lift's, still
 *  fits a u32. */
const EPOCH_MAX = 0xfffffffc

/** A prefetch: packed pages, the updates it still asks them for, and their priority this update
 *  beside each, for the walk of what they depend on. */
type Prefetch = {
  pages: readonly number[]
  left: number
  ranks: Uint32Array
  /** The priority the asker gave, kept as it is; left out, the nearer the deadline the higher. */
  priority?: number
}

/** What a request table reads of the catalogue's streaming pages. */
type Streaming = Pick<KeptOptions, 'keyOf' | 'units' | 'parents' | 'covers'>

/** The streaming pages one walk of the priorities notes: each once, in the order first noted
 *  (`keys`, the first `count`). Its priority and stamp are dense by streaming page — 8 bytes each of
 *  the catalogue, never of its placements —, and a page's priority is read only while its stamp
 *  names this walk: a new walk forgets the last by a count, no table cleared nor hashed. */
type RequestRecords = {
  /** Each streaming page's priority, a u32: this walk's where `stamp` names it. */
  priority: Uint32Array
  /** The walk each streaming page was last noted in: its `epoch` — even —, or one above it while a
   *  lift holds the page, so a hop back onto it ends the lift. */
  stamp: Uint32Array
  epoch: number
  keys: Int32Array
  count: number
  /** Beside each key, the record that first noted it: the one it is started by, as the table
   *  rebuilt from the whole cut each update kept it. */
  records: PageRec[]
}

/** `unit`'s priority this walk, 0 for one it did not reach. */
const priorityIn = (t: RequestRecords, unit: number) =>
  t.stamp[unit] >>> 1 === t.epoch >>> 1 ? t.priority[unit] : 0

/** The dense arrays grown to `units` streaming pages: a source added to the session numbers its own
 *  behind those held (`./pageUnits.ts`). Grown to the count, never doubled. */
function holdUnits(t: RequestRecords, units: number) {
  const priority = new Uint32Array(units),
    stamp = new Uint32Array(units)
  priority.set(t.priority)
  stamp.set(t.stamp)
  t.priority = priority
  t.stamp = stamp
}

/** Streaming page `unit`, first noted by `rec`, joins the walk, at no priority yet. */
function addUnit(t: RequestRecords, s: Streaming, unit: number, rec: PageRec) {
  if (unit >= t.stamp.length) holdUnits(t, Math.max(unit + 1, s.units.count))
  t.stamp[unit] = t.epoch
  t.priority[unit] = 0
  t.keys = resized(t.keys, t.count + 1)
  t.records[t.count] = rec
  t.keys[t.count++] = unit
}

/** `rec` requested at `asked`: its streaming page joins the walk and is raised to `asked`. */
function noteRecord(t: RequestRecords, s: Streaming, rec: PageRec, asked: number) {
  // A record without a page — a world cluster no surface wears — is no streaming page: it has
  // no bytes to wait for, and one started would hold every install behind it.
  if (!hasPage(rec)) return
  const key = s.keyOf(rec)
  if (s.covers(key)) return
  const unit = s.units.of(key),
    held = priorityIn(t, unit)
  if (held === 0) addUnit(t, s, unit, rec)
  if (asked > held) t.priority[unit] = asked
}

/** The streaming pages `unit`, requested at `asked`, depends on, each raised to one above it, and
 *  theirs in turn, while a priority rises. The root cover is no request, and a hop back onto a
 *  streaming page the lift is in leaves it be. */
function liftUnit(t: RequestRecords, s: Streaming, unit: number, asked: number) {
  const above = asked + 1,
    lifting = t.epoch + 1
  if (above > PRIORITY_MAX) return
  t.stamp[unit] = lifting
  for (const parent of s.parents(unit)) {
    const held = priorityIn(t, parent)
    if (above <= held || t.stamp[parent] === lifting || !liftsTo(s, parent)) continue
    if (held === 0) addUnit(t, s, parent, s.units.records(parent).find(hasPage)!)
    t.priority[parent] = above
    liftUnit(t, s, parent, above)
  }
  t.stamp[unit] = t.epoch
}

/** The table of one walk of the priorities: `note` raises a page to the priority asked,
 *  `liftNoted` raises what every page noted depends on, a hop a streaming page. */
function createRequestTable(s: Streaming) {
  const t: RequestRecords = {
    priority: new Uint32Array(0),
    stamp: new Uint32Array(0),
    epoch: 2,
    keys: new Int32Array(64),
    count: 0,
    records: [],
  }
  const note = (rec: PageRec, asked: number) => noteRecord(t, s, rec, asked)
  return joined({
    /** A new walk: nothing noted — the stamps of the last name another epoch. Wrapped, every
     *  stamp is cleared once. */
    clear() {
      t.count = t.records.length = 0
      t.epoch += 2
      if (t.epoch <= EPOCH_MAX) return
      t.stamp.fill(0)
      t.epoch = 2
    },
    note,
    /** `note` as the group closure visits a record (`closeOver`). */
    visit: (_id: number, rec: PageRec, asked: number) => note(rec, asked),
    /** What every page noted depends on, a hop a streaming page: each noted one, as it stands.
     *  Those a lift adds are lifted by it, in turn: only the ones noted so far are walked. */
    liftNoted() {
      const noted = t.count
      for (let at = 0; at < noted; at++) liftUnit(t, s, t.keys[at], t.priority[t.keys[at]])
    },
    get keys() {
      return t.keys
    },
    get count() {
      return t.count
    },
    recordAt: (at: number) => t.records[at],
    priorityOf: (unit: number) => priorityIn(t, unit),
    get byteLength() {
      return byteLengths(t.priority, t.stamp, t.keys) + t.records.length * 8
    },
  })
}

type RequestTable = ReturnType<typeof createRequestTable>

/** The records the request lists `lists` ask for, each noted at its request's priority. */
function noteLists(
  recordOf: (page: number) => PageRec | undefined,
  table: RequestTable,
  lists: readonly RequestList[],
) {
  for (const { pages, counts, priorities, count } of lists)
    for (let i = 0; i < count; i++) {
      const asked = Math.max(1, priorities[i] >>> 0),
        named = Math.max(1, counts[i] | 0)
      for (let k = 0; k < named; k++) {
        const rec = recordOf(pages[i] + k)
        if (rec) table.note(rec, asked)
      }
    }
}

/** Each prefetch one update nearer its deadline — its pages' priority this update beside them —,
 *  those whose updates the last update spent let go, the others kept in their order, in place. */
function agePrefetches(prefetches: Prefetch[]) {
  let kept = 0
  for (const ask of prefetches) if (ask.left > 0) prefetches[kept++] = ask
  prefetches.length = kept
  for (const ask of prefetches) {
    ask.ranks.fill(ask.priority ?? REQUEST_PRIORITY_MAX - ask.left)
    ask.left--
  }
}

/** The priorities of the requests `lists` and of the prefetches: their pages, what they close over
 *  (`../cut/groupClosure.ts`, `closeOver`), then what they depend on. */
function walkPriorities(
  recordOf: (page: number) => PageRec | undefined,
  table: RequestTable,
  closure: Pick<GroupClosure, 'closeOver'>,
  prefetches: readonly Prefetch[],
  lists: readonly RequestList[],
) {
  table.clear()
  noteLists(recordOf, table, lists)
  for (const ask of prefetches)
    for (const id of ask.pages) {
      const rec = recordOf(id)
      if (rec) table.note(rec, ask.ranks[0])
    }
  for (const { pages, priorities, count } of lists)
    closure.closeOver(pages, table.visit, priorities, count)
  for (const ask of prefetches) closure.closeOver(ask.pages, table.visit, ask.ranks)
  table.liftNoted()
}

/** What the requests count, each update (#1563): the requests whose walk reaches a streaming page
 *  neither started nor resident (`walkedRequests`), the streaming pages the update walked — those
 *  kept requested, when one moved, and those the priorities noted (`walkedUnits`) —, and the packed
 *  pages the prefetches asked for since the residency was made (`prefetched`): every page of a source
 *  an owner waits on whole (`../../placement/append/webgpuAppend.ts`), none a view asked for. */
type RequestCounters = { walkedRequests: number; walkedUnits: number; prefetched: number }

type RequestOptions = Streaming &
  Omit<KeptOptions, 'closure'> &
  Omit<ReachOptions, 'recordOf' | 'holds'> & {
    packedPages: PageList
    /** A counted closure of the requests' own: never the publication's. */
    closure: Pick<GroupClosure, 'apply' | 'delta' | 'hostBytes' | 'closeOver' | 'renumber'>
    /** The layout whose compactions the requests follow (`holdRanks`), the session's: none for
     *  requests of a world whose ranks never move. */
    owner?: object
  }

/** The requests' state: the kept set, the reach of the priorities, their walk, the prefetches still
 *  asking — in the order asked — and the pages they ask, the update's request lists — the drawn
 *  capture's first — and what the last update walked. */
function requestsState(options: RequestOptions) {
  const { recordOf } = createPageCatalogue(options.packedPages)
  const kept = createRequestedUnits(options)
  return {
    options,
    recordOf,
    kept,
    reach: createRequestReach({ ...options, recordOf, holds: kept.holds }),
    table: createRequestTable(options),
    prefetches: [] as Prefetch[],
    asking: [] as (readonly number[])[],
    lists: [] as RequestList[],
    counters: { walkedRequests: 0, walkedUnits: 0, prefetched: 0 } as RequestCounters,
  }
}

type Requests = ReturnType<typeof requestsState>

/** The readbacks `cuts` of an update and the prefetches, each one update nearer its deadline: the
 *  streaming pages requested follow. */
function takeRequests(r: Requests, cuts: readonly GpuCut[]) {
  agePrefetches(r.prefetches)
  // Both written in place, cut to their count: emptied by `length = 0`, each gave its store back
  // and the next write made one, at each update.
  const { asking, lists, prefetches } = r
  for (let k = 0; k < prefetches.length; k++) asking[k] = prefetches[k].pages
  if (asking.length !== prefetches.length) asking.length = prefetches.length
  for (let k = 0; k < cuts.length; k++) lists[k] = cuts[k].result.requests
  if (lists.length !== cuts.length) lists.length = cuts.length
  r.kept.take(lists, asking)
  r.counters.walkedRequests = 0
  r.counters.walkedUnits = r.kept.walked
}

/** The priorities of the requested streaming pages that are `missing`, walked from the requests
 *  that reach one alone. */
function prioritizeRequests(r: Requests, missing: (unit: number) => boolean) {
  const { kept, table } = r
  const reaching = r.reach.select(r.lists, kept.keys, kept.count, missing)
  walkPriorities(r.recordOf, table, r.options.closure, r.prefetches, reaching)
  r.counters.walkedRequests = r.reach.requests
  r.counters.walkedUnits += table.count
}

/** Packed pages `pages` asked for `updates` updates, at `priority` when the asker gives one. */
function askPrefetch(r: Requests, pages: readonly number[], updates: number, priority?: number) {
  const left = clamp(updates, 1, PREFETCH_UPDATES_MAX)
  const given =
    priority === undefined ? undefined : clamp(Math.floor(priority), 1, REQUEST_PRIORITY_MAX)
  const ask = { pages, left, ranks: new Uint32Array(pages.length), priority: given }
  r.prefetches.push(ask)
  r.counters.prefetched += pages.length
  return ask as { readonly left: number }
}

/** The requests at the ranks a compaction gives (`../../placement/ranks/rankMap.ts`), between two
 *  images: the kept set at its new packed ranks (`createRequestedUnits`), each prefetch's pages at
 *  theirs, those let go dropped, and the lists the last update read let go — the readbacks they are
 *  a view of name the ranks before; the next update that reads a readback reads the new cut's. */
function renumberRequests(r: Requests, map: RankMap) {
  r.kept.renumber(map)
  for (const ask of r.prefetches) {
    const pages = [...ask.pages]
    pages.length = renumberRanks(pages, map.packed)
    ask.pages = pages
    ask.ranks = ask.ranks.subarray(0, pages.length)
  }
  r.lists.length = 0
}

/** Bytes of the requests' tables: 14 a streaming page, then bounded by the requests, what they close
 *  over and the prefetches asking. */
function requestBytes(r: Requests) {
  let bytes = r.table.byteLength + r.kept.byteLength + r.reach.byteLength
  for (const ask of r.prefetches) bytes += ask.pages.length * 8 + ask.ranks.byteLength
  return bytes
}

/**
 * THE REQUESTS, by STREAMING PAGE — the unit the residency streams (`./pageUnits.ts`) —, KEPT FROM
 * ONE UPDATE TO THE NEXT. Which streaming pages are requested is kept by counts
 * (`./requestedUnits.ts`): the pages the views' readbacks ask for — a request names a leaf's first
 * page and how many pages it takes from there, every one asked, whichever streaming page it lies
 * in —, the prefetches' (`prefetch`), what the cut rule needs of them up to the roots
 * (`../cut/groupClosure.ts`), and each streaming page a requested one depends on (`parents`); the
 * root cover is no request (`covers`). An update pays the list of what it is asked and what moved.
 *
 * A requested page's PRIORITY is the highest a request reaching it gives — the GPU's, the larger
 * the more urgent (`../../gpu/core/selection.ts`, `SelectionResult.requests`), a prefetch's above
 * every view's, the nearer its deadline the higher —, through its group closure at its request's
 * priority, and through a lift at one above each streaming page that depends on it — one per hop
 * from streaming page to streaming page, however many groups a page holds —, as long as a priority
 * rises. Only the starts read it, for the pages neither started nor resident (`prioritize`, called
 * by `./queueStarts.ts`): it is walked from the requests that reach one of those alone
 * (`./requestReach.ts`), and on a converged view not at all.
 *
 * `keys` lists the requested streaming pages once each, in the kept walk's order: the order the
 * starts break ties of priority by. Their count is the update's unique requests, what the pool's
 * pressure reads (`./poolPressure.ts`); those it stopped requesting (`left`) move to the end of the
 * streaming's use order (`./streamedPages.ts`).
 */
export function createPageRequests(options: RequestOptions) {
  const r = requestsState(options),
    { kept } = r
  if (options.owner) holdRanks(options.owner, 'requests', (map) => renumberRequests(r, map))
  return joined({
    /** The readbacks `cuts` of the update, the drawn capture's first, and the prefetches — each one
     *  update nearer its deadline, let go once there —: the streaming pages requested follow. */
    take: (cuts: readonly GpuCut[]) => takeRequests(r, cuts),
    /** The priorities of the requested streaming pages that are `missing` — neither started nor
     *  resident —, walked from the requests that reach one alone: read by `priorityOf` until the
     *  next update. */
    prioritize: (missing: (unit: number) => boolean) => prioritizeRequests(r, missing),
    /** Asks packed pages `pages` for the next `updates` updates — at least one, at most
     *  `PREFETCH_UPDATES_MAX` —, the asker drawing them after: each update at
     *  `REQUEST_PRIORITY_MAX` less the updates left, ahead of the views' requests, the nearer the
     *  deadline the higher, or all at `priority` when the asker gives one (kept as it is, from 1 to
     *  `REQUEST_PRIORITY_MAX`). */
    prefetch: (pages: readonly number[], updates: number, priority?: number) =>
      askPrefetch(r, pages, updates, priority),
    /** The streaming pages requested, in the kept walk's order: read up to `count`. */
    get keys() {
      return kept.keys
    },
    /** Unique streaming pages requested, the root cover apart. */
    get count() {
      return kept.count
    },
    /** Whether this update requests streaming page `unit`: one it uses, never a victim. */
    requested: kept.requested,
    /** Whether the requests' closure holds `key`, the root cover's apart. */
    holds: kept.holds,
    /** `unit`'s priority this update, once `prioritize` ranked it; 0 for one it did not. */
    priorityOf: r.table.priorityOf,
    /** The streaming pages the last `prioritize` noted, in the order first noted — every missing
     *  requested one among them —: read up to `rankedCount`, the order the starts break ties of
     *  priority by. */
    get rankedKeys() {
      return r.table.keys
    },
    get rankedCount() {
      return r.table.count
    },
    /** The record that first noted `rankedKeys[at]`, the one it is started by: the same as the
     *  table rebuilt from the whole cut, since every request noting a ranked page is walked, in
     *  order. */
    recordAt: r.table.recordAt,
    /** The streaming pages this update stopped requesting, `leftCount` of them. */
    get left() {
      return kept.left
    },
    get leftCount() {
      return kept.leftCount
    },
    /** What the last update walked. */
    counters: r.counters as Readonly<RequestCounters>,
    get byteLength() {
      return requestBytes(r)
    },
  })
}
