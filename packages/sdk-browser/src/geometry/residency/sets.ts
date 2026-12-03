import type { PageRec } from '../selection/types.ts'
import type { CutDelta, IdDelta } from '../cut/adoption/delta.ts'
import { createDenseKeySet, type KeyWords } from '../cut/adoption/denseKeys.ts'
import { createKeyUnion } from '../cut/adoption/keyUnion.ts'
import { createPageCatalogue, type PageList } from '../selection/catalogue.ts'
import { createCoverHolders } from './coverHolders.ts'
import type { CoverKeys } from './coverKeys.ts'
import { createStreamedPages } from './streamedPages.ts'
import type { WebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { byteLengths } from '../../../../math/src/sequence/byteLengths.ts'
import type { Ints } from '../../wasm/arenaInts.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'

export type WebgpuResidencySets = ReturnType<typeof createWebgpuResidencySets>

/** What the sets keep from one image to the next. */
interface Sets {
  options: SetsOptions
  /** A packed rank back to its record: the one catalogue accessor (`../selection/catalogue.ts`). */
  recordOf: (page: number) => PageRec | undefined
  /** What joined and left the root cover since the pin step last ran (`pinUpdater.ts`): the
   *  session's cover at open, then each cell's. */
  coverEntering: ReturnType<typeof createDenseKeySet>
  coverLeaving: ReturnType<typeof createDenseKeySet>
  /** The streaming pages the streaming holds, the root cover apart. */
  streamed: ReturnType<typeof createStreamedPages>
  desired: ReturnType<typeof createDenseKeySet>
  requested: ReturnType<typeof createKeyUnion>
  keep: ReturnType<typeof createKeyUnion>
  cover: ReturnType<typeof createCoverHolders>
  /** Bumped whenever what the pool took on changes, so what `accepts` answers may have changed. */
  acceptedRevision: number
  /** Told each key that joins or leaves the root cover (`followCover`). */
  coverFollowers: ((key: number, on: boolean) => void)[]
  /** The drawn clusters above the finest level (`applyDrawn`), a placement's each: none when the
   *  image draws the finest level everywhere. */
  drawnCoarse: number
  /** The packed page of each wanted record (`tracking.wantedPages`), in its order — the wanted
   *  set's words —: what the retained ranks read past the page budget (`../streaming/hostRanks.ts`). */
  wantedPacked: KeyWords
}

const isCoarse = (page: PageRec) => (page.level ?? 0) > 0

/** Taken on by the pool is what makes the image hold a page; let go, the page goes. Its packed
 *  page joins the wanted list's words beside its record (`DenseKeySet.words`), moved with it. */
function takeKey(s: Sets, key: number, page?: PageRec) {
  const { wanted } = s.options.tracking
  if (wanted.has(key)) return
  const packed = page && s.options.packedOf(page)
  if (packed === undefined) throw new Error(`RESIDENCY_WANTED_UNPLACED: key ${key}`)
  wanted.add(key, page, packed)
  s.acceptedRevision++
  s.keep.retain(key, page)
}

/** Let go: the wanted list's last member takes its place, its record and packed page with it. */
function dropKey(s: Sets, key: number) {
  if (!s.options.tracking.wanted.remove(key)) return
  s.acceptedRevision++
  s.keep.release(key)
}

/** The wanted list's packed pages at the ranks `packed` gives them (`renumber`): a member whose page
 *  it lets go dropped as `dropKey` drops one, the last member — renumbered already, the list walked
 *  from its end — taking its place. */
function renumberWanted(s: Sets, packed: Renumbering) {
  const { wanted } = s.options.tracking
  for (let i = wanted.count - 1; i >= 0; i--) {
    const words = s.wantedPacked.ints.view,
      now = packed.of(words[i])
    if (now >= 0) words[i] = now
    else dropKey(s, wanted.list[i])
  }
}

/**
 * A cut's difference into `union`: each placement that entered holds its page's cache key — cached
 * on its record by the tracking (`PageRec.keyIndex`) — and each that left lets it go. Several
 * placements of one page share a key: the union counts them with its other holders, so a key is
 * listed with its first holder and unlisted with its last, and an image that moves no page
 * touches nothing.
 */
function followDelta(s: Sets, union: Sets['requested'], delta: IdDelta) {
  const { keyOf } = s.options.tracking
  for (let i = 0; i < delta.exitedCount; i++) union.release(keyOf(s.recordOf(delta.exited[i])!))
  for (let i = 0; i < delta.enteredCount; i++) {
    const page = s.recordOf(delta.entered[i])!
    union.retain(keyOf(page), page)
  }
}

/** The state of the sets: the cover of the session's roots entering, nothing yet asked. */
function createSetsState(options: SetsOptions): Sets {
  const { tracking, bootstrapKey, packedPages } = options
  const { keyCount, keyOf, units } = tracking
  const coverEntering = createDenseKeySet(),
    coverLeaving = createDenseKeySet()
  const streamed = createStreamedPages()
  const desired = createDenseKeySet()
  const requested = createKeyUnion({
    members: desired,
    covered: bootstrapKey,
    onListed: (key, page) => {
      if (streamed.has(units.of(key))) takeKey(s, key, page)
    },
    onUnlisted: (key) => dropKey(s, key),
  })
  const keep = createKeyUnion({ members: tracking.keep })
  for (let key = 0; key < keyCount; key++)
    if (bootstrapKey.holders[key]) {
      keep.retain(key)
      coverEntering.add(key)
    }
  const cover = createCoverHolders({
    ...{ keys: bootstrapKey, keyOf, unitOf: units.of, requested, keep },
    joined: (key) => {
      coverLeaving.remove(key)
      coverEntering.add(key)
      for (const follow of s.coverFollowers) follow(key, true)
    },
    left: (key) => {
      coverEntering.remove(key)
      coverLeaving.add(key)
      for (const follow of s.coverFollowers) follow(key, false)
    },
  })
  const s: Sets = {
    options,
    recordOf: createPageCatalogue(packedPages).recordOf,
    ...{ coverEntering, coverLeaving, streamed, desired, requested, keep, cover },
    acceptedRevision: 0,
    coverFollowers: [],
    drawnCoarse: 0,
    wantedPacked: { ints: options.lists(), count: 0 },
  }
  tracking.wanted.words = s.wantedPacked
  return s
}

/** The members that read the sets: counts, revisions and what the image asks for. */
function setsQueries(s: Sets) {
  const { tracking, bootstrapKey } = s.options
  const { keyOf, wanted, units } = tracking
  return {
    /** Where `page` stands in the order the streaming started what the pool waits on: -1 for the
     *  pinned cover, which comes first (`./streamedPages.ts`, `rankOf`, by streaming page). */
    queueRank: (page: PageRec) => s.streamed.rankOf(units.of(keyOf(page))),
    /** Advanced by every start (`queueRank`). */
    get rankRevision() {
      return s.streamed.revision
    },
    /** True for a key of the pinned root cover, which no budget weighs. */
    covers: (key: number) => bootstrapKey.holders[key] > 0,
    /** The cover's holders per key, `covers` read by a union of keys
     *  (`../cut/adoption/keyUnion.ts`): the owner, its table read at each use (`./coverKeys.ts`). */
    coverHolders: bootstrapKey,
    /** Keys this image asks the cache for, the pinned cover included. */
    get requestedCount() {
      return s.requested.size
    },
    /** Keys this image forbids the cache to reclaim: what it asks for plus what it draws. */
    get keepCount() {
      return tracking.keep.count
    },
    /** Bytes of every set above and of the tracking's: they follow what the image asks for, holds
     *  and draws, never the catalogue. */
    get hostBytes() {
      const { coverEntering, coverLeaving, requested, keep, streamed, cover } = s
      return byteLengths(coverEntering, coverLeaving, requested, keep, wanted, cover, streamed)
    },
    /** Changes whenever `accepts` may answer differently. */
    get acceptedRevision() {
      return s.acceptedRevision
    },
    /** True when this image asks the cache for the key, even past the page budget. */
    requests: (key: number) => s.desired.has(key),
    /** `requests` of `page`'s key: what a row waiting on its hand-over waits on
     *  (`../../placement/append/webgpuAppend.ts`, `webgpuSourceAsked`). */
    asks: (page: PageRec) => s.desired.has(keyOf(page)),
    /** True when the pool accepted the page: the pinned cover, or a desired page the streaming
     *  started or holds. One it has not started is drawn by its nearest resident ancestor and never
     *  awaited. */
    accepts: (page: PageRec) => {
      const key = keyOf(page)
      return bootstrapKey.holders[key] > 0 || wanted.has(key)
    },
    /** The pool slots the root cover takes now, a streaming page each (`coverHolders.ts`). */
    get coverSlots() {
      return s.cover.covered
    },
    coverMissing: s.cover.missing,
    /** The clusters the image draws above the finest level, a placement's each: what a budget that
     *  holds the pages of a finer level back leaves drawn (`gpuCutAdmission.ts`). */
    get drawnCoarse() {
      return s.drawnCoarse
    },
    wantedPages: tracking.wantedPages,
    /** The packed page of each of `wantedPages`, in its order. */
    wantedPacked: s.wantedPacked,
  }
}

/** The members that move the sets: the streaming's takes, the cut's differences and the cover. */
function setsMoves(s: Sets) {
  return {
    coverEntering: s.coverEntering,
    coverLeaving: s.coverLeaving,
    /** The streaming pages the streaming holds, started or resident, in their use order. */
    streamed: s.streamed,
    /** The streaming started `key`'s streaming page, or holds it resident: `key`, `page`'s, taken
     *  on while desired. */
    take: (key: number, page?: PageRec) => takeKey(s, key, page),
    /** The streaming let `key`'s streaming page go. */
    drop: (key: number) => dropKey(s, key),
    /** A compaction of the session's ranks (`../../placement/ranks/rankMap.ts`), once the
     *  publication let the pages of the roots let go leave the cut (`publicationRanks.ts`): the
     *  wanted list names each page at its new packed rank, a member whose page the compaction
     *  lets go dropped (`renumberWanted`). */
    renumber: (packed: Renumbering) => renumberWanted(s, packed),
    /** Applies one difference of what the cut asks for — its pages and the groups they close over
     *  (`../cut/groupClosure.ts`): only the pages that entered and left are touched. */
    applyCut(delta: IdDelta) {
      followDelta(s, s.requested, delta)
    },
    /** `follow` is told each key that joins (`on`) or leaves the root cover from now on: the
     *  streaming's requests leave the cover out (`./requestedUnits.ts`). */
    followCover: (follow: (key: number, on: boolean) => void) => void s.coverFollowers.push(follow),
    /** `pages` gain a holder, `held`, or lose one (`coverHolders.ts`). */
    holdCover(pages: readonly PageRec[], held: boolean) {
      if (s.cover.hold(pages, held)) s.acceptedRevision++
    },
    /** `pages` of the cover the opening found no place for: missing, loaded by the next updates
     *  as a later holder's are (`coverHolders.ts`, `lack`). */
    lackCover: (pages: readonly PageRec[]) => s.cover.lack(pages),
    /** Applies one difference of the drawable cut, which is what the image must not lose. It is not
     *  a subset of what the cut asks for: a cluster whose replacement is missing is drawn from a
     *  resident ancestor the cut never asked for, and the cache must not reclaim it on screen. */
    applyDrawn(delta: CutDelta) {
      followDelta(s, s.keep, delta)
      for (let i = 0; i < delta.enteredCount; i++)
        if (isCoarse(s.recordOf(delta.entered[i])!)) s.drawnCoarse++
      for (let i = 0; i < delta.exitedCount; i++)
        if (isCoarse(s.recordOf(delta.exited[i])!)) s.drawnCoarse--
    },
  }
}

type SetsOptions = {
  tracking: WebgpuPageTracking
  /** Holders per key of the root cover, the session's set at open; `holdCover` moves the rest. */
  bootstrapKey: CoverKeys
  packedPages: PageList
  /** The packed page a record is placed at first (`clusters.pageIndexOf`): a page the pool takes
   *  on is one the cut asks, placed. The records of an address share their request rank, so the
   *  wanted list's ranks are its records'. */
  packedOf: (rec: PageRec) => number | undefined
  /** Where the wanted packed pages live: the arena, where the retained ranks' kernel reads them. */
  lists: () => Ints
}

/**
 * The sets an image decides residency with, carried from one image to the next instead of rebuilt.
 *
 * `desired` is what the image asks the cache for — the pinned cover and the cut — and `keep` adds
 * what the image draws, which the cache must not reclaim under it. The root cover counts its
 * holders per key (`bootstrapKey`): the session holds its roots from open, and each cell held adds
 * a holder to the roots it alone needs (`holdCover`); a key is covered while it has one — kept,
 * pinned and never weighed by the budget. The cut arrives as a DELTA of each view's GPU readback,
 * so a moving camera costs the pages that changed and a still camera nothing at all.
 * `tracking.wanted` is what the pool took on of it: each desired page whose streaming page the
 * streaming holds, started or resident (`streamed`, `./streamedPages.ts`, by streaming page) — the
 * streaming `take`s the desired pages of a streaming page it starts and `drop`s every page of one
 * it lets go, and a desired page joins or leaves as the cut asks it while the streaming holds its
 * streaming page.
 */
export function createWebgpuResidencySets(options: SetsOptions) {
  const s = createSetsState(options)
  return joined(setsQueries(s), setsMoves(s))
}
