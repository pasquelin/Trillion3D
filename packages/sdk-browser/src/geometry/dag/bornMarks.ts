import { keptBefore, type Renumbering } from '../../placement/ranks/rankMap.ts'
import type { StampKind } from '../../gpu/core/stampOnSubmit.ts'

/**
 * THE PLACEMENTS MADE SINCE A PYRAMID WAS DRAWN (#1618 I5): a pyramid is drawn at frames of its own
 * — a view's at its images, a shadow map set's at its frames —, and a placement made since it was
 * drawn is one it never saw. A mark holds the first rank of those. The count is taken as the frame
 * that builds the pyramid is encoded (`markEncoded`), in a mark of its own that every placement made
 * meanwhile lowers, and applied once that frame is submitted (`markDrawn`): a placement made between
 * the two — a part held for its slot, the roots landed meanwhile — is one the pyramid never saw. The
 * pending mark is the encoder's that builds the pyramid (`TAKEN_MARK`, `stampRecord`): it lands at
 * that encoder's submit alone, and lets go of the poses as that encoder settles.
 * Every placement made lowers a mark (`lowerMarks`), and a cut that
 * replaces the one the mark follows takes it at the ranks a compaction gave (`adoptMarks`). The cut's
 * kept poses hold their marks weakly: a mark let go with its pyramid leaves them. A mark its poses
 * do not follow (`follows`) — none drawn yet, or another cut's made anew — bounds nothing.
 */
export type BornMark = {
  bornFirst: number
  /** The mark held weakly, made once: what the kept poses hold of it. */
  ref?: WeakRef<BornMark>
  /** The kept poses that hold it now, weakly: those a replacing cut took it into (`adoptMarks`). A
   *  pending mark holds them from its encode (`markEncoded`) until it lands (`markDrawn`), none after. */
  holder?: WeakRef<Marked>
}

/** What a cut's kept poses hold of their marks: the marks, and the placements laid out; held weakly
 *  by their marks through `self`, made once. */
export type Marked = { marks: WeakRef<BornMark>[]; count: number; self?: WeakRef<Marked> }

/** Where `k` holds `mark` in its marks, -1 none; the marks let go leave first. */
function indexOf(k: Marked, mark: BornMark) {
  pruneMarks(k.marks)
  const { marks } = k
  for (let at = 0; at < marks.length; at++) if (marks[at]!.deref() === mark) return at
  return -1
}

/** Whether `k` follows `mark`: its first rank names `k`'s placements. The marks let go leave. */
export const follows = (k: Marked, mark: BornMark) => indexOf(k, mark) >= 0

/** `k` follows `mark` from now on. */
function follow(k: Marked, mark: BornMark) {
  if (indexOf(k, mark) < 0) k.marks.push((mark.ref ??= new WeakRef(mark)))
  mark.holder = k.self ??= new WeakRef(k)
}

/** The marks let go — a pyramid dropped unsubmitted, a view gone — leave `marks`: it stays bounded
 *  by the pyramids that live, placement made or not. */
function pruneMarks(marks: WeakRef<BornMark>[]) {
  let kept = 0
  for (let at = 0; at < marks.length; at++) if (marks[at]!.deref()) marks[kept++] = marks[at]!
  marks.length = kept
}

/** A pyramid is being encoded at the poses `k` holds now: `pending`, the caller's own, takes the mark
 *  of the placements made from now on, which `markDrawn` applies once its frame is submitted. At no
 *  poses — a frame encoded without them —, `pending` holds none: an encode before it, dropped
 *  unsubmitted, lands nothing. */
export function markEncoded(k: Marked | undefined, pending: BornMark) {
  const before = pending.holder?.deref()
  if (before && before !== k) unfollow(before, pending)
  pending.holder = undefined
  if (!k) return
  pending.bornFirst = k.count
  follow(k, pending)
}

/** `pending` lands nothing: the poses that hold it — its encode's, or a cut's that took it since —
 *  follow it no more. */
