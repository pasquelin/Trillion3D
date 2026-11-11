import type { HostRetentionDelta } from './types.ts'
import { eachRankUrl } from './streamingPins.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import {
  createRankClosures,
  isRank,
  tableClosures,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'

/** What the delta keeps: the ranks of the pass being marked, and those whose bundles it marked. */
interface RankPass {
  /** Ranks past the table name no address: they are never marked. */
  capacity: number
  difference: ReturnType<typeof createCutDelta>
  /** The ranks of the pass, each once, in marking order (`markedList.ts`): the placements of a
   *  page share its rank, so the lists name it once a placement. Grown to the longest pass, never
   *  cut. */
  marked: ReturnType<typeof createMarkedList>
  /** The ranks whose bundles the pass marked. */
  closed: ReturnType<typeof createMarkedList>
  /** The bundles the pass walked, from the table or from records: what its closure cost. */
  walked: number
  /** The bundles each rank is installed after, as ranks (`./rankClosures.ts`). */
  closures: RankClosures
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
      return difference.ids as Int32Array
    },
    get heldCount() {
      return difference.count
    },
  }) satisfies HostRetentionDelta

/** Whether `rank` names an address of the table: a whole rank below its capacity. */
const inTable = (r: RankPass, rank: number | undefined): rank is number =>
  isRank(rank) && rank < r.capacity

/** Marks `rank`, once a pass. */
const markRank = (r: RankPass, rank: number | undefined) => {
  if (inTable(r, rank)) r.marked.add(rank)
}

/** Marks the ranks of `list`'s records, each once a pass. */
function markList(r: RankPass, list: readonly Ranked[]) {
  for (let i = 0; i < list.length; i++) markRank(r, list[i].requestIndex)
}

/** Marks the bundles of tabled rank `rank`, unless the pass closed it already. */
function closeTabled(r: RankPass, rank: number) {
  const { starts, ranks } = r.closures,
    from = starts[rank],
    to = starts[rank + 1]
  if (from === to || !r.closed.add(rank)) return
  r.walked += to - from
  for (let k = from; k < to; k++) markRank(r, ranks[k])
}

/** Marks the bundles `rec` names itself — its rank is not tabled —, once a pass for a rank. */
function closeRecord(r: RankPass, rec: Ranked, rank: number | undefined) {
  const dependencies = rec.dependencies
  if (!dependencies?.length || (inTable(r, rank) && !r.closed.add(rank))) return
  r.walked += dependencies.length
  markList(r, dependencies)
}

/**
 * Marks a cut, then the bundles each record is installed after (`PageRec.dependencies`): what
 * the host keeps retained with the cut, so a parent fetched for a cut page is not evicted
 * before that page can follow it. A rank whose bundles the pass marked already — another
 * placement of its page — marks none again: the walk costs the cut's records, its bundles once,
 * read as ranks from the table (`./rankClosures.ts`).
 */
function markClosed(r: RankPass, cut: readonly Ranked[]) {
  markList(r, cut)
  const { tabled } = r.closures
  for (let i = 0; i < cut.length; i++) {
    const rec = cut[i],
      rank = rec.requestIndex
    if (inTable(r, rank) && tabled[rank]) closeTabled(r, rank)
    else closeRecord(r, rec, rank)
  }
}

/** The tables of `count` ranks at least, the ranks of `records` tabled. */
function growPass(r: RankPass, count: number, records: readonly Ranked[]) {
  r.capacity = Math.max(r.capacity, count)
  tableClosures(r.closures, records, r.capacity)
}

/**
 * The set of request ranks an image keeps, held from one image to the next and published as a delta.
 *
 * The ranks a pass marks are gathered as integers into the engine's marked list, and the one
 * difference of the engine (`../cut/adoption/delta.ts`) names what entered and what left: a rank
 * marked twice in a pass is held once, no string is touched, and no list is made in a frame.
 * `records` are the catalogue's, whose bundles are tabled by rank (`./rankClosures.ts`). An image
 * that keeps exactly the same ranks publishes an empty delta, which the cache recognises without
 * walking anything.
 */
export function createHostRankDelta(
  requestCount: number,
  urls: readonly string[],
  records: readonly Ranked[],
) {
  const r: RankPass = {
    capacity: 0,
    difference: createCutDelta(),
    marked: createMarkedList(),
    closed: createMarkedList(),
    walked: 0,
    closures: createRankClosures(),
  }
  growPass(r, requestCount, records)
  const delta = retentionDelta(r.difference, urls)
  return {
    /** Extends a mounted catalogue without changing ranks or the address table's identity: the
     *  ranks of `records`, the ones it adds, are tabled. */
    grow: (count: number, records: readonly Ranked[]) => growPass(r, count, records),
    /** Opens a pass: what is not re-marked before `finish()` will leave the set. */
    begin() {
      r.marked.clear()
      r.closed.clear()
      r.walked = 0
    },
    /** Marks the ranks of a list, each once a pass: the placements of one primitive share its rank. */
    mark: (list: readonly Ranked[]) => markList(r, list),
    markClosed: (cut: readonly Ranked[]) => markClosed(r, cut),
    markRank: (rank: number) => markRank(r, rank),
    /** Closes the pass and returns the delta: what entered, what left. */
    finish(): HostRetentionDelta {
      r.difference.apply(r.marked.list, r.marked.count)
      return delta
    },
    /** The already-published set, without walking anything: the image keeps what it kept. */
    hold(): HostRetentionDelta {
      r.difference.hold()
      return delta
    },
    /** @internal The list a pass marks into: one store, grown to the longest pass. */
    get marked() {
      return r.marked.list
    },
    /** @internal The bundles the last pass walked: each closed rank's once. */
    get walked() {
      return r.walked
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
