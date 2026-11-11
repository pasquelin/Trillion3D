import type { HostRetentionDelta } from './types.ts'
import { eachRankUrl } from './streamingPins.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import {
  createRankClosures,
  tableClosures,
  type RankClosures,
  type Ranked,
} from './rankClosures.ts'

export type { Ranked } from './rankClosures.ts'

/** What the delta keeps: the ranks of the pass being marked, and the pass each was last marked in. */
interface RankPass {
  /** Ranks past the table name no address: they are never marked. */
  capacity: number
  difference: ReturnType<typeof createCutDelta>
  /** The ranks of the pass being marked, each once, in marking order, `count` of them: a pass
   *  marks a rank once, so the list holds `capacity` ranks at most and is never grown in a frame —
   *  the placements of a page share its rank, so the lists name it once a placement. */
  marked: Int32Array
  count: number
  /** The pass each rank was last marked in, and last closed in. */
  passes: Uint32Array
  closed: Uint32Array
  pass: number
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

const markRank = (r: RankPass, rank: number) => {
  if (rank < 0 || rank >= r.capacity || r.passes[rank] === r.pass) return
  r.passes[rank] = r.pass
  r.marked[r.count++] = rank
}

/** Marks the ranks of `list`'s records, each once a pass. */
function markList(r: RankPass, list: readonly Ranked[]) {
  const { passes, pass, marked, capacity } = r
  let count = r.count
  for (let i = 0; i < list.length; i++) {
    const rank = list[i].requestIndex
    if (rank === undefined || rank < 0 || rank >= capacity || passes[rank] === pass) continue
    passes[rank] = pass
    marked[count++] = rank
  }
  r.count = count
}

/** Marks the bundles of tabled rank `rank`, unless the pass closed it already. */
function closeTabled(r: RankPass, rank: number) {
  const { starts, ranks } = r.closures,
    from = starts[rank],
    to = starts[rank + 1]
  if (from === to || r.closed[rank] === r.pass) return
  r.closed[rank] = r.pass
  const { passes, pass, marked, capacity } = r
  let count = r.count
  for (let k = from; k < to; k++) {
    const bundle = ranks[k]
    if (bundle < 0 || bundle >= capacity || passes[bundle] === pass) continue
    passes[bundle] = pass
    marked[count++] = bundle
  }
  r.count = count
}

/** Marks the bundles `rec` names itself — its rank is not tabled —, once a pass for a rank. */
function closeRecord(r: RankPass, rec: Ranked, rank: number | undefined) {
  const dependencies = rec.dependencies
  if (!dependencies?.length) return
  if (rank !== undefined && rank >= 0 && rank < r.capacity) {
    if (r.closed[rank] === r.pass) return
    r.closed[rank] = r.pass
  }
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
  const { tabled } = r.closures,
    { capacity } = r
  for (let i = 0; i < cut.length; i++) {
    const rec = cut[i],
      rank = rec.requestIndex
    if (rank !== undefined && rank >= 0 && rank < capacity && tabled[rank]) closeTabled(r, rank)
    else closeRecord(r, rec, rank)
  }
}

/** The tables of `count` ranks at least, the ranks of `records` tabled. */
function growPass(r: RankPass, count: number, records: readonly Ranked[]) {
  if (count > r.capacity) {
    r.capacity = count
    r.passes = resized(r.passes, count)
    r.closed = resized(r.closed, count)
    r.marked = resized(r.marked, count)
  }
  tableClosures(r.closures, records, r.capacity)
}

/**
 * The set of request ranks an image keeps, held from one image to the next and published as a delta.
 *
 * The ranks a pass marks are gathered as integers into a list sized by the ranks, and the one
 * difference of the engine (`../cut/adoption/delta.ts`) names what entered and what left: a rank
 * marked twice in a pass is held once, no string is touched, and no list is made in a frame.
 * `records` are the catalogue's, whose bundles are tabled by rank (`./rankClosures.ts`). An image
 * that keeps exactly the same ranks publishes an empty delta, which the cache recognises without
 * walking anything.
 */
export function createHostRankDelta(
  requestCount: number,
  urls: readonly string[],
  records: readonly Ranked[] = [],
) {
  const r: RankPass = {
    capacity: 0,
    difference: createCutDelta(),
    marked: new Int32Array(0),
    count: 0,
    passes: new Uint32Array(0),
    closed: new Uint32Array(0),
    pass: 1,
    closures: createRankClosures(),
  }
  growPass(r, requestCount, records)
  const delta = retentionDelta(r.difference, urls)
  return {
    /** Extends a mounted catalogue without changing ranks or the address table's identity: the
     *  ranks of `records`, the ones it adds, are tabled. */
    grow: (count: number, records: readonly Ranked[] = []) => growPass(r, count, records),
    /** Opens a pass: what is not re-marked before `finish()` will leave the set. */
    begin() {
      r.count = 0
      // A pass names each rank once; wrapped, every rank is unmarked again.
      if (++r.pass > 0xfffffffe) {
        r.passes.fill(0)
        r.closed.fill(0)
        r.pass = 1
      }
    },
    /** Marks the ranks of a list, each once a pass: the placements of one primitive share its rank. */
    mark: (list: readonly Ranked[]) => markList(r, list),
    markClosed: (cut: readonly Ranked[]) => markClosed(r, cut),
    markRank: (rank: number) => markRank(r, rank),
    /** Closes the pass and returns the delta: what entered, what left. */
    finish(): HostRetentionDelta {
      r.difference.apply(r.marked, r.count)
      return delta
    },
    /** The already-published set, without walking anything: the image keeps what it kept. */
    hold(): HostRetentionDelta {
      r.difference.hold()
      return delta
    },
    /** @internal The list a pass marks into: one store, sized by the ranks. */
    get marked() {
      return r.marked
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
