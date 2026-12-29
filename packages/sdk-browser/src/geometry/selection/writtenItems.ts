import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * THE ITEMS OF A READER THAT A RUN OF ROOT WRITES CAN HAVE CHANGED, for a poll that walks them
 * alone: the distance fields' placements (`../../lighting/distanceField/objectTracker.ts`) and the
 * surface atlas's (`../../lighting/surfaceAtlas/placements.ts`).
 * The writes name ranks of the cut's roots (`rootWritten`, `rootsRevision.ts`); a reader names,
 * for each of its items, the ranks whose writes can change it (`eachOwner`) — a stand-in for a
 * world root the rank it stands for (`standsFor`), an item read from several roots each of theirs.
 * A rank's items are held in chains, an index made again at the first read after the items changed
 * (`forget`) or another number of them is read; a frame that writes nothing, or everything, makes
 * none. An item listed for nothing costs a poll that finds it level, so a rank of another session's
 * is harmless. Past half the items, a poll of them all costs no more.
 */

/** Names each item's owners to `visit`: the item's index, a rank whose writes can change it. */
export type EachOwner = (visit: (item: number, owner: number) => void) => void

/** Past this many to sort, the builtin's view and call cost less than a sort by hand. */
const SORTED_BY_HAND = 16

/** The first `count` of `list`, ascending. */
function sortFirst(list: Int32Array, count: number) {
  if (count > SORTED_BY_HAND) {
    list.subarray(0, count).sort()
    return
  }
  for (let at = 1; at < count; at++) {
    const value = list[at]
    let to = at
    for (; to > 0 && list[to - 1] > value; to--) list[to] = list[to - 1]
    list[to] = value
  }
}

/** Whether each of the writes `from` to `to`, less one, named a rank and they name `most` items at
 *  most, `sizes` a rank's count: told before any is listed. A rank named twice counts twice, which
 *  only sends a frame to the poll of them all sooner. */
function fewNamed(
  sizes: Int32Array,
  from: number,
  to: number,
  writtenRank: (write: number) => number,
  most: number,
) {
  let named = 0
  for (let write = from; write < to; write++) {
    const rank = writtenRank(write)
    if (rank < 0 || (named += rank < sizes.length ? sizes[rank] : 0) > most) return false
  }
  return true
}

/** The chains of a reader's items by owner rank: each rank's first link, each link's item and the
 *  next link of its rank (-1 past the last), each rank's count of links. */
function createChains() {
  return {
    first: new Int32Array(0),
    next: new Int32Array(0),
    item: new Int32Array(0),
    sizes: new Int32Array(0),
    links: 0,
    /** The first link let go, the others after it by `next`: the next items take them. */
    free: -1,
  }
}

type Chains = ReturnType<typeof createChains>

/** Item `at` held in `chains` as one of those of `owner`. */
function link(chains: Chains, at: number, owner: number) {
  const reused = chains.free,
    made = reused < 0 ? chains.links++ : reused
  if (reused >= 0) chains.free = chains.next[reused]
  chains.first = resized(chains.first, owner + 1, -1)
  chains.sizes = resized(chains.sizes, owner + 1)
  chains.next = resized(chains.next, made + 1)
  chains.item = resized(chains.item, made + 1)
  chains.item[made] = at
  chains.next[made] = chains.first[owner]
  chains.first[owner] = made
  chains.sizes[owner]++
}

/** The link by which `chains` hold item `at` as one of those of `owner`, -1 for none. */
function linkOf({ first, next, item }: Chains, at: number, owner: number) {
  let held = owner >= 0 && owner < first.length ? first[owner] : -1
  while (held >= 0 && item[held] !== at) held = next[held]
  return held
}
/** Item `at` out of those of `owner`, its link let go. */
function unlink(chains: Chains, at: number, owner: number) {
  const { first, next } = chains,
    gone = linkOf(chains, at, owner)
  if (gone < 0) return
  let before = first[owner]
  if (before === gone) first[owner] = next[gone]
  else {
    while (next[before] !== gone) before = next[before]
    next[before] = next[gone]
  }
  next[gone] = chains.free
  chains.free = gone
  chains.sizes[owner]--
}

/** `chains` made again over the owners `eachOwner` names. */
function index(chains: Chains, eachOwner: EachOwner) {
  chains.first.fill(-1)
  chains.sizes.fill(0)
  chains.links = 0
  chains.free = -1
  eachOwner((at, owner) => {
    if (owner >= 0) link(chains, at, owner)
  })
}

