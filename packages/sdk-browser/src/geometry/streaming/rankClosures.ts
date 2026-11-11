import { heapInts, type Ints } from '../../wasm/arenaInts.ts'

/** What the retained ranks read from a record: its request rank, and the records of the bundles it
 *  is installed after (`PageRec.dependencies`). */
export type Ranked = { requestIndex?: number; dependencies?: readonly Ranked[] }

/**
 * THE BUNDLES EACH REQUEST RANK IS INSTALLED AFTER, AS REQUEST RANKS, in flat arrays: rank `r`'s
 * are `ranks[starts[r]]` up to `ranks[starts[r + 1]]`, in the order its records list them, -1 for a
 * bundle without a rank. Made from the catalogue's records when it opens, extended by the records
 * a growth adds: a moved frame closes its cut over integers, and reads no dependency record.
 *
 * A rank is `tabled` when every record of it names the same bundles: the records of one bundle
 * share one list (`../selection/bundleDependencies.ts`) and its request key is that bundle's, so
 * every rank of a compiled catalogue is. A rank the records do not agree on, or that no record
 * handed here names, is closed from its records, as each record names them: what the closure
 * marks is the same either way, in the same order.
 *
 * The tables are lists of words (`../../wasm/arenaInts.ts`), `tabled` 1 or 0 a rank: the arena's
 * for the retained ranks' kernel, which reads them in place (`./hostRanks.ts`).
 */
export type RankClosures = {
  starts: Ints
  ranks: Ints
  tabled: Ints
  /** Ranks the table holds an entry for: those of the records it was handed. */
  count: number
  /** Advanced each time a rank held loses its entry: the pages of that rank, closed from their
   *  own bundles from then on, are laid out again (`./hostRanks.ts`). */
  untabled: number
}

/** Whether `rank` is a request rank: a whole number from 0 up — not a missing, negative, fractional
 *  or NaN one, which names no address. */
export const isRank = (rank: number | undefined): rank is number =>
  rank !== undefined && rank >>> 0 === rank

/** A record's request rank as the tables hold it: `-1` when it has none — never `undefined` or
 *  NaN, which a list of words would hold as rank 0. */
export const rankWord = (rec: Ranked) => {
  const rank = rec.requestIndex
  return isRank(rank) ? rank : -1
}

/** Whether `rec` names the same bundles, by rank, as `ranks` holds from `from` to `to`. */
function namesSame(rec: Ranked, ranks: Int32Array, from: number, to: number) {
  const dependencies = rec.dependencies
  const length = dependencies?.length ?? 0
  if (length !== to - from) return false
  for (let k = 0; k < length; k++) if (rankWord(dependencies![k]) !== ranks[from + k]) return false
  return true
}

/** Whether two records name the same bundles, by rank. */
function agree(a: readonly Ranked[] | undefined, b: readonly Ranked[] | undefined) {
  if (a === b) return true
  const length = a?.length ?? 0
  if (length !== (b?.length ?? 0)) return false
  for (let k = 0; k < length; k++) if (rankWord(a![k]) !== rankWord(b![k])) return false
  return true
}

/** The table of no rank, its lists `lists()`'s: every record is closed from its own list until
 *  one is handed. */
export const createRankClosures = (lists: () => Ints = heapInts): RankClosures => ({
  starts: lists(),
  ranks: lists(),
  tabled: lists(),
  count: 0,
  untabled: 0,
})

/**
 * `records`' ranks into `c`, up to rank `count`: a rank past those it holds takes the bundles of
 * its first record, and loses its entry as soon as another record of it names others; a rank it
 * holds keeps its entry while the records added name the same. Walks the records handed, and the
 * bundles of a rank's first record and of those that differ from it.
 *
 * Every record of a rank the table adds is among the `records` that add it: a record ranked at
 * `count` or past it is left out, and no later growth checks it (`growCatalogue` hands a growth
 * the records it brings, ranked below the request count).
 */
export function tableClosures(c: RankClosures, records: readonly Ranked[], count: number) {
  const held = c.count
  checkHeld(c, records)
  if (count <= held) return
  const lists: (readonly Ranked[] | undefined)[] = new Array(count - held)
  const disagree = new Uint8Array(count - held)
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank < held || rank >= count) continue
    const at = rank - held,
      dependencies = records[i].dependencies ?? []
    if (lists[at] === undefined) lists[at] = dependencies
    else if (!disagree[at] && !agree(lists[at], dependencies)) disagree[at] = 1
  }
  appendRanks(c, lists, disagree, count)
}

/** A held rank whose record among `records` names other bundles than its entry loses the entry. */
function checkHeld(c: RankClosures, records: readonly Ranked[]) {
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank >= c.count || !tabled[rank]) continue
    if (namesSame(records[i], ranks, starts[rank], starts[rank + 1])) continue
    tabled[rank] = 0
    c.untabled++
  }
}

/** The entries of the ranks from `c.count` to `count`, `lists` their records' bundles. */
function appendRanks(
  c: RankClosures,
  lists: readonly (readonly Ranked[] | undefined)[],
  disagree: Uint8Array,
  count: number,
) {
  const held = c.count,
    base = held ? c.starts.view[held] : 0
  let total = base
  for (let at = 0; at < lists.length; at++) if (!disagree[at]) total += lists[at]?.length ?? 0
  c.starts.fit(count + 1, held + 1)
  c.ranks.fit(total, base)
  c.tabled.fit(count, held)
  // Read once every list holds its room: a list given room in the arena may move the others' views.
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  let end = (starts[held] = base)
  for (let at = 0; at < lists.length; at++) {
    const list = lists[at]
    tabled[held + at] = list !== undefined && !disagree[at] ? 1 : 0
    if (tabled[held + at]) for (let k = 0; k < list!.length; k++) ranks[end++] = rankWord(list![k])
    starts[held + at + 1] = end
  }
  c.count = count
}
