import type { Ints } from '../../wasm/arenaInts.ts'

/** What the retained ranks read from a record: its request rank, and the records of the bundles it
 *  is installed after (`PageRec.dependencies`). */
export type Ranked = { requestIndex?: number; dependencies?: readonly Ranked[] }

/**
 * THE BUNDLES EACH REQUEST RANK IS INSTALLED AFTER, AS REQUEST RANKS, in flat arrays: rank `r`'s
 * are `ranks[starts[r]]` up to `ranks[starts[r + 1]]`, in the order its records list them, -1 for a
 * bundle without a rank — and past them, in an entry written in the room of a longer one, which
 * marks nothing (`writeRanks`). Made from the catalogue's records when it opens, extended by the
 * records a growth adds: a moved frame closes its cut over integers, and reads no dependency record.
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

/** Whether `rec` names the same bundles, by rank, as `ranks` holds from `from` to `to`: its list,
 *  then -1 to the end of the room, a bundle of no rank, which marks nothing (`writeRanks`). */
function namesSame(rec: Ranked, ranks: Int32Array, from: number, to: number) {
  const dependencies = rec.dependencies
  const length = dependencies?.length ?? 0
  if (length > to - from) return false
  for (let k = 0; k < length; k++) if (rankWord(dependencies![k]) !== ranks[from + k]) return false
  for (let at = from + length; at < to; at++) if (ranks[at] !== -1) return false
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

/** The bundles the first record of each rank the table takes names — a vacant one, or one past those
 *  held —, and whether another of it names others. */
type Taken = { list: readonly Ranked[]; disagree: boolean }

/**
 * `records`' ranks into `c`, up to rank `count`: a rank past those it holds, or a vacant one
 * (`vacateRanks`), takes the bundles of its first record, and loses its entry as soon as another
 * record of it names others; a rank it holds keeps its entry while the records added name the same.
 * Walks the records handed, the bundles of a rank's first record and of those that differ from it,
 * the entries of the vacant ranks taken and those that must move to give them room (`writeRanks`).
 *
 * Every record of a rank the table adds is among the `records` that add it: a record ranked at
 * `count` or past it is left out, and no later growth checks it (`growCatalogue` hands a growth
 * the records it brings, ranked below the request count) — a vacant rank is taken by the growth
 * that ranks a request at it.
 */
export function tableClosures(c: RankClosures, records: readonly Ranked[], count: number) {
  checkHeld(c, records)
  const held = c.count,
    to = Math.max(count, held),
    past = new Array<Taken | undefined>(to - held),
    vacant = new Map<number, Taken>()
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank >= to || (rank < held && !c.vacant.has(rank))) continue
    const dependencies = records[i].dependencies ?? [],
      first = rank < held ? vacant.get(rank) : past[rank - held]
    if (first) first.disagree ||= !agree(first.list, dependencies)
    else if (rank < held) vacant.set(rank, { list: dependencies, disagree: false })
    else past[rank - held] = { list: dependencies, disagree: false }
  }
  if (to === held && !vacant.size) return
  for (const rank of vacant.keys()) c.vacant.delete(rank)
  writeRanks(c, vacant, past)
}

/** A held rank whose record among `records` names other bundles than its entry loses the entry; a
 *  vacant one is left to the growth that takes it. */
function checkHeld(c: RankClosures, records: readonly Ranked[]) {
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  for (let i = 0; i < records.length; i++) {
    const rank = records[i].requestIndex
    if (!isRank(rank) || rank >= c.count || c.vacant.has(rank)) continue
    if (tabled[rank] && !namesSame(records[i], ranks, starts[rank], starts[rank + 1])) {
      tabled[rank] = 0
      c.untabled++
    }
  }
}

/** `list`'s bundles, by rank, into `ranks` from `at`, then -1 up to `end`. */
function writeEntry(ranks: Int32Array, list: readonly Ranked[], at: number, end: number) {
  for (let k = 0; k < list.length; k++) ranks[at + k] = rankWord(list[k])
  ranks.fill(-1, at + list.length, end)
}

/** What the entry of `rank`, `taken`, lacks of room for its list. */
const lacks = (starts: Int32Array, rank: number, { list, disagree }: Taken) =>
  disagree ? 0 : Math.max(0, list.length - (starts[rank + 1] - starts[rank]))

/**
 * The entries of the `vacant` ranks taken, and of the ranks `past` those held: a vacant rank's list
 * is written in the room of the entry it replaces, -1 past it, where it fits; where it does not,
 * what lies past it moves by what it lacks — the vacant ranks walked from the highest, so that each
 * block moves once, by what the ranks below it lack. A vacant rank whose records disagree keeps its
 * room, closed from them; the other entries stay where they lie, and the ranks past those held follow
 * them. Given-back ranks are taken lowest first: written from the lowest to the end, each growth
 * after a compaction wrote about the whole table again.
 */
function writeRanks(
  c: RankClosures,
  vacant: ReadonlyMap<number, Taken>,
  past: readonly (Taken | undefined)[],
) {
  const held = c.count,
    count = held + past.length,
    taken = [...vacant.keys()].sort((a, b) => a - b)
  let used = held ? c.starts.view[held] : 0,
    shift = 0,
    added = 0
  for (const rank of taken) shift += lacks(c.starts.view, rank, vacant.get(rank)!)
  for (const one of past) if (one && !one.disagree) added += one.list.length
  c.starts.fit(count + 1, held + 1)
  c.ranks.fit(used + shift + added, used)
  c.tabled.fit(count, held)
  // Read once every list holds its room: a list given room in the arena may move the others' views.
  const starts = c.starts.view,
    ranks = c.ranks.view,
    tabled = c.tabled.view
  let upper = held
  for (let k = taken.length - 1; k >= 0; k--) {
    const rank = taken[k],
      one = vacant.get(rank)!,
      start = starts[rank],
      stop = starts[rank + 1],
      lack = lacks(starts, rank, one)
    if (shift) {
      ranks.copyWithin(stop + shift, stop, used)
      for (let r = rank + 1; r <= upper; r++) starts[r] += shift
    }
    shift -= lack
    tabled[rank] = one.disagree ? 0 : 1
    if (!one.disagree) writeEntry(ranks, one.list, start + shift, stop + shift + lack)
    used = start
    upper = rank
  }
  let end = held ? starts[held] : 0
  for (let at = 0; at < past.length; at++) {
    const one = past[at],
      table = !!one && !one.disagree
    tabled[held + at] = table ? 1 : 0
    if (table) for (let k = 0; k < one.list.length; k++) ranks[end++] = rankWord(one.list[k])
    starts[held + at + 1] = end
  }
  c.count = count
}
