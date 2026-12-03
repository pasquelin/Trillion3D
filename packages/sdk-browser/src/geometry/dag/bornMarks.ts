import { keptBefore, type Renumbering } from '../../placement/ranks/rankMap.ts'

/**
 * THE PLACEMENTS MADE SINCE A PYRAMID WAS DRAWN (#1618 I5): a pyramid is drawn at frames of its own
 * — a view's at its images, a shadow map set's at its frames —, and a placement made since it was
 * drawn is one it never saw. A mark holds the first rank of those. The count is taken as the frame
 * that builds the pyramid is encoded (`markEncoded`), in a mark of its own that every placement made
 * meanwhile lowers, and applied once that frame is submitted (`markDrawn`): a placement made between
 * the two — a part held for its slot, the roots landed meanwhile — is one the pyramid never saw.
 * Every placement made lowers a mark (`lowerMarks`), and a cut that
 * replaces the one the mark follows takes it at the ranks a compaction gave (`adoptMarks`). The cut's
 * kept poses hold their marks weakly: a mark let go with its pyramid leaves them. A mark its poses
 * do not follow (`follows`) — none drawn yet, or another cut's made anew — bounds nothing.
 */
export type BornMark = { bornFirst: number }

/** What a cut's kept poses hold of their marks: the marks, and the placements laid out. */
export type Marked = { marks: WeakRef<BornMark>[]; count: number }

/** Whether `k` follows `mark`: its first rank names `k`'s placements. The marks let go leave. */
export function follows(k: Marked, mark: BornMark) {
  pruneMarks(k.marks)
  return k.marks.some((held) => held.deref() === mark)
}

/** The marks let go — a pyramid dropped unsubmitted, a view gone — leave `marks`: it stays bounded
 *  by the pyramids that live, placement made or not. */
function pruneMarks(marks: WeakRef<BornMark>[]) {
  let kept = 0
  for (const held of marks) if (held.deref()) marks[kept++] = held
  marks.length = kept
}

/** A pyramid is being encoded at the poses `k` holds now: the mark of the placements made from now
 *  on, which `markDrawn` applies once its frame is submitted. */
export function markEncoded(k: Marked): BornMark {
  pruneMarks(k.marks)
  const pending = { bornFirst: k.count }
  k.marks.push(new WeakRef(pending))
  return pending
}

/** `mark`'s pyramid, encoded as `pending` was taken (`markEncoded`), was submitted: `mark` holds the
 *  placements made since that encode, and `k` follows it from then on. Where `k` does not follow
 *  `pending` — a cut made anew since —, `mark` bounds nothing. */
export function markDrawn(k: Marked, mark: BornMark, pending: BornMark) {
  const taken = follows(k, pending)
  unfollow(k, pending)
  if (!taken) return unfollow(k, mark)
  mark.bornFirst = pending.bornFirst
  if (!follows(k, mark)) k.marks.push(new WeakRef(mark))
}

/** `k` follows `mark` no more. */
function unfollow(k: Marked, mark: BornMark) {
  const at = k.marks.findIndex((held) => held.deref() === mark)
  if (at >= 0) k.marks.splice(at, 1)
}

/** Placements from rank `first` on were made: every mark holds them; the marks let go leave. */
export function lowerMarks(marks: WeakRef<BornMark>[], first: number) {
  let kept = 0
  for (const held of marks) {
    const mark = held.deref()
    if (!mark) continue
    mark.bornFirst = Math.min(mark.bornFirst, first)
    marks[kept++] = held
  }
  marks.length = kept
}

/** `older`'s marks, taken by the cut that replaces it: those it held made since, at their new ranks
 *  where a compaction renumbered them (`ranks`), and those it adds behind its `before` placements. */
export function adoptMarks(older: WeakRef<BornMark>[], before: number, ranks?: Renumbering) {
  const taken: WeakRef<BornMark>[] = []
  for (const held of older) {
    const mark = held.deref()
    if (!mark) continue
    const born = Math.min(mark.bornFirst, before)
    mark.bornFirst = ranks ? keptBefore(ranks, born) : born
    taken.push(held)
  }
  older.length = 0
  return taken
}