/** Lists in `listed` the items of `chains` that the writes `from` to `to`, less one, name, ascending: each once, whichever of
 *  its owners named it and however many times. */
function listNamed(
  { first, next, item }: Chains,
  listed: ReturnType<typeof createMarkedList>,
  from: number,
  to: number,
  writtenRank: (write: number) => number,
) {
  // What a take that threw left listed is no longer the frame's.
  listed.clear()
  for (let write = from; write < to; write++) {
    const rank = writtenRank(write)
    if (rank < first.length)
      for (let link = first[rank]; link >= 0; link = next[link]) listed.add(item[link])
  }
  sortFirst(listed.list, listed.count)
}

/** `item`, read from `owners`, out of `chains`, `last`, read from `lastOwners`, taking its number. */
function leave(
  chains: Chains,
  item: number,
  owners: readonly number[],
  last: number,
  lastOwners: readonly number[],
) {
  for (const owner of owners) unlink(chains, item, owner)
  if (last === item) return
  for (const owner of lastOwners) {
    const moved = linkOf(chains, last, owner)
    if (moved >= 0) chains.item[moved] = item
  }
}

/** `item` in `chains` read from `owners`, no more from those of `before` that are none of them. */
function hand(chains: Chains, item: number, before: readonly number[], owners: readonly number[]) {
  // A set: a place may be that of thousands of copies.
  const kept = new Set(owners)
  for (const owner of before) if (!kept.has(owner)) unlink(chains, item, owner)
  for (const owner of owners)
    if (owner >= 0 && linkOf(chains, item, owner) < 0) link(chains, item, owner)
}

/** The item of `chains` read from `owner` that `is` tells, -1 for none. */
function itemRead(chains: Chains, owner: number, is: (item: number) => boolean) {
  if (owner < 0 || owner >= chains.first.length) return -1
  let held = chains.first[owner]
  while (held >= 0 && !is(chains.item[held])) held = chains.next[held]
  return held < 0 ? -1 : chains.item[held]
}

/** What a reader keeps to list the items its writes name. */
export function createWrittenItems() {
  const chains = createChains()
  /** The number of items the chains were made over, -1 when they no longer stand for them. */
  let indexed = -1
  const listed = createMarkedList()

  return {
    /** The items `take` listed, the list ascending from 0. */
    listed,
    /** The items changed — read as a whole, one lost or added —: the chains no longer hold them. */
    forget() {
      indexed = -1
    },
    /** `item`, one of those the chains hold or the next, is read from `owner` too: the chains, where they stand, hold it so. */
    own(item: number, owner: number) {
      if (indexed < 0) return
      if (owner >= 0 && linkOf(chains, item, owner) < 0) link(chains, item, owner)
      indexed = Math.max(indexed, item + 1)
    },
    /** `item`, read from `owners`, is no more, and `last`, the last item, read from `lastOwners`, takes its place:
     *  the chains, where they stand, still hold every item. */
    lost(item: number, owners: readonly number[], last: number, lastOwners: readonly number[]) {
      if (indexed < 0) return
      leave(chains, item, owners, last, lastOwners)
      indexed--
    },
    /** `item` is read from `owners` from now, no more from those of `before` that are none of them. */
    handed(item: number, before: readonly number[], owners: readonly number[]) {
      if (indexed >= 0) hand(chains, item, before, owners)
    },
    /** The item read from `owner` that `is` tells, -1 where the chains hold none. */
    itemOf(owner: number, is: (item: number) => boolean) {
      return indexed < 0 ? -1 : itemRead(chains, owner, is)
    },
    /** Lists the `count` items the writes `from` to `to`, less one, name, `eachOwner` naming each
     *  one's owners where the chains are made again; false where the poll of them all is due: no
     *  `writtenRank`, a number that is no earlier read, a write that named no rank or is no longer
     *  kept, or too many to list. */
    take(
      count: number,
      eachOwner: EachOwner,
      from: number,
      to: number,
      writtenRank: ((write: number) => number) | undefined,
    ) {
      const most = count >> 1
      if (!writtenRank || !(to > from && to - from <= most)) return false
      if (indexed !== count) {
        index(chains, eachOwner)
        indexed = count
      }
      if (!fewNamed(chains.sizes, from, to, writtenRank, most)) return false
      listNamed(chains, listed, from, to, writtenRank)
      return true
    },
  }
}
