import { ANY_RANK, rootsRevision, writtenRank } from '../selection/rootsRevision.ts'
import { createSparseInts } from '../cut/sparseInts.ts'
import { UNSEATED } from '../selection/placements.ts'
import { CASTS_NO_SHADOW_MAP } from '../../visibility/shader/spriteWgsl.ts'

/** What a placement shows of its primitive's cluster records, one bit each: drawn by the views
 *  (`VIEWS`), cast into the shadow maps (`MAPS`). */
export const VIEWS = 1,
  MAPS = 2

/** What a root reads to say what it shows: its pages, the one list its placements share, its
 *  flags (`ClusterRoot.parked`, `ClusterRoot.hidden`) and its mark (`ClusterRoot.mark`). */
export type ShownRoot = {
  readonly pages: readonly unknown[]
  readonly parked?: boolean
  readonly hidden?: boolean
  readonly mark?: number
}

/** What root `root` shows: a parked one nothing — every cut skips it, the light cuts included
 *  (`settleRoot`, `../../placement/hidden.ts`) —; else the views draw it unless it is hidden, and
 *  the maps unless its mark casts none into them (`CASTS_NO_SHADOW_MAP`: `castShadow` false, a
 *  sprite, a primitive the maps leave out — what the casters' flags read, `castFlagsOf`). A hidden
 *  one that is not parked casts its shadow while hidden (`castsWhileHidden`): the maps alone. */
const showsOf = (root: ShownRoot) =>
  root.parked ? 0 : (root.hidden ? 0 : VIEWS) | ((root.mark ?? 0) & CASTS_NO_SHADOW_MAP ? 0 : MAPS)

/** The counts of one session's placements by their primitive's first record (`baseOf`), and what
 *  each root gave them, by rank. */
type Counts = {
  gave: ReturnType<typeof createSparseInts>
  views: ReturnType<typeof createSparseInts>
  maps: ReturnType<typeof createSparseInts>
  revision: number
  count: number
}

/** Root `rank` gives `shows` to the primitive whose first record is `base`. */
function give(c: Counts, rank: number, base: number, shows: number) {
  c.gave.set(rank, shows + 1)
  count(c, base, shows, 1)
}

/** The primitive whose first record is `base` shown `by` placements more as `shows` says: none is
 *  counted while its placement has no record (`UNSEATED`). */
function count(c: Counts, base: number, shows: number, by: 1 | -1) {
  if (base >= UNSEATED) return
  if (shows & VIEWS) c.views.add(base, by)
  if (shows & MAPS) c.maps.add(base, by)
}

/** Every root of `roots` counted anew. */
function recount(c: Counts, roots: readonly ShownRoot[], baseOf: (rank: number) => number) {
  c.gave.clear()
  c.views.clear()
  c.maps.clear()
  for (let rank = 0; rank < roots.length; rank++) give(c, rank, baseOf(rank), showsOf(roots[rank]))
  c.count = roots.length
}

/** Whether adding `delta` to `base`'s count in `counts` took it to one from none, or to none. */
const crosses = (counts: Counts['views'], base: number, delta: 1 | -1) =>
  counts.add(base, delta) === (delta > 0 ? 1 : 0)

/** Root `rank`, written, read again: where what it shows changed, its primitive's counts follow,
 *  and `crossed` hears the primitive where one came to count none or one. */
function regive(
  c: Counts,
  root: ShownRoot,
  rank: number,
  base: number,
  crossed: (base: number, length: number) => void,
) {
  const was = c.gave.get(rank) - 1,
    now = showsOf(root)
  if (was === now) return
  c.gave.set(rank, now + 1)
  if (base >= UNSEATED) return
  let moved = false
  if ((was ^ now) & VIEWS) moved = crosses(c.views, base, now & VIEWS ? 1 : -1) || moved
  if ((was ^ now) & MAPS) moved = crosses(c.maps, base, now & MAPS ? 1 : -1) || moved
  if (moved) crossed(base, root.pages.length)
}

/**
 * WHICH PRIMITIVES SOME PLACEMENT SHOWS: one record serves every placement of its primitive
 * (#1235), so a record is drawn by the views while one of its placements is (`VIEWS`), and cast
 * into the maps while one casts (`MAPS`). Each primitive is counted by its first record (`baseOf`:
 * the shift its placements share), from what each root shows (`showsOf`).
 *
 * The counts follow the roots' one journal (`rootsRevision`): every write of a root's flags calls
 * `rootWritten` beside it, so a root hidden, shown, parked, taken back or set to cast while hidden
 * is read again, it alone, and roots that joined behind the others are counted beside them. Every root is counted anew where the records' bases moved (a cut made
 * again, `whole`), where the roots are fewer, or where a write named none or is no longer kept. A frame
 * that wrote no root compares two integers.
 */
export function createShownPrimitives() {
  const c: Counts = {
    ...{ gave: createSparseInts(), views: createSparseInts(), maps: createSparseInts() },
    ...{ revision: 0, count: -1 },
  }
  return {
    /** What the primitive whose first record is `base` shows (`VIEWS`, `MAPS`). */
    shows: (base: number) =>
      (c.views.get(base) > 0 ? VIEWS : 0) | (c.maps.get(base) > 0 ? MAPS : 0),
    /**
     * The counts brought level with `roots`, `baseOf` giving each rank's primitive's first record:
     * the roots written since and those that joined alone, `crossed` hearing each primitive whose count came to one or to
     * none, with its pages' count. Returns whether every root was counted anew instead: then
     * `crossed` heard nothing, and every record is to be read again.
     */
    follow(
      roots: readonly ShownRoot[],
      baseOf: (rank: number) => number,
      whole: boolean,
      crossed: (base: number, length: number) => void,
    ) {
      const revision = rootsRevision(),
        from = c.revision
      c.revision = revision
      if (whole || c.count < 0 || roots.length < c.count) return (recount(c, roots, baseOf), true)
      // One that joined showed nothing before.
      for (; c.count < roots.length; c.count++) {
        c.gave.set(c.count, 1)
        regive(c, roots[c.count], c.count, baseOf(c.count), crossed)
      }
      for (let write = from; write < revision; write++) {
        const rank = writtenRank(write)
        if (rank === ANY_RANK) return (recount(c, roots, baseOf), true)
        if (rank < roots.length) regive(c, roots[rank], rank, baseOf(rank), crossed)
      }
      return false
    },
    /** Root `rank`'s primitive has its first record at `base`, where it was at `was`: what the root
     *  showed there, it shows here (`../dag/runtime/runtimeSeats.ts`). */
    move(rank: number, was: number, base: number) {
      const shows = c.gave.get(rank) - 1
      if (shows < 0 || was === base) return
      count(c, was, shows, -1)
      count(c, base, shows, 1)
    },
    get bytes() {
      return c.gave.byteLength + c.views.byteLength + c.maps.byteLength
    },
  }
}
