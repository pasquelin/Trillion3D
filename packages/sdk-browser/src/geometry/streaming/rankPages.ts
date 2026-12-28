// The tables by page of the retained ranks (`./hostRanks.ts`): each packed page's rank and the bundles
// of the pages closed from their own, laid out as the catalogue opens, grows or changes its cover.
import type { createCutDelta } from '../cut/adoption/delta.ts'
import type { Ints } from '../../wasm/arenaInts.ts'
import type { SdkWasm } from '../../wasm/sdkWasm.ts'
import { isRank, rankWord, type RankClosures, type Ranked } from './rankClosures.ts'

/** Hands `visit` the pages of each root from a packed page on, and the packed page they start at
 *  (`../selection/catalogue.ts`): the placements of a primitive share one array. */
type EachRoot = (from: number, visit: (pages: readonly Ranked[], base: number) => void) => void

/** The catalogue by page (`place`): its packed pages, read live, and the records of the root cover. */
export type Catalogue = {
  pages: { readonly length: number; eachRoot?: EachRoot }
  recordOf: (packed: number) => Ranked | undefined
  bootstrap: readonly Ranked[]
}

/** What the delta keeps: the catalogue's tables, the pass's stamps and marks, all in the arena. */
export interface RankPass {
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

/** Whether `rec`'s page is closed from its own bundles: its rank untabled, past the table or none. */
function ownBundles(r: RankPass, tabled: Int32Array, rec: Ranked) {
  const rank = rec.requestIndex
  return !(isRank(rank) && rank < r.capacity && tabled[rank])
}

/** A run of packed pages, `from` to `end`: the pages of a root, whose rows are those of the run from
 *  `like` on where an earlier root of the layout has the same pages. */
type PageRun = { from: number; end: number; like?: number }

/** The runs of the catalogue's packed pages from `kept` on, a root each. */
function pageRuns({ pages }: Catalogue, kept: number) {
  const packed = pages.length,
    runs: PageRun[] = [],
    first = new Map<readonly Ranked[], number>()
  pages.eachRoot?.(kept, (rows, base) => {
    if (!rows.length) return
    const last = runs.at(-1)
    if (last) last.end = base
    runs.push({ from: Math.max(base, kept), end: packed, like: first.get(rows) })
    if (base >= kept && !first.has(rows)) first.set(rows, base)
  })
  return pages.eachRoot ? runs : [{ from: kept, end: packed }]
}

/** The rows of packed pages `from` to `end` read off their records, their own bundles from `at` on;
 *  returns where the next row's start. */
function readRows(r: RankPass, c: Catalogue, { from, end }: PageRun, at: number) {
  const tabled = r.closures.tabled.view,
    rankOf = r.rankOf.view,
    starts = r.pageStarts.view,
    ranks = r.pageRanks.view
  for (let p = from; p < end; p++) {
    const rec = c.recordOf(p)
    rankOf[p] = rec ? rankWord(rec) : -1
    const dependencies = rec && ownBundles(r, tabled, rec) ? rec.dependencies : undefined
    if (dependencies)
      for (let k = 0; k < dependencies.length; k++) ranks[at++] = rankWord(dependencies[k])
    starts[p + 1] = at
  }
  return at
}

/** The rows of a run whose pages are those from `like` on, laid out: copied, no record read. */
function copyRows(r: RankPass, { from, end }: PageRun, like: number, at: number) {
  const starts = r.pageStarts.view,
    count = end - from,
    base = starts[like],
    own = starts[like + count] - base
  r.rankOf.view.copyWithin(from, like, like + count)
  if (!own) starts.fill(at, from + 1, end + 1)
  else {
    r.pageRanks.view.copyWithin(at, base, base + own)
    for (let k = 1; k <= count; k++) starts[from + k] = starts[like + k] - base + at
  }
  return at + own
}

/** How many bundles the pages of `runs` closed from their own hold: each run's counted once. */
function ownBundleCount(r: RankPass, c: Catalogue, runs: readonly PageRun[]) {
  const tabled = r.closures.tabled.view,
    counted = new Map<number, number>()
  let total = 0
  for (const { from, end, like } of runs) {
    let own = like === undefined ? 0 : counted.get(like)!
    if (like === undefined) {
      for (let p = from; p < end; p++) {
        const rec = c.recordOf(p)
        if (rec && ownBundles(r, tabled, rec)) own += rec.dependencies?.length ?? 0
      }
      counted.set(from, own)
    }
    total += own
  }
  return total
}

/**
 * The tables by page laid out, from the packed pages the last one left — all of them when a rank
 * they hold has left the rank table since, whose pages are closed from their own bundles from then
 * on —, then a row a record of the root cover, which its list names. Made when the catalogue opens,
 * grows or its cover changes, never in a frame. The records are read once a primitive, its other
 * placements' rows copied: thousands of placements of a mesh of thousands of pages, each read,
 * held the page's thread for seconds as they joined (#1606).
 */
export function layOut(r: RankPass) {
  const c = r.catalogue
  if (!c || !r.capacity) return
  const packed = c.pages.length,
    cover = c.bootstrap.length
  const kept = r.untabled === r.closures.untabled ? Math.min(r.packed, packed) : 0,
    base = kept ? r.pageStarts.view[kept] : 0,
    runs = pageRuns(c, kept)
  const total = base + ownBundleCount(r, c, runs)
  r.rankOf.fit(packed + cover, kept)
  r.pageStarts.fit(packed + cover + 1, kept + 1)
  r.pageRanks.fit(total, base)
  r.bootstrap.fit(cover)
  // Read once every list holds its room: a list given room may move the others' views.
  const rankOf = r.rankOf.view,
    starts = r.pageStarts.view,
    rows = r.bootstrap.view
  let at = (starts[kept] = base)
  for (const run of runs)
    at = run.like === undefined ? readRows(r, c, run, at) : copyRows(r, run, run.like, at)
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
export function repage(r: RankPass, base: number, count: number) {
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
