// The tables of the retained ranks by page (`./hostRanks.ts`): each page's request rank, and the bundles
// of the pages closed from their own. A row a page of a PRIMITIVE, not a row a packed page: the
// placements of a primitive share one array of pages, so they share its rows, and each names them by
// one shift. A row a packed page weighed eight bytes a page of a placement — sixteen thousand
// placements of a mesh of thirteen thousand pages, 1.7 GB the module refused (#1606). Laid out as the
// catalogue opens, grows or changes its cover, never in a frame.
import type { createCutDelta } from '../cut/adoption/delta.ts'
import type { RankList } from '../cut/adoption/copyRanks.ts'
import { heapInts, type Ints } from '../../wasm/arenaInts.ts'
import type { SdkWasm } from '../../wasm/sdkWasm.ts'
import { rootOfPacked, type PlacementIndex } from '../selection/placements.ts'
import { isRank, rankWord, type RankClosures, type Ranked } from './rankClosures.ts'

/** A list of packed pages the kernel reads where it lives: its list in the arena, and its count. */
export type PackedList = Pick<RankList, 'ints' | 'count'>

/** The roots of the catalogue, and the index of their packed pages (`../selection/catalogue.ts`). */
type Placed = {
  readonly roots: readonly { readonly pages: readonly Ranked[] }[]
  readonly index: PlacementIndex
}

/** The catalogue by page (`place`): its packed pages, read live, and the records of the root cover. A
 *  list that places no root is one block, a row a packed page. */
export type Catalogue = {
  pages: { readonly length: number; readonly placed?: Placed }
  recordOf: (packed: number) => Ranked | undefined
  bootstrap: readonly Ranked[]
}

/** The rows of an array of pages, from `row` on, and how many roots draw them. */
type Block = { row: number; pages: readonly Ranked[]; uses: number }

/** Which rows each root draws. */
export type RankRows = {
  /** By array of pages, and by root: its block; none for a root of no page. */
  byPages: Map<readonly Ranked[], Block>
  byRoot: (Block | undefined)[]
  /** By root: the row of its first page less its packed base. */
  shift: Ints
  /** Whether two roots share a block: else a packed page is its own row, and a list is read as is. */
  shared: boolean
  /** The rows laid out, the cover's behind them left out. */
  count: number
}

/** The rows of no root. */
export const createRankRows = (): RankRows => ({
  byPages: new Map(),
  byRoot: [],
  shift: heapInts(),
  shared: false,
  count: 0,
})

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
  /** Which rows each root draws, and by row — the primitives' pages, then a row a record of the root
   *  cover —: its rank, and the bundles of the pages closed from their own (`ownBundles`). */
  rows: RankRows
  rankOf: Ints
  pageStarts: Ints
  pageRanks: Ints
  /** The root cover's list: its rows. */
  bootstrap: Ints
  lists: Ints
  catalogue: Catalogue | undefined
  /** The shown list and the cut as rows, where a block is shared (`rowList`). */
  shownRows: Ints
  cutRows: Ints
  /** The rows of the root cover laid out, the packed pages, and the closures' `untabled` they were laid out at. */
  cover: number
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

/** A run of rows to write: `count` of them from `row` on, the `i`-th that of `recordOf(i)`. */
type Run = { row: number; count: number; recordOf: (i: number) => Ranked | undefined }

/** The `rows` of the roots that joined since `kept` packed pages were laid out: a block a new array of
 *  pages, to write; the block an array has already, for the rest. O(roots that joined). */
function placeRoots(rows: RankRows, { pages, recordOf }: Catalogue, kept: number): Run[] {
  const { placed } = pages
  if (!placed) {
    rows.count = pages.length
    return [{ row: kept, count: pages.length - kept, recordOf: (i) => recordOf(kept + i) }]
  }
  const { roots, index } = placed,
    first = rows.byRoot.length,
    runs: Run[] = []
  rows.shift.fit(index.baseOfRoot.length, first)
  const shift = rows.shift.view
  for (let root = first; root < index.baseOfRoot.length; root++) {
    const own = roots[root].pages
    let block = rows.byPages.get(own)
    if (block) {
      block.uses++
      rows.shared = true
    } else if (own.length) {
      rows.byPages.set(own, (block = { row: rows.count, pages: own, uses: 1 }))
      runs.push({ row: rows.count, count: own.length, recordOf: (i) => own[i] })
      rows.count += own.length
    }
    rows.byRoot[root] = block
    shift[root] = block ? block.row - index.baseOfRoot[root] : 0
  }
  return runs
}

/** How many bundles the pages of `runs` closed from their own hold. */
function ownBundleCount(r: RankPass, runs: readonly Run[]) {
  const tabled = r.closures.tabled.view
  let total = 0
  for (const { count, recordOf } of runs)
    for (let i = 0; i < count; i++) {
      const rec = recordOf(i)
      if (rec && ownBundles(r, tabled, rec)) total += rec.dependencies?.length ?? 0
    }
  return total
}

/** The rows of `runs` read off their records, their own bundles from `at` on; returns their end. */
function writeRows(r: RankPass, runs: readonly Run[], at: number) {
  const tabled = r.closures.tabled.view,
    rankOf = r.rankOf.view,
    starts = r.pageStarts.view,
    ranks = r.pageRanks.view
  for (const { row, count, recordOf } of runs)
    for (let i = 0; i < count; i++) {
      const rec = recordOf(i)
      rankOf[row + i] = rec ? rankWord(rec) : -1
      const dependencies = rec && ownBundles(r, tabled, rec) ? rec.dependencies : undefined
      if (dependencies)
        for (let k = 0; k < dependencies.length; k++) ranks[at++] = rankWord(dependencies[k])
      starts[row + i + 1] = at
    }
  return at
}

