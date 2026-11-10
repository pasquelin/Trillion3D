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
import type { PageUnits } from './pageUnits.ts'

/** The highest priority a lift hands: a u32's. */
const PRIORITY_MAX = 0xffffffff

/** The updates a prefetch asks its pages for at most, whatever its asker names: a wrong count
 *  never keeps one for good. */
const PREFETCH_UPDATES_MAX = 30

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
type Streaming = {
  keyOf: (rec: PageRec) => number
  /** The streaming pages of the catalogue: the one of a key, the keys and the records of one, how
   *  many (`./pageUnits.ts`). */
  units: Pick<PageUnits, 'of' | 'keys' | 'records' | 'count'>
  /** The streaming pages a streaming page depends on (`./queueHold.ts`, `createUnitParents`). */
  parents: (unit: number) => readonly number[]
  /** True for a key of the root cover. */
  covers: (key: number) => boolean
}

/** The last epoch an update takes before the stamps start again: the one above it, a lift's, still
 *  fits a u32. */
const EPOCH_MAX = 0xfffffffc

/** The streaming pages requested in one update: each once, in the order first requested
 *  (`keys`, the first `count`), and beside each the record it was first requested by. Its priority
 *  and stamp are dense by streaming page — 8 bytes each of the catalogue, never of its placements —,
 *  and a page's priority is read only while its stamp names this update: a new update forgets the
 *  last by a count, no table cleared nor hashed. */
type RequestRecords = {
  /** Each streaming page's priority, a u32: this update's where `stamp` names it. */
  priority: Uint32Array
  /** The update each streaming page was last requested in: its `epoch` — even —, or one above it
   *  while a lift holds the page, so a hop back onto it ends the lift. */
  stamp: Uint32Array
  epoch: number
  keys: Int32Array
  count: number
  records: PageRec[]
}

/** `unit`'s priority this update, 0 for one it does not request. */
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

/** Streaming page `unit`, first requested by `rec`, joins the table. */
function addUnit(t: RequestRecords, s: Streaming, unit: number, rec: PageRec) {
  if (unit >= t.stamp.length) holdUnits(t, Math.max(unit + 1, s.units.count))
  t.stamp[unit] = t.epoch
  t.keys = resized(t.keys, t.count + 1)
  t.records[t.count] = rec
  t.keys[t.count++] = unit
}

/** `rec` requested at `asked`: its streaming page joins the table and is raised to `asked`. */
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
    if (above <= held || t.stamp[parent] === lifting || s.covers(s.units.keys(parent)[0])) continue
    if (held === 0) {
      const rec = s.units.records(parent).find(hasPage)
      if (!rec) continue
      addUnit(t, s, parent, rec)
    }
    t.priority[parent] = above
    liftUnit(t, s, parent, above)
  }
  t.stamp[unit] = t.epoch
}

/** The table of one update's requests: `note` raises a page to the priority asked, `liftRequested`
 *  raises what every page asked depends on, a hop a streaming page. */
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
    /** A new update: nothing requested — the stamps of the last name another epoch. Wrapped, every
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
    /** What every page asked depends on, a hop a streaming page: each requested one, as it
     *  stands. Those a lift adds are lifted by it, in turn: only the ones asked so far are walked. */
    liftRequested() {
      const requested = t.count
      for (let at = 0; at < requested; at++) liftUnit(t, s, t.keys[at], t.priority[t.keys[at]])
    },
    get keys() {
      return t.keys
    },
    recordAt: (at: number) => t.records[at],
    get count() {
      return t.count
    },
    requested: (unit: number) => priorityIn(t, unit) !== 0,
    priorityOf: (unit: number) => priorityIn(t, unit),
    get byteLength() {
      return byteLengths(t.priority, t.stamp, t.keys) + t.records.length * 8
    },
  })
}

type RequestTable = ReturnType<typeof createRequestTable>

/** The records the views' readbacks `cuts` ask for, each noted at its request's priority. */
function noteCuts(
  recordOf: (page: number) => PageRec | undefined,
  table: RequestTable,
  cuts: readonly GpuCut[],
) {
  for (const { result } of cuts) {
    const { pages, counts, priorities } = result.requests
    for (let i = 0; i < pages.length; i++) {
      const asked = Math.max(1, priorities[i] >>> 0),
        named = Math.max(1, counts[i] | 0)
      for (let k = 0; k < named; k++) {
        const rec = recordOf(pages[i] + k)
        if (rec) table.note(rec, asked)
      }
    }
  }
}

/** The prefetches noted, each one update nearer its deadline. */
function notePrefetches(
  recordOf: (page: number) => PageRec | undefined,
  table: RequestTable,
  prefetches: Prefetch[],
) {
  for (const ask of prefetches) {
    const asked = ask.priority ?? REQUEST_PRIORITY_MAX - ask.left
    ask.left--
    ask.ranks.fill(asked)
    for (const id of ask.pages) {
      const rec = recordOf(id)
      if (rec) table.note(rec, asked)
    }
  }
}