function letGo(pending: BornMark) {
  const holder = pending.holder?.deref()
  if (holder) unfollow(holder, pending)
  pending.holder = undefined
}

/** What an encoder took of a target's mark (`markEncoded`): its own pending mark, pooled. */
export type TakenMark = { readonly pending: BornMark }

/** The target's mark takes, once the encoder that took it is submitted, the pending mark that
 *  encoder took at its encode, in the cut that holds it now (`markDrawn`); the record emptied as the
 *  encoder settles — applied, or dropped unsubmitted —, the pending mark held by no poses
 *  (`stampRecord`). */
export const TAKEN_MARK: StampKind<{ born: BornMark }, TakenMark> = {
  make: () => ({ pending: { bornFirst: 0 } }),
  clear: (taken) => letGo(taken.pending),
  apply: (target, taken) => markDrawn(target.born, taken.pending),
}

/** `mark`'s pyramid, encoded as `pending` was taken (`markEncoded`), was submitted: `mark` holds the
 *  placements made since that encode, in the kept poses that hold `pending` now — the cut it was
 *  taken in, or the one that replaced it meanwhile —, which follow `mark` from then on. Where none
 *  holds `pending` — a cut made anew since —, `mark` bounds nothing. `pending` lands once: a submit
 *  with no encode taken since — none, or one at no poses — leaves `mark` as it stands. */
export function markDrawn(mark: BornMark, pending: BornMark) {
  const taken = pending.holder
  if (!taken) return
  pending.holder = undefined
  const k = taken.deref(),
    before = mark.holder?.deref()
  if (before && before !== k) unfollow(before, mark)
  mark.holder = undefined
  if (!k) return
  // One walk of `k`'s marks, the let go gone: where it holds `pending` and `mark`.
  pruneMarks(k.marks)
  const { marks } = k
  let atPending = -1,
    atMark = -1
  for (let at = 0; at < marks.length; at++) {
    const held = marks[at]!.deref()
    if (held === pending) atPending = at
    else if (held === mark) atMark = at
  }
  if (atPending < 0) {
    if (atMark >= 0) marks.splice(atMark, 1)
    return
  }
  // `mark` takes `pending`'s place, its rank.
  mark.bornFirst = pending.bornFirst
  marks[atPending] = mark.ref ??= new WeakRef(mark)
  if (atMark >= 0) marks.splice(atMark, 1)
  mark.holder = k.self ??= new WeakRef(k)
}

/** `k` follows `mark` no more. */
function unfollow(k: Marked, mark: BornMark) {
  const at = indexOf(k, mark)
  if (at >= 0) k.marks.splice(at, 1)
}

/** Placements from rank `first` on were made: every mark holds them; the marks let go leave. */
export function lowerMarks(marks: WeakRef<BornMark>[], first: number) {
  let kept = 0
  for (let at = 0; at < marks.length; at++) {
    const mark = marks[at]!.deref()
    if (!mark) continue
    mark.bornFirst = Math.min(mark.bornFirst, first)
    marks[kept++] = marks[at]!
  }
  marks.length = kept
}

/** `older`'s marks, taken by `k`, the cut that replaces it: those it held made since, at their new
 *  ranks where a compaction renumbered them (`ranks`), and those it adds behind its `before`
 *  placements; each held by `k` from now on. */
export function adoptMarks(
  k: Marked,
  older: WeakRef<BornMark>[],
  before: number,
  ranks?: Renumbering,
) {
  const taken: WeakRef<BornMark>[] = []
  const self = (k.self ??= new WeakRef(k))
  for (const held of older) {
    const mark = held.deref()
    if (!mark) continue
    const born = Math.min(mark.bornFirst, before)
    mark.bornFirst = ranks ? keptBefore(ranks, born) : born
    mark.holder = self
    taken.push(held)
  }
  older.length = 0
  return taken
}
