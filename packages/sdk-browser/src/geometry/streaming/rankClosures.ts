import { resized } from '../../../../math/src/sequence/resized.ts'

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
 */
export type RankClosures = {
  starts: Int32Array
  ranks: Int32Array
  tabled: Uint8Array
  /** Ranks the table holds an entry for: those of the records it was handed. */
  count: number
}

/** Whether `rank` is a request rank: a whole number from 0 up — not a missing, negative, fractional
 *  or NaN one, which names no address. */
export const isRank = (rank: number | undefined): rank is number =>
  rank !== undefined && rank >>> 0 === rank

/** A bundle's request rank, `-1` when it has none. */
const rankOf = (dependency: Ranked) => {
  const rank = dependency.requestIndex
  return isRank(rank) ? rank : -1
}

/** Whether `rec` names the same bundles, by rank, as `ranks` holds from `from` to `to`. */
function namesSame(rec: Ranked, ranks: Int32Array, from: number, to: number) {
  const dependencies = rec.dependencies
  const length = dependencies?.length ?? 0
  if (length !== to - from) return false
  for (let k = 0; k < length; k++) if (rankOf(dependencies![k]) !== ranks[from + k]) return false
  return true
}

/** Whether two records name the same bundles, by rank. */
function agree(a: readonly Ranked[] | undefined, b: readonly Ranked[] | undefined) {
  if (a === b) return true
  const length = a?.length ?? 0
  if (length !== (b?.length ?? 0)) return false
  for (let k = 0; k < length; k++) if (rankOf(a![k]) !== rankOf(b![k])) return false
  return true
}

/** The table of no rank: every record is closed from its own list until one is handed. */
export const createRankClosures = (): RankClosures => ({
  starts: new Int32Array(1),
  ranks: new Int32Array(0),
  tabled: new Uint8Array(0),
  count: 0,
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
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank >= c.count || !c.tabled[rank]) continue
    if (!namesSame(records[i], c.ranks, c.starts[rank], c.starts[rank + 1])) c.tabled[rank] = 0
  }
}

/** The entries of the ranks from `c.count` to `count`, `lists` their records' bundles. */
function appendRanks(
  c: RankClosures,
  lists: readonly (readonly Ranked[] | undefined)[],
  disagree: Uint8Array,
  count: number,
) {
  const held = c.count
  let total = c.starts[held]
  for (let at = 0; at < lists.length; at++) if (!disagree[at]) total += lists[at]?.length ?? 0
  c.starts = resized(c.starts, count + 1)
  c.ranks = resized(c.ranks, total)
  c.tabled = resized(c.tabled, count)
  let end = c.starts[held]
  for (let at = 0; at < lists.length; at++) {
    const list = lists[at]
    c.tabled[held + at] = list !== undefined && !disagree[at] ? 1 : 0
    if (c.tabled[held + at])
      for (let k = 0; k < list!.length; k++) c.ranks[end++] = rankOf(list![k])
    c.starts[held + at + 1] = end
  }
  c.count = count
}
