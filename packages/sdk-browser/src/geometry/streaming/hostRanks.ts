import type { HostRetentionDelta } from './types.ts'
import { eachRankUrl } from './streamingPins.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { createRankClosures, tableClosures, vacateRanks, type Ranked } from './rankClosures.ts'
import { arenaInts } from '../../wasm/arenaInts.ts'
import { loadedMathBatchModule } from '../decode/batchState.ts'
import { nextPass } from './rankStamps.ts'
import {
  createRankRows,
  forgetRows,
  layOut,
  repage,
  rowList,
  type Catalogue,
  type PackedList,
  type RankPass,
} from './rankPages.ts'

/** The words of the lists' block: the three lists' offsets, then their lengths. */
const LIST_WORDS = 6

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
  if (!wasm || !r.catalogue) return r.difference.apply(r.marked.view, 0)
  // A layout the module refused, whose ranks left the rank table since: asked again, or refused by name.
  if (r.untabled !== r.closures.untabled) layOut(r)
  // A packed page past those laid out would be read as a row of the root cover: refused by name.
  const packed = r.catalogue.pages.length
  if (packed !== r.packed)
    throw new Error(`RANKS_LAYOUT_STALE: ${packed} packed pages, ${r.packed} laid out`)
  const { cover } = r
  if (!(r.rows.count + cover)) return r.difference.apply(r.marked.view, 0)
  const pass = (r.pass = nextPass(r.pass, r.passes, r.closed)),
    shownRows = rowList(r, shown, r.shownRows),
    cutRows = rowList(r, cut, r.cutRows)
  const lists = r.lists.view
  lists[0] = r.bootstrap.offset
  lists[1] = shownRows.offset
  lists[2] = cutRows.offset
  lists[3] = cover
  lists[4] = shown.count
  lists[5] = cut.count
  const { starts, ranks, tabled } = r.closures,
    at = r.lists.offset
  const count = wasm.ranks_mark(
    r.rankOf.offset,
    r.rows.count + cover,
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
  rows: createRankRows(),
  rankOf: arenaInts(),
  pageStarts: arenaInts(),
  pageRanks: arenaInts(),
  bootstrap: arenaInts(),
  lists: arenaInts(),
  shownRows: arenaInts(),
  cutRows: arenaInts(),
  catalogue: undefined,
  cover: 0,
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
 * (`./rankClosures.ts`), the rank of each page of a primitive, whose placements share its rows
 * (`./rankPages.ts`), the bundles of the pages closed from their own, and the lists where the engine
 * holds them — the cover's rows, the shown pages' packed ranks, the asked cut's held list —, the last
 * two written as rows where placements share some. No record is read in a frame, and the one
 * difference of the engine (`../cut/adoption/delta.ts`) names what entered and what left from the
 * marked list. The tables are made when the catalogue opens (`place`), grows (`grow`) or its cover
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
      forgetRows(r)
      layOut(r)
    },
    /** The packed pages grew, or the cover changed: the tables by page follow them — laid out
     *  `whole` where a compaction of the session's ranks renumbered the packed pages
     *  (`../../placement/ranks/compactSession.ts`), those laid out before naming other pages now. */
    layOut(whole = false) {
      if (whole) forgetRows(r)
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
      for (const ints of [r.shownRows, r.cutRows]) ints.release()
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
