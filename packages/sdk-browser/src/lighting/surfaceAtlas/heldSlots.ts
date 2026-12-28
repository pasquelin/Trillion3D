import { createWrittenItems } from '../../geometry/selection/writtenItems.ts'
import { writtenRank } from '../../geometry/selection/rootsRevision.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { RankOfRoot } from './rootRanks.ts'

/** A placement held, as its slot keeps it (`placements.ts` `Held`). */
interface Slotted {
  slot: number
  rank: number
  readonly root: TrackedRoot
  readonly roots: readonly TrackedRoot[]
}

/** No roots: what a slot let go reads. */
const NO_ROOTS: readonly never[] = []

/** The slots let go past which, with as many as the placements held, a whole read lists them again: else they add up. */
const MOST_LEFT = 1024

/**
 * THE PLACEMENTS HELD, BY SLOT: in the order they came, each found by the ranks of its roots, so that the root writes name those they
 * concern (`createWrittenItems`). A whole read of the roots lists them all again (`relisted`); a read of a part of
 * them (`patched`) keeps the list, a placement let go leaving its slot, and owes those it read a poll.
 */
export function createHeldSlots<E extends Slotted>(held: ReadonlySet<E>, rankOfRoot: RankOfRoot) {
  const written = createWrittenItems(),
    { listed } = written,
    owed = new Set<E>()
  let entries: (E | undefined)[] = [],
    roots: readonly TrackedRoot[] = []
  const owners = (visit: (item: number, owner: number) => void) => {
    for (let at = 0; at < entries.length; at++)
      for (const root of entries[at]?.roots ?? NO_ROOTS) visit(at, rankOfRoot(root, roots))
  }
  /** Lists the slots the writes `from` to `to`, less one, name; false where they name too many or no root. */
  const listWritten = (from: number, to: number) => {
    listed.clear()
    return from === to || written.take(entries.length, owners, from, to, writtenRank)
  }
  /** `entry` was read again: it takes its ranks, and is owed a poll. */
  const read = (entry: E) => {
    entry.rank = rankOfRoot(entry.root, roots)
    for (const root of entry.roots) written.own(entry.slot, rankOfRoot(root, roots))
    owed.add(entry)
  }
  return {
    /** The placements owed a poll, emptied once they had it. */
    owed,
    at: (slot: number) => entries[slot],
    relisted(list: readonly TrackedRoot[], all: (E | undefined)[]) {
      roots = list
      entries = all
      written.forget()
      if (owed.size) owed.clear()
    },
    named(from: number, to: number) {
      if (entries.length > 2 * held.size + MOST_LEFT || !listWritten(from, to)) return undefined
      const slots = Array.from(listed.list.subarray(0, listed.count))
      return slots.flatMap((slot) => entries[slot] ?? [])
    },
    /** The placements of `among` were read again, and `fresh` with them for the first time, from `list`. */
    patched(list: readonly TrackedRoot[], among: readonly E[], fresh: readonly E[]) {
      roots = list
      for (const entry of among)
        if (held.has(entry)) read(entry)
        else entries[entry.slot] = undefined
      for (const entry of fresh) {
        entry.slot = entries.push(entry) - 1
        read(entry)
      }
    },
    /** The slots to poll, in order: those the writes `from` to `to`, less one, name and those owed; none where a poll of them
     *  all is due. */
    due(from: number, to: number) {
      if (!listWritten(from, to)) return undefined
      for (const { slot } of owed) listed.add(slot)
      if (owed.size) listed.list.subarray(0, listed.count).sort()
      return listed
    },
  }
}
