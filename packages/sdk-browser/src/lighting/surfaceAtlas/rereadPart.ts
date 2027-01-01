import { resized } from '../../../../math/src/sequence/resized.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { Placed } from '../distanceField/placedIndex.ts'

/** Past this part of the roots, a read of them all costs no more. */
const MOST_READ = 1 / 4

/** A placement held, as its roots are read again: its place among them all, and its roots (`placements.ts` `Held`). */
interface Entry<R> {
  readonly slot: number
  readonly roots: readonly R[]
}

/** What is read of the placements held (`placements.ts` `PlacementState`). */
interface Holding<R, E> {
  readonly held: ReadonlySet<E>
  readonly strayed: ReadonlySet<E>
  readonly told?: { each(placed: Placed, root: R, visit: (entry: E) => void): void }
}

/** The read of the roots (`placements.ts` `createReread`): of those of `part` and the placements of `among`. */
type Read<R, E> = (
  into: SurfaceAtlas,
  roots: readonly R[],
  part: ArrayLike<number>,
  among: readonly E[],
  held: (entry: E) => void,
) => void

/** The places of `roots` to read and the placements among them, from those the writes named, those that strayed and the
 *  roots not `listed`, and the placements of the stand-ins that `left`; none where a whole read costs no more. */
function reachOf<R extends TrackedRoot, E extends Entry<R>>(
  state: Holding<R, E>,
  placedBy: (root: R) => Placed | undefined,
  roots: readonly R[],
  places: ReadonlyMap<R, number>,
  named: readonly E[],
  listed: Uint8Array,
  left: ReadonlySet<R>,
) {
  const among = new Set<E>(),
    ranks = new Set<number>()
  const join = (entry: E) => {
    if (among.has(entry) || !state.held.has(entry)) return
    among.add(entry)
    for (const root of entry.roots) {
      const place = places.get(root)
      if (place !== undefined) ranks.add(place)
    }
  }
  named.forEach(join)
  state.strayed.forEach(join)
  for (const root of left) {
    const own = placedBy(root)
    if (own) state.told!.each(own, root, join)
  }
  for (let place = 0; place < roots.length; place++)
    if (!listed[place] && !roots[place].retired) ranks.add(place)
  // A placement met adds its roots, which stand where the one that met it does.
  for (const place of ranks) {
    if (ranks.size > roots.length * MOST_READ) return undefined
    const root = roots[place]
    const own = root.retired ? undefined : placedBy(root)
    if (own) state.told!.each(own, root, join)
  }
  return {
    ranks: Int32Array.from(ranks).sort(),
    among: [...among].sort((a, b) => a.slot - b.slot),
  }
}

/**
 * THE ROOTS THAT CHANGED READ AGAIN, NOT THE OTHERS: what a whole read of the roots would leave, where the list only grew or a class
 * move handed roots from a generation to another. Read are the roots no placement was listed from — new, or taken back —, those of
 * the placements the writes name (`rootsRevision.ts`) or that strayed (`PlacementState.strayed`), and those of the
 * placements that stand where one of these does (`toldIndex.ts`). Each other placement stands where it was told, its
 * roots with it: a whole read would find it as it is.
 */
export function createPartRead<R extends TrackedRoot, E extends Entry<R>>(
  state: Holding<R, E>,
  placedBy: (root: R) => Placed | undefined,
  read: Read<R, E>,
  polls: {
    named(): E[] | undefined
    patched(roots: readonly R[], read: readonly E[], fresh: readonly E[]): void
  },
  ranker: {
    placesIn(roots: readonly R[]): ReadonlyMap<R, number> | undefined
  },
) {
  /** By place in the list: whether the root there was read since it was last retired. */
  let listed = new Uint8Array(0)
  let known = false
  /** The list last read. */
  let last: readonly R[] = []
  const settle = (roots: readonly R[], place: number) =>
    void (listed[place] = Number(!roots[place].retired))
  return {
    /** Reads again the roots of `roots` that changed; false, nothing read, where a whole read is due. Past its first
     *  `head` roots, where given, `roots` is another list: the stand-ins of the actors drawn now (`sharedHead`). */
    read(cache: SurfaceAtlas, roots: readonly R[], head = -1) {
      listed = resized(listed, roots.length)
      const left = new Set(head < 0 ? [] : last.slice(head))
      if (head >= 0) {
        for (let place = head; place < roots.length; place++)
          listed[place] = Number(left.delete(roots[place]))
        // The list may be shorter now: a root added past its end later was not read.
        listed.fill(0, roots.length)
      }
      const named = known && polls.named()
      const places = named && ranker.placesIn(roots)
      const reach = places && reachOf(state, placedBy, roots, places, named, listed, left)
      if (!reach) return false
      const fresh: E[] = []
      read(cache, roots, reach.ranks, reach.among, (entry) => fresh.push(entry))
      for (const place of reach.ranks) settle(roots, place)
      polls.patched(roots, reach.among, fresh)
      last = roots
      return true
    },
    /** `roots` were read as a whole. */
    whole(roots: readonly R[]) {
      listed = resized(listed, roots.length)
      listed.fill(0, roots.length)
      for (let place = 0; place < roots.length; place++) settle(roots, place)
      known = true
      last = roots
    },
    /** The next read is of them all: what the roots place is another. */
    forget: () => void (known = false),
  }
}