/** The requests of `cuts`, the readbacks of the update, the drawn capture's first, then the
 *  prefetches' — each one update nearer its deadline, let go once there —, then what they
 *  depend on. */
function takeRequests(
  recordOf: (page: number) => PageRec | undefined,
  table: RequestTable,
  closure: Pick<GroupClosure, 'closeOver'>,
  prefetches: Prefetch[],
  cuts: readonly GpuCut[],
) {
  table.clear()
  noteCuts(recordOf, table, cuts)
  notePrefetches(recordOf, table, prefetches)
  for (const { result } of cuts) {
    const { pages, priorities } = result.requests
    closure.closeOver(pages, table.visit, priorities)
  }
  for (const ask of prefetches) closure.closeOver(ask.pages, table.visit, ask.ranks)
  table.liftRequested()
  // Those whose updates are spent let go, the others kept in their order, in place.
  let kept = 0
  for (const ask of prefetches) if (ask.left > 0) prefetches[kept++] = ask
  prefetches.length = kept
}

/**
 * THE REQUESTS OF ONE UPDATE, by STREAMING PAGE — the unit the residency streams
 * (`./pageUnits.ts`) —: the streaming pages of the leaves the views' readbacks ask for — a request
 * names a leaf's first page and how many pages it takes from there, every one asked, whichever
 * streaming page it lies in —, each at the highest priority a request of one of its pages takes — the GPU's, the larger the more
 * urgent (`../../gpu/core/selection.ts`, `SelectionResult.requests`) —; then the prefetches
 * (`prefetch`), each page at the highest priority a request takes less the updates left before
 * its asker draws it — above every view's, the nearer the deadline the higher —; then what they
 * all depend on: each group a request's cut rule needs, up to the roots, at its request's priority
 * (`../cut/groupClosure.ts`, `closeOver`), and each streaming page a requested one depends on at
 * one above it — one per hop from streaming page to streaming page, however many groups a page
 * holds —, and theirs in turn, as long as a priority rises (`lift`). The root cover is no
 * request: it is held apart (`covers`).
 *
 * `keys` lists the streaming pages once each, the views' requests first, in their readbacks'
 * order, then the prefetches', then what they depend on, in the walks' order: the order the
 * streaming moves them to the end of its use order (`./streamedPages.ts`). Their count is the
 * update's unique requests, what the pool's pressure reads (`./poolPressure.ts`). The priorities
 * are dense by streaming page, 8 bytes each of the catalogue's — never of its placements —, so no
 * request is hashed; the lists follow the requests.
 */
export function createPageRequests(
  options: Streaming & {
    packedPages: PageList
    closure: Pick<GroupClosure, 'closeOver'>
  },
) {
  const { closure } = options
  const { recordOf } = createPageCatalogue(options.packedPages)
  const table = createRequestTable(options)
  /** The prefetches still asking, in the order asked. */
  const prefetches: Prefetch[] = []
  return joined({
    /** The requests of `cuts`, the readbacks of the update, the drawn capture's first, then the
     *  prefetches' — each one update nearer its deadline, let go once there —, then what they
     *  depend on. */
    take: (cuts: readonly GpuCut[]) => takeRequests(recordOf, table, closure, prefetches, cuts),
    /** Asks packed pages `pages` for the next `updates` updates — at least one, at most
     *  `PREFETCH_UPDATES_MAX` —, the asker drawing them after: each update at
     *  `REQUEST_PRIORITY_MAX` less the updates left, ahead of the views' requests, the nearer the
     *  deadline the higher, or all at `priority` when the asker gives one (kept as it is, from 1 to
     *  `REQUEST_PRIORITY_MAX`). */
    prefetch(pages: readonly number[], updates: number, priority?: number) {
      const left = clamp(updates, 1, PREFETCH_UPDATES_MAX)
      const given =
        priority === undefined ? undefined : clamp(Math.floor(priority), 1, REQUEST_PRIORITY_MAX)
      const ask = { pages, left, ranks: new Uint32Array(pages.length), priority: given }
      prefetches.push(ask)
      return ask as { readonly left: number }
    },
    /** The streaming pages requested, in the order above: read up to `count`. */
    get keys() {
      return table.keys
    },
    /** The record the streaming page at place `at` was first requested by. */
    recordAt: table.recordAt,
    /** Unique streaming pages requested, the root cover apart. */
    get count() {
      return table.count
    },
    /** Whether this update requests streaming page `unit`: one it uses, never a victim. */
    requested: table.requested,
    /** `unit`'s priority this update, 0 for one it does not request. */
    priorityOf: table.priorityOf,
    /** Bytes of its tables: 8 a streaming page, then bounded by the requests and the prefetches
     *  asking. */
    get byteLength() {
      let asking = 0
      for (const ask of prefetches) asking += ask.pages.length * 8 + ask.ranks.byteLength
      return table.byteLength + asking
    },
  })
}
