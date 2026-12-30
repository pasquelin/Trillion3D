import { ANY_RANK, rootsRevision, writtenRank } from './rootsRevision.ts'

/** Visits the ranks of a list of the cut's roots that may read otherwise than at the last visit: every one of another list, of ranks
 *  that name other roots (`at`, the layout's `ranksEpoch`, none where the list is not the cut's) or where `whole` asks it; else those
 *  the root writes name (`rootsRevision.ts`), a rank once a write, and those that joined behind. */
export function createLookedRanks() {
  let list: readonly unknown[] | undefined,
    count = 0,
    index: number | undefined,
    revision = 0
  /** Whether the writes since `revision` each name a rank and are fewer than the roots read. */
  const named = (to: number) => {
    if (to - revision > count) return false
    for (let write = revision; write < to; write++)
      if (writtenRank(write) === ANY_RANK) return false
    return true
  }
  return (
    roots: readonly unknown[],
    placed: number,
    at: number | undefined,
    whole: boolean,
    look: (rank: number) => void,
  ) => {
    const to = rootsRevision()
    let from = 0
    if (
      !whole &&
      at !== undefined &&
      list === roots &&
      index === at &&
      placed >= count &&
      named(to)
    ) {
      from = count
      for (let write = revision; write < to; write++)
        if (writtenRank(write) < from) look(writtenRank(write))
    }
    for (let rank = from; rank < placed; rank++) look(rank)
    list = roots
    count = placed
    index = at
    revision = to
  }
}
