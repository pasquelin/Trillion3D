import type { HostRetentionDelta } from './types.ts'
import { eachRankUrl } from './streamingPins.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import type { RankList } from '../cut/adoption/copyRanks.ts'
import {
  createRankClosures,
  isRank,
  rankWord,
  tableClosures,
  vacateRanks,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'
import { arenaInts, type Ints } from '../../wasm/arenaInts.ts'
import type { SdkWasm } from '../../wasm/sdkWasm.ts'
import { loadedMathBatchModule } from '../decode/batchState.ts'
import { nextPass } from './rankStamps.ts'

/** A list of packed pages the kernel reads where it lives: its list in the arena, and its count. */
export type PackedList = Pick<RankList, 'ints' | 'count'>

/** The catalogue by page (`place`): its packed pages, read live, and the records of the root cover. */
type Catalogue = {
  pages: { readonly length: number }
  recordOf: (packed: number) => Ranked | undefined
  bootstrap: readonly Ranked[]
}

/** The words of the lists' block: the three lists' offsets, then their lengths. */
const LIST_WORDS = 6

/** What the delta keeps: the catalogue's tables, the pass's stamps and marks, all in the arena. */
interface RankPass {
  /** Ranks past the table name no address: they are never marked. */
  capacity: number
  /** The bundles each rank is installed after, as ranks (`./rankClosures.ts`). */
  closures: RankClosures
  /** The pass each rank was last marked in, and the pass its bundles were last walked in. */
  passes: Ints
  closed: Ints
  /** The ranks the pass marks, in marking order: room for every rank of the table. */
  marked: Ints
  pass: number
  /** By page — the packed pages, then a row a record of the root cover —: its rank, and the
   *  bundles of the pages closed from their own (`ownBundles`). */
  rankOf: Ints
  pageStarts: Ints
  pageRanks: Ints
  /** The root cover's list: its rows. */
  bootstrap: Ints
  lists: Ints
  catalogue: Catalogue | undefined
  /** The pages laid out — the packed ones, then the cover's rows —, the packed ones of them, and
   *  the closures' `untabled` they were laid out at. */
  pages: number
  packed: number
  untabled: number
  wasm: SdkWasm | undefined
  difference: ReturnType<typeof createCutDelta>
}

/** The published delta over `difference`. */
const retentionDelta = (difference: RankPass['difference'], urls: readonly string[]) =>
  ({
    urls,
    get entered() {
      return difference.entered
    },
    get exited() {
      return difference.exited
    },
    get enteredCount() {
      return difference.enteredCount
    },
    get exitedCount() {
      return difference.exitedCount
    },
    get held() {
      return difference.ids
    },
    get heldCount() {
      return difference.count
    },
  }) satisfies HostRetentionDelta

/** Whether `rec`'s page is closed from its own bundles: its rank untabled, past the table or none. */
function ownBundles(r: RankPass, tabled: Int32Array, rec: Ranked) {
  const rank = rec.requestIndex
  return !(isRank(rank) && rank < r.capacity && tabled[rank])
}

/**
 * The tables by page laid out, from the packed pages the last one left — all of them when a rank
 * they hold has left the rank table since, whose pages are closed from their own bundles from then
 * on —, then a row a record of the root cover, which its list names. Made when the catalogue opens,
 * grows or its cover changes, never in a frame.
 */
function layOut(r: RankPass) {
  const c = r.catalogue
  if (!c || !r.capacity) return
  const packed = c.pages.length,
    cover = c.bootstrap.length
  const kept = r.untabled === r.closures.untabled ? Math.min(r.packed, packed) : 0,
    base = kept ? r.pageStarts.view[kept] : 0
  let tabled = r.closures.tabled.view,
    total = base
  for (let p = kept; p < packed; p++) {
    const rec = c.recordOf(p)
    if (rec && ownBundles(r, tabled, rec)) total += rec.dependencies?.length ?? 0
  }
  r.rankOf.fit(packed + cover, kept)
  r.pageStarts.fit(packed + cover + 1, kept + 1)
  r.pageRanks.fit(total, base)
  r.bootstrap.fit(cover)
  // Read once every list holds its room: a list given room may move the others' views.
  tabled = r.closures.tabled.view
  const rankOf = r.rankOf.view,
    starts = r.pageStarts.view,
    ranks = r.pageRanks.view,
    rows = r.bootstrap.view
  let at = (starts[kept] = base)
  for (let p = kept; p < packed; p++) {
    const rec = c.recordOf(p)
    rankOf[p] = rec ? rankWord(rec) : -1
    const dependencies = rec && ownBundles(r, tabled, rec) ? rec.dependencies : undefined
    if (dependencies)
      for (let k = 0; k < dependencies.length; k++) ranks[at++] = rankWord(dependencies[k])
    starts[p + 1] = at
  }
  for (let i = 0; i < cover; i++) {
    rankOf[packed + i] = rankWord(c.bootstrap[i])
    starts[packed + i + 1] = at
    rows[i] = packed + i
  }
  r.pages = packed + cover
  r.packed = packed
  r.untabled = r.closures.untabled
}

/** The rows of the `count` packed pages from `base` on, whose records are others now. Laid out whole
 *  where one of them is closed from its own bundles, or was: the rows behind it move. Whether it
 *  was: every other row is then read again too. */
function repage(r: RankPass, base: number, count: number) {
  const c = r.catalogue
  // Those past the pages laid out are the next layout's.
  const end = Math.min(base + count, r.packed)
  if (!c || !r.capacity || base >= end) return false
  const { view: starts } = r.pageStarts,
    { view: tabled } = r.closures.tabled
  let moves = starts[base] !== starts[end] || r.untabled !== r.closures.untabled
  for (let p = base; p < end && !moves; p++) {
    const rec = c.recordOf(p)
    moves = !!rec?.dependencies?.length && ownBundles(r, tabled, rec)
    r.rankOf.view[p] = rec ? rankWord(rec) : -1
  }
  if (!moves) return false
  r.packed = 0
  layOut(r)
  return true
}

/** The tables of `count` ranks at least, the ranks of `records` tabled, then the pages laid out
 *  again on them. The stamps are kept; a rank added starts with none. */
function growPass(r: RankPass, count: number, records: readonly Ranked[]) {
  const held = r.capacity
  r.capacity = Math.max(held, count)
  tableClosures(r.closures, records, r.capacity)
  if (!r.capacity) return
  r.wasm ??= loadedMathBatchModule()
  r.passes.fit(r.capacity, held)
  r.closed.fit(r.capacity, held)
  r.marked.fit(r.capacity)
  r.lists.fit(LIST_WORDS)
  layOut(r)
}

/** One pass of the kernel over the cover's list, `shown` and `cut`, where they live: the ranks it
 *  marks, then their difference with the set held. */
function markPass(r: RankPass, shown: PackedList, cut: PackedList) {
  const wasm = r.wasm
  if (!wasm || !r.pages) return r.difference.apply(r.marked.view, 0)
  // A packed page past those laid out would be read as a row of the root cover: refused by name.
  const packed = r.catalogue!.pages.length
  if (packed !== r.packed)
    throw new Error(`RANKS_LAYOUT_STALE: ${packed} packed pages, ${r.packed} laid out`)
  const pass = (r.pass = nextPass(r.pass, r.passes, r.closed)),
    cover = r.pages - r.packed
  const lists = r.lists.view
  lists[0] = r.bootstrap.offset
  lists[1] = shown.ints.offset
  lists[2] = cut.ints.offset
  lists[3] = cover
  lists[4] = shown.count
  lists[5] = cut.count
  const { starts, ranks, tabled } = r.closures,
    at = r.lists.offset
  const count = wasm.ranks_mark(
    r.rankOf.offset,
    r.pages,
    starts.offset,
    ranks.offset,
    tabled.offset,
    r.pageStarts.offset,
    r.pageRanks.offset,
    at,
    at + 3 * Int32Array.BYTES_PER_ELEMENT,
    r.passes.offset,
    r.closed.offset,
    pass,
    r.capacity,
    r.marked.offset,
  )
  r.difference.apply(r.marked.view, count)
}

/** The pass of no rank: its lists in the arena, holding no room until the catalogue gives some. */
const createRankPass = (): RankPass => ({
  capacity: 0,
  closures: createRankClosures(arenaInts),
  passes: arenaInts(),
  closed: arenaInts(),
  marked: arenaInts(),
  pass: 0,
  rankOf: arenaInts(),
  pageStarts: arenaInts(),
  pageRanks: arenaInts(),
  bootstrap: arenaInts(),
  lists: arenaInts(),
  catalogue: undefined,
  pages: 0,
  packed: 0,
  untabled: 0,
  wasm: undefined,
  difference: createCutDelta(),
})

/**
 * The set of request ranks an image keeps, held from one image to the next and published as a delta.
 *
 * The ranks a pass keeps — the root cover's, the shown list's, the cut's, then the bundles each page
 * of the cut is installed after — are marked by the SDK module's kernel (`ranks_mark`,
 * `page-codec-wasm/src/ranks.rs`) on integer tables that live in its arena: the rank table
 * (`./rankClosures.ts`), each packed page's rank, the bundles of the pages closed from their own,
 * and the lists where the engine holds them — the cover's rows, the shown pages' packed ranks, the
 * asked cut's held list. Nothing is copied in a frame, no record is read, and the one difference
 * of the engine (`../cut/adoption/delta.ts`) names what entered and what left from the marked
 * list. The tables are made when the catalogue opens (`place`), grows (`grow`) or its cover
 * changes (`layOut`), never in a frame. A catalogue of no rank keeps none, and asks no module.
 */
export function createHostRankDelta(
  requestCount: number,
  urls: readonly string[],
  records: readonly Ranked[],
) {
  const r = createRankPass()
  growPass(r, requestCount, records)
  const delta = retentionDelta(r.difference, urls)
  return {
    /** Extends a mounted catalogue without changing ranks or the address table's identity: the
     *  ranks of `records`, the ones it adds, are tabled. */
    grow: (count: number, records: readonly Ranked[]) => growPass(r, count, records),
    /** The catalogue by page from now on: `pages` packed, each `recordOf`'s, both read live, and
     *  the root cover's records `bootstrap`, a list the session rewrites in place. */
    place(
      pages: Catalogue['pages'],
      recordOf: Catalogue['recordOf'],
      bootstrap: readonly Ranked[],
    ) {
      r.catalogue = { pages, recordOf, bootstrap }
      r.packed = 0
      layOut(r)
    },
    /** The packed pages grew, or the cover changed: the tables by page follow them — laid out
     *  `whole` where a compaction of the session's ranks renumbered the packed pages
     *  (`../../placement/ranks/compactSession.ts`), those laid out before naming other pages now. */
    layOut(whole = false) {
      if (whole) r.packed = 0
      layOut(r)
    },
    /** The `count` packed pages from `base` on name other records now: an HLOD actor's came or went
     *  (`../../frame/prepare/lateActors.ts`). Whether every page was laid out again for them. */
    repage: (base: number, count: number) => repage(r, base, count),
    /** A pass: what the image keeps of the cover, `shown` and `cut` — packed pages, `cut` the
     *  list whose pages' bundles are kept too —, and the delta: what entered, what left. */
    retain(shown: PackedList, cut: PackedList): HostRetentionDelta {
      markPass(r, shown, cut)
      return delta
    },
    /** Whether the published set holds `rank`: its page retained by the streamer until a pass
     *  lets it go, what a compaction gives back no rank of (`../../placement/ranks/compactKeys.ts`). */
    holds: (rank: number) => r.difference.has(rank),
    /** `ranks`, which a compaction gave back, vacant in the rank table: the growth that ranks a
     *  request at one again tables it for that request's bundles (`vacateRanks`). */
    giveBack: (ranks: readonly number[]) => vacateRanks(r.closures, ranks),
    /** The already-published set, without walking anything: the image keeps what it kept. */
    hold(): HostRetentionDelta {
      r.difference.hold()
      return delta
    },
    /** Every table given back to the arena: the session is gone. */
    release() {
      const { starts, ranks, tabled } = r.closures
      for (const ints of [starts, ranks, tabled, r.passes, r.closed, r.marked]) ints.release()
      for (const ints of [r.rankOf, r.pageStarts, r.pageRanks, r.bootstrap, r.lists]) ints.release()
      r.wasm = undefined
    },
  }
}

/** Hands `streamer` the ranks an engine retains — the delta applied before another read of the
 *  engine can turn it into an empty one —, then `visit` each address they hold. */
export function retainHeldUrls(
  streamer: { retainRanks(ranks: HostRetentionDelta): void },
  ranks: HostRetentionDelta,
  visit: (url: string) => void,
) {
  streamer.retainRanks(ranks)
  eachRankUrl(ranks.urls, ranks.held, ranks.heldCount, visit)
}