/** The roots placed in `rows` from root `first` on taken back: `count` rows laid out, `shared` as they
 *  were. */
function unplaceRoots(rows: RankRows, first: number, count: number, shared: boolean) {
  for (const block of rows.byRoot.splice(first))
    if (block && !--block.uses) rows.byPages.delete(block.pages)
  rows.count = count
  rows.shared = shared
}

/** Nothing laid out: the next layout writes every row. */
export function forgetRows(r: RankPass) {
  r.rows = createRankRows()
  r.packed = 0
}

/** Room for `count` rows, `cover` of them the root cover's, and `own` bundles of the pages', the
 *  `laid` rows and the cover the tables hold carried over: whole still where the module refuses it. */
function reserve(r: RankPass, count: number, cover: number, own: number, laid: number) {
  const held = laid + r.cover
  r.pageRanks.fit(own, laid ? r.pageStarts.view[laid] : 0)
  r.rankOf.fit(count, held)
  r.pageStarts.fit(count + 1, held + 1)
  r.bootstrap.fit(cover, r.cover)
}

/**
 * The tables by page laid out, from the roots the last one left — whole when a rank they hold has
 * left the rank table since, whose pages are closed from their own bundles from then on —, then a
 * row a record of the root cover, which its list names. O(pages of the primitives that joined +
 * roots that joined + cover). Where the module refuses the room, the tables stay as they were and the
 * refusal is thrown: the session goes on without what joined, and the next layout takes it.
 */
export function layOut(r: RankPass) {
  const c = r.catalogue
  if (!c || !r.capacity) return
  const packed = c.pages.length,
    cover = c.bootstrap.length,
    whole = r.untabled !== r.closures.untabled || r.packed > packed,
    laid = r.rows.count,
    rows = whole ? createRankRows() : r.rows
  const { count: kept, shared } = rows,
    first = rows.byRoot.length,
    base = kept ? r.pageStarts.view[kept] : 0,
    runs = placeRoots(rows, c, whole ? 0 : r.packed),
    total = rows.count
  try {
    reserve(r, total + cover, cover, base + ownBundleCount(r, runs), laid)
  } catch (refused) {
    if (!whole) unplaceRoots(rows, first, kept, shared)
    throw refused
  }
  r.rows = rows
  // Read once every list holds its room: a list given room may move the others' views.
  const starts = r.pageStarts.view
  starts[kept] = base
  starts.fill(writeRows(r, runs, base), total, total + cover + 1)
  for (let i = 0; i < cover; i++) {
    r.rankOf.view[total + i] = rankWord(c.bootstrap[i])
    r.bootstrap.view[i] = total + i
  }
  r.cover = cover
  r.packed = packed
  r.untabled = r.closures.untabled
}

/** The first row of the packed pages from `base` on, whose root reads other pages now where the
 *  layout holds others; none where its block must be laid out again: another root still reads what
 *  it held, or a block holds these pages already. */
function repagedRow({ rows }: RankPass, { roots, index }: Placed, base: number) {
  const root = rootOfPacked(index, base),
    block = rows.byRoot[root]!,
    { pages } = roots[root]
  if (block.pages === pages) return block.row
  const alone =
    block.uses === 1 || roots.every((o, i) => rows.byRoot[i] !== block || o.pages === pages)
  if (!alone || rows.byPages.has(pages)) return undefined
  rows.byPages.delete(block.pages)
  rows.byPages.set(pages, block)
  block.pages = pages
  return block.row
}

/** The rows of the `count` packed pages from `base` on — a root's —, whose records are others now.
 *  Laid out whole where one of them is closed from its own bundles, or was: the rows behind it move.
 *  Whether it was: every other row is then read again too. */
export function repage(r: RankPass, base: number, count: number) {
  const c = r.catalogue
  // Those past the pages laid out are the next layout's.
  const end = Math.min(base + count, r.packed)
  if (!c || !r.capacity || base >= end) return false
  const { placed } = c.pages,
    row = placed ? repagedRow(r, placed, base) : base,
    { view: starts } = r.pageStarts,
    { view: tabled } = r.closures.tabled
  let moves =
    row === undefined ||
    starts[row] !== starts[row + end - base] ||
    r.untabled !== r.closures.untabled
  for (let p = base; p < end && !moves; p++) {
    const rec = c.recordOf(p)
    moves = !!rec?.dependencies?.length && ownBundles(r, tabled, rec)
    r.rankOf.view[row! + p - base] = rec ? rankWord(rec) : -1
  }
  if (!moves) return false
  forgetRows(r)
  layOut(r)
  return true
}

/** Where the kernel reads `list` as rows: the list itself while no two roots share a block, else its
 *  rows written into `out`. A cut lists a root's pages together: the root is looked for as it changes. */
export function rowList({ rows, catalogue }: RankPass, { ints, count }: PackedList, out: Ints) {
  if (!rows.shared) return ints
  out.fit(count)
  const { index } = catalogue!.pages.placed!,
    { baseOfRoot, packedCount } = index,
    shift = rows.shift.view,
    from = ints.view,
    to = out.view
  let low = 0,
    high = 0,
    by = 0
  for (let i = 0; i < count; i++) {
    const page = from[i]
    if (page < low || page >= high) {
      const root = rootOfPacked(index, page)
      if (root < 0) throw new Error(`RANKS_PAGE_UNPLACED: ${page} of ${packedCount} packed pages`)
      low = baseOfRoot[root]
      high = root + 1 < baseOfRoot.length ? baseOfRoot[root + 1] : packedCount
      by = shift[root]
    }
    to[i] = page + by
  }
  return out
}
