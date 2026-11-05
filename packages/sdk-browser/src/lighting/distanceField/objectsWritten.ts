import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import type { TrackedObject } from './objectTable.ts'

/**
 * THE PLACEMENTS A RUN OF WRITES CAN HAVE CHANGED, for a poll that walks them alone
 * (`objectTracker.ts`): the writes name ranks of the cut's roots (`rootWritten`), and a placement
 * reads the root it stands for, a stand-in that of its world root (`standsFor`, `hlodObjects.ts`).
 * A rank's placements are held in chains over the table's indices, an index made again at the first
 * read after the table lost a placement or was read as a whole; a frame that writes nothing, or
 * everything, makes none. A placement listed for nothing costs a poll that finds it level, so a rank
 * of another session's is harmless. Past half the placements, a poll of them all costs no more.
 */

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

/** Whether each of the writes `from` to `to`, less one, named a rank and they name `most` placements
 *  at most, `sizes` a rank's count: told before any is listed. A rank named twice counts twice,
 *  which only sends a frame to the poll of them all sooner. */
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

/** What a tracker keeps to list the placements its writes name. */
export function createWrittenObjects() {
  /** The first placement of each rank, the one after each placement (-1 past the last), a count. */
  let first = new Int32Array(0),
    next = new Int32Array(0),
    sizes = new Int32Array(0),
    // The placements the chains were made over: only a whole read adds one, and that forgets them,
    // so a table of another length lost some since.
    indexed = -1
  const listed = createMarkedList()

  const index = (objects: readonly TrackedObject[]) => {
    first.fill(-1)
    sizes.fill(0)
    next = resized(next, objects.length)
    for (let at = objects.length - 1; at >= 0; at--) {
      const { root, rank } = objects[at]
      const owner = root.standsFor ?? rank
      first = resized(first, owner + 1, -1)
      sizes = resized(sizes, owner + 1)
      sizes[owner]++
      next[at] = first[owner]
      first[owner] = at
    }
    indexed = objects.length
  }

  return {
    /** The placements `take` listed, the list ascending from 0. */
    listed,
    /** The placements were read as a whole: a rank's are not those the chains hold. */
    forget() {
      indexed = -1
    },
    /** Lists the placements the writes `from` to `to`, less one, name; false where the poll of them
     *  all is due: no `writtenRank`, a number that is no earlier read, a write that named no rank or
     *  is no longer kept, or too many to list. */
    take(
      objects: readonly TrackedObject[],
      from: number,
      to: number,
      writtenRank: ((write: number) => number) | undefined,
    ) {
      const most = objects.length >> 1
      if (!writtenRank || !(to > from && to - from <= most)) return false
      if (indexed !== objects.length) index(objects)
      if (!fewNamed(sizes, from, to, writtenRank, most)) return false
      // What a sync that threw left listed is no longer the frame's.
      listed.clear()
      for (let write = from; write < to; write++) {
        const rank = writtenRank(write)
        let at = rank < first.length ? first[rank] : -1
        // A rank's placements are listed together: one listed, all are.
        if (at < 0 || !listed.add(at)) continue
        for (at = next[at]; at >= 0; at = next[at]) listed.add(at)
      }
      sortFirst(listed.list, listed.count)
      return true
    },
  }
}
