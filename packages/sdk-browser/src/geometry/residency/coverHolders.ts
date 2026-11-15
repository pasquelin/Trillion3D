import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { PageRec } from '../selection/types.ts'
import { createDenseKeySet } from '../cut/adoption/denseKeys.ts'
import type { createKeyUnion } from '../cut/adoption/keyUnion.ts'
import type { CoverKeys } from './coverKeys.ts'
import { createSparseInts } from '../cut/sparseInts.ts'
import { sortStable } from '../../../../math/src/sequence/stableSort.ts'

type Union = ReturnType<typeof createKeyUnion>

/** Each listed page's rank, its place in the list, and the merges' scratch of places (`byRank`),
 *  grown as the lists do: one rank read a page, never two a comparison. */
let rankScratch = new Float64Array(64),
  orderScratch = new Uint32Array(64),
  orderSpare = new Uint32Array(64)

/** Two places by the ranks of their pages, the lower first: ties are left to the sort, which is
 *  stable. A rank is never NaN (the cover's are held to `Number.MAX_VALUE`, the queue's are
 *  whole), so this is one total order with the places, and any stable sort gives the same one. */
const lowerRank = (a: number, b: number) => rankScratch[a] - rankScratch[b]

/** Sorts `pages` in place by `rank`, the lowest first, ties in their order, and returns it: the
 *  cover's pages a later holder brought (`missing`), the pages the host fetches
 *  (`../cut/adoption/pending.ts`), every image the pool takes a page on. The places are sorted by
 *  the engine's stable sort (`sortStable`), its comparisons plain calls, through a scratch held
 *  here — the built-in sort of a typed array calls its comparison from native code and makes its
 *  work arrays and a view at every call —, then applied to `pages` cycle by cycle: nothing is
 *  allocated past the scratch. */
export function byRank(pages: PageRec[], rank: (page: PageRec) => number) {
  const n = pages.length
  if (rankScratch.length < n) {
    rankScratch = new Float64Array(2 * n)
    orderScratch = new Uint32Array(2 * n)
    orderSpare = new Uint32Array(2 * n)
  }
  const ranks = rankScratch
  for (let i = 0; i < n; i++) {
    ranks[i] = rank(pages[i])
    orderScratch[i] = i
  }
  sortStable(orderScratch, n, lowerRank, orderSpare)
  // `order[k]` is where the page that belongs at `k` stands now.
  const order = orderScratch
  for (let k = 0; k < n; k++) {
    if (order[k] === k) continue
    const first = pages[k]
    let at = k
    for (let from = order[at]; from !== k; from = order[at]) {
      pages[at] = pages[from]
      order[at] = at
      at = from
    }
    pages[at] = first
    order[at] = at
  }
  return pages
}

/** What the cover keeps: the keys covered per streaming page, and the pages lacking. */
interface Cover {
  options: CoverOptions
  /** Keys with a holder in each streaming page, and the streaming pages holding one: the pool
   *  slots the cover takes. */
  coveredKeys: ReturnType<typeof createSparseInts>
  covered: number
  missingPages: PageRec[]
  lacking: ReturnType<typeof createDenseKeySet>
}

const countKey = (c: Cover, key: number, by: number) => {
  const held = c.coveredKeys.add(c.options.unitOf(key), by)
  if (held === (by > 0 ? 1 : 0)) c.covered += by
}

/** `page` gains a holder: with its first, it joins the cover — kept, out of what the budget
 *  weighs, missing until the pool holds it. */
const joinCover = (c: Cover, page: PageRec) => {
  const { options } = c
  const key = options.keyOf(page)
  if (options.keys.holders[key]++ > 0) return false
  countKey(c, key, 1)
  options.keep.retain(key, page)
  options.requested.cover(key, true, page)
  c.lacking.add(key, page)
  options.joined(key)
  return true
}

/** `page` loses a holder: with its last, it leaves the cover. */
const leaveCover = (c: Cover, page: PageRec) => {
  const { options, lacking } = c
  const key = options.keyOf(page)
  const { holders } = options.keys
  if (!holders[key] || --holders[key] > 0) return false
  countKey(c, key, -1)
  options.requested.cover(key, false, page)
  options.keep.release(key)
  lacking.remove(key)
  options.left(key)
  return true
}

/** What `missing` hands out when the pool lacks nothing: no list made a frame. */
const none: readonly PageRec[] = []

/** The pages the pool lacks, as `holds` says: those it holds leave the list. */
const missingOf = (
  c: Cover,
  holds: (page: PageRec) => boolean,
  rank?: (page: PageRec) => number,
): readonly PageRec[] => {
  const { lacking, missingPages } = c
  if (lacking.count === 0) return none
  const out: PageRec[] = []
  for (let i = lacking.count - 1; i >= 0; i--)
    if (holds(missingPages[i])) lacking.remove(lacking.list[i])
    else out.push(missingPages[i])
  return rank ? byRank(out, rank) : out
}

type CoverOptions = {
  /** The holders per key, read through their owner at each use: a growth of the catalogue
   *  replaces the table (`./coverKeys.ts`). */
  keys: CoverKeys
  keyOf: (page: PageRec) => number
  /** The streaming page of a key (`pageUnits.ts`): the unit a pool slot holds. */
  unitOf: (key: number) => number
  requested: Union
  keep: Union
  /** A key joined the cover, or left it: the pins follow (`pinUpdater.ts`). */
  joined: (key: number) => void
  left: (key: number) => void
}

/**
 * THE ROOT COVER, COUNTED BY ITS HOLDERS. `keys` says per key how many hold it: the session its
 * roots from open, and each held cell the roots it alone needs. A page joins the cover with its
 * first holder — kept, out of what the cut asks the budget for (`requested.cover`), its streaming
 * page counted in `covered` — and leaves it with its last. The session's pages are loaded at open
 * (`../../frame/loop/bootstrap.ts`); a page a later holder brings, or one the opening found no place
 * for (`lack`), is `missing` until the pool holds it, and each update loads it before any page it
 * streams (`queue.ts`).
 */
export function createCoverHolders(options: CoverOptions) {
  const missingPages: PageRec[] = []
  const c: Cover = {
    options,
    coveredKeys: createSparseInts(),
    covered: 0,
    missingPages,
    lacking: createDenseKeySet(missingPages),
  }
  const { holders } = options.keys
  for (let key = 0; key < holders.length; key++) if (holders[key]) countKey(c, key, 1)
  return joined({
    /** `pages` gain a holder, `held`, or lose one; true when one joined or left the cover. */
    hold(pages: readonly PageRec[], held: boolean) {
      let moved = false
      for (const page of pages) moved = (held ? joinCover(c, page) : leaveCover(c, page)) || moved
      return moved
    },
    /** `pages` of the cover the pool lacks after all — the opening found no place for them
     *  (`../pages/pool/noPlace.ts`) —: missing from now on, loaded as a later holder's are. */
    lack(pages: readonly PageRec[]) {
      for (const page of pages) {
        const key = options.keyOf(page)
        if (options.keys.holders[key] > 0) c.lacking.add(key, page)
      }
    },
    /** The pages a later holder brought into the cover that the pool lacks, as `holds` says, by
     *  `rank` when given (the lowest first): those it holds leave the list. A list of its own,
     *  read across the loads it starts. */
    missing: (holds: (page: PageRec) => boolean, rank?: (page: PageRec) => number) =>
      missingOf(c, holds, rank),
    /** The pool slots the cover takes now: its streaming pages. */
    get covered() {
      return c.covered
    },
    get byteLength() {
      return c.lacking.byteLength + c.coveredKeys.byteLength
    },
  })
}
