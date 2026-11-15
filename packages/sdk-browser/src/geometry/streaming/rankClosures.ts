import type { Ints } from '../../wasm/arenaInts.ts'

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
  /** Ranks held that no record names any more, given back by a compaction (`vacateRanks`): the
   *  first records a growth ranks at one table it again, as a rank past the table. */
  vacant: Set<number>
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
export const createRankClosures = (lists: () => Ints): RankClosures => ({
  starts: lists(),
  ranks: lists(),
  tabled: lists(),
  count: 0,
  untabled: 0,
  vacant: new Set(),
})

/**
 * `ranks` vacant: a compaction gave them back, no record names them any more, and the next requests
 * take them again (`../../placement/ranks/compactKeys.ts`). The first records a growth ranks at one
 * table it again, where a held entry would meet another request's bundles and lose its entry for
 * good — that rank's pages closed from their own lists every frame, and every packed page laid out
 * again at that growth (`./hostRanks.ts`).
 */
export function vacateRanks(c: RankClosures, ranks: readonly number[]) {
  for (let i = 0; i < ranks.length; i++) c.vacant.add(ranks[i])
}

/**
 * `records`' ranks into `c`, up to rank `count`: a rank past those it holds, or a vacant one
 * (`vacateRanks`), takes the bundles of its first record, and loses its entry as soon as another
 * record of it names others; a rank it holds keeps its entry while the records added name the same.
 * Walks the records handed, the bundles of a rank's first record and of those that differ from it,
 * and the entries from the lowest vacant rank taken, which make room for its own.
 *
 * Every record of a rank the table adds is among the `records` that add it: a record ranked at
 * `count` or past it is left out, and no later growth checks it (`growCatalogue` hands a growth
 * the records it brings, ranked below the request count) — a vacant rank is taken by the growth
 * that ranks a request at it.
 */
export function tableClosures(c: RankClosures, records: readonly Ranked[], count: number) {
  const held = c.count,
    from = checkHeld(c, records),
    to = Math.max(count, held)
  if (from === to) return
  const lists: (readonly Ranked[] | undefined)[] = new Array(to - from)
  const disagree = new Uint8Array(to - from)
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank < from || rank >= to) continue
    if (rank < held && !c.vacant.has(rank)) continue
    const at = rank - from,
      dependencies = records[i].dependencies ?? []
    if (lists[at] === undefined) lists[at] = dependencies
    else if (!disagree[at] && !agree(lists[at], dependencies)) disagree[at] = 1
  }
  for (let rank = from; rank < held; rank++) if (lists[rank - from]) c.vacant.delete(rank)
  writeRanks(c, from, lists, disagree, to)
}

/** A held rank whose record among `records` names other bundles than its entry loses the entry; a
 *  vacant one is left to the growth that takes it. Returns the lowest vacant rank `records` name,
 *  the count held when they name none. */
function checkHeld(c: RankClosures, records: readonly Ranked[]) {
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  let from = c.count
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank >= c.count) continue
    if (c.vacant.has(rank)) from = Math.min(from, rank)
    else if (tabled[rank] && !namesSame(records[i], ranks, starts[rank], starts[rank + 1])) {
      tabled[rank] = 0
      c.untabled++
    }
  }
  return from
}

/** The entries of the ranks held from `from`, copied: the room they take moves when a vacant rank
 *  among them is given an entry. */
function heldEntries(c: RankClosures, from: number) {
  const starts = c.starts.view.slice(from, c.count + 1)
  return {
    starts,
    ranks: c.ranks.view.slice(starts[0], starts[starts.length - 1]),
    tabled: c.tabled.view.slice(from, c.count),
  }
}

/** The entries of the ranks from `from` to `count`, `lists` their records' bundles: a rank held
 *  that `lists` names not keeps its entry. */
function writeRanks(
  c: RankClosures,
  from: number,
  lists: readonly (readonly Ranked[] | undefined)[],
  disagree: Uint8Array,
  count: number,
) {
  const held = c.count,
    base = from ? c.starts.view[from] : 0,
    kept = from < held ? heldEntries(c, from) : undefined
  const keeps = (at: number) => lists[at] === undefined && from + at < held
  let total = base
  for (let at = 0; at < lists.length; at++)
    if (keeps(at)) total += kept!.starts[at + 1] - kept!.starts[at]
    else if (!disagree[at]) total += lists[at]?.length ?? 0
  c.starts.fit(count + 1, from + 1)
  c.ranks.fit(total, base)
  c.tabled.fit(count, from)
  // Read once every list holds its room: a list given room in the arena may move the others' views.
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  let end = (starts[from] = base)
  for (let at = 0; at < lists.length; at++) {
    const list = lists[at]
    if (keeps(at)) {
      const first = kept!.starts[at] - kept!.starts[0],
        last = kept!.starts[at + 1] - kept!.starts[0]
      ranks.set(kept!.ranks.subarray(first, last), end)
      end += last - first
      tabled[from + at] = kept!.tabled[at]
    } else {
      tabled[from + at] = list !== undefined && !disagree[at] ? 1 : 0
      if (tabled[from + at])
        for (let k = 0; k < list!.length; k++) ranks[end++] = rankWord(list![k])
    }
    starts[from + at + 1] = end
  }
  c.count = count
}
