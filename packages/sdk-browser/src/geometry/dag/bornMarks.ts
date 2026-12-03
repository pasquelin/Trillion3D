import { keptBefore, type Renumbering } from '../../placement/ranks/rankMap.ts'

/**
 * THE PLACEMENTS MADE SINCE A PYRAMID OF ITS OWN, for a view whose pyramid is drawn at other images
 * than the camera's (`Kept.bornFirst`, made since the last drawn image of any view): a shadow map
 * set's, built at its own frames, a side view's drawn between them (#1618 I5). A mark holds the
 * first rank of the placements made since it was last drawn (`markDrawn`): every placement made
 * lowers it (`lowerMarks`), as it lowers the camera's, and a cut that replaces the one the mark
 * follows takes it at the ranks a compaction gave (`adoptMarks`). A mark its poses do not follow
 * (`follows`) — none yet, or another cut's made anew — bounds nothing.
 */
export type BornMark = { bornFirst: number }

/** What a cut's kept poses hold of their marks: the marks, and the placements laid out. */
type Marked = { marks: BornMark[]; count: number }

/** Whether `k` follows `mark`: its first rank names `k`'s placements. */
export const follows = (k: Marked, mark: BornMark) => k.marks.includes(mark)

/** `mark`'s pyramid was drawn — submitted — at the poses `k` holds now: no placement it follows was
 *  made since. `k` follows it from then on. */
export function markDrawn(k: Marked, mark: BornMark) {
  if (!follows(k, mark)) k.marks.push(mark)
  mark.bornFirst = k.count
}

/** Placements from rank `first` on were made: every mark holds them. */
export function lowerMarks(marks: readonly BornMark[], first: number) {
  for (const mark of marks) mark.bornFirst = Math.min(mark.bornFirst, first)
}

/** `older`'s marks, taken by the cut that replaces it: those it held made since, at their new ranks
 *  where a compaction renumbered them (`ranks`), and those it adds behind its `before` placements. */
export function adoptMarks(older: BornMark[], before: number, ranks?: Renumbering) {
  for (const mark of older) {
    const born = Math.min(mark.bornFirst, before)
    mark.bornFirst = ranks ? keptBefore(ranks, born) : born
  }
  const taken = [...older]
  older.length = 0
  return taken
}
