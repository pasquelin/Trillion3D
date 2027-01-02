import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { sharedHead } from '../distanceField/joinedRoots.ts'

/** The rank, in the cut's tables, `root` stands as in a list of roots, -1 where it is none of them. */
export type RankOfRoot = (root: TrackedRoot | undefined, roots: readonly TrackedRoot[]) => number

/** The rank, in the cut's tables, each root of a list stands as: kept for the list it was last asked of, until the list
 *  is read as a whole again (`forget`). */
export function createRanker() {
  /** The place of each root of the list the ranks were last asked of, its last where it stands
   *  twice: written over in place when the list is read again, so a list of the same roots makes
   *  nothing. */
  const places = new Map<TrackedRoot, number>()
  let ranked: readonly TrackedRoot[] | undefined
  let rankedCount = -1
  /** A root its list no longer holds where it was placed is out of it: let go. */
  const sweep = (place: number, root: TrackedRoot) => {
    if (ranked![place] !== root) places.delete(root)
  }
  /** The rank, in the cut's tables, `root` of `roots` stands as — its place, or the one it stands
   *  for —, -1 for a root that is none of them. */
  const level = (roots: readonly TrackedRoot[]) => {
    if (ranked === roots && rankedCount === roots.length) return
    // The same list, grown, or one that differs by its stand-ins: its first roots stand where they stood.
    const grown = ranked === roots && rankedCount < roots.length,
      head = grown ? rankedCount : sharedHead(ranked, rankedCount, roots),
      before = ranked
    for (let place = Math.max(0, head); place < roots.length; place++)
      places.set(roots[place], place)
    ranked = roots
    rankedCount = roots.length
    if (head < 0) places.forEach(sweep)
    else if (!grown)
      for (let place = head; place < before!.length; place++) {
        const root = before![place]
        sweep(places.get(root)!, root)
      }
  }
  const rankOf = (root: TrackedRoot | undefined, roots: readonly TrackedRoot[]) => {
    level(roots)
    const place = root && places.get(root)
    return place === undefined ? -1 : (root!.standsFor ?? place)
  }
  /** The ranks read again at the next ask: the list was read as a whole again, its ranks naming other roots maybe — a
   *  compaction of the ranks keeps the list and may keep its length. */
  return Object.assign(rankOf, {
    forget: () => void (ranked = undefined),
    /** The place of each root of `roots`, none where one stands twice. */
    placesIn(roots: readonly TrackedRoot[]): ReadonlyMap<TrackedRoot, number> | undefined {
      level(roots)
      return places.size === roots.length ? places : undefined
    },
  })
}
