import { keptBefore, type Renumbering } from '../../placement/ranks/rankMap.ts'

/**
 * THE PLACEMENTS MADE SINCE A PYRAMID WAS DRAWN (#1618 I5): a pyramid is drawn at frames of its own
 * — a view's at its images, a shadow map set's at its frames —, and a placement made since it was
 * drawn is one it never saw. A mark holds the first rank of those, reset as the frame that built the
 * pyramid is submitted (`markDrawn`): every placement made lowers it (`lowerMarks`), and a cut that
 * replaces the one the mark follows takes it at the ranks a compaction gave (`adoptMarks`). The cut's
 * kept poses hold their marks weakly: a mark let go with its pyramid leaves them. A mark its poses
 * do not follow (`follows`) — none drawn yet, or another cut's made anew — bounds nothing.
 */
export type BornMark = { bornFirst: number }

/** What a cut's kept poses hold of their marks: the marks, and the placements laid out. */
export type Marked = { marks: WeakRef<BornMark>[]; count: number }

/** Whether `k` follows `mark`: its first rank names `k`'s placements. */
export const follows = (k: Marked, mark: BornMark) => k.marks.some((held) => held.deref() === mark)

/** `mark`'s pyramid was drawn — submitted — at the poses `k` holds now: no placement it follows was
 *  made since. `k` follows it from then on. */
export function markDrawn(k: Marked, mark: BornMark) {
  if (!follows(k, mark)) k.marks.push(new WeakRef(mark))
  mark.bornFirst = k.count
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
