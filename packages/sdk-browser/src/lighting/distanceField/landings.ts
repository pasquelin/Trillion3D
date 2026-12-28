import { mixed, wordsOfDoubles } from './placedIndex.ts'
import type { TrackedRoot } from './objectTable.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'

/** The roots a frame places of the fields that landed, about: a landing of no more is placed at once. */
const MOST_PLACED = 8192

/** A list of roots, each with its rank as it was read: emptied and written over, its arrays only grow. */
export const noRoots = () => ({
  ranks: new Int32Array(4),
  roots: [] as (TrackedRoot | undefined)[],
  count: 0,
})
export type Roots = ReturnType<typeof noRoots>

export function add(to: Roots, rank: number, root: TrackedRoot) {
  to.ranks = resized(to.ranks, to.count + 1)
  to.ranks[to.count] = rank
  to.roots[to.count++] = root
}

/** `roots` lets go of the roots it lists. */
export function empty(roots: Roots) {
  roots.roots.fill(undefined, 0, roots.count)
  roots.count = 0
}

const at = wordsOfDoubles()
/** The part of each root heard, filled and read within one `part`. */
let parted = new Uint16Array(64)

/** The part of `parts` a root at world `w` is in, by a hash of its place, its turn and its scale: two roots at one world share theirs. */
function partOf(w: ArrayLike<number>, parts: number) {
  let hash = mixed(at, 0, w[12] + 3 * w[0] + 5 * w[1])
  hash = mixed(at, hash, w[13] + 3 * w[5] + 5 * w[6])
  hash = mixed(at, hash, w[14] + 3 * w[10] + 5 * w[8])
  return ((hash >>> 16) * parts) >>> 16
}

/** The ranks heard, ascending with their roots, follow in `waiting` parted, where each part ends in `ends`. */
function part(heard: Roots, waiting: Roots, ends: number[]) {
  const { count, ranks, roots } = heard
  const parts = ceilDiv(count, MOST_PLACED),
    first = ends.length
  let from = waiting.count
  for (let of = 0; of < parts; of++) ends.push(0)
  parted = resized(parted, count)
  for (let k = 0; k < count; k++) {
    ends[first + (parted[k] = partOf(roots[k]!.world.elements, parts))]++
    // Room made for it: its place comes once each part is counted.
    add(waiting, ranks[k], roots[k]!)
  }
  // Where each part begins, then, its roots put there one after the other, where it ends.
  for (let of = first; of < ends.length; of++) {
    const held = ends[of]
    ends[of] = from
    from += held
  }
  for (let k = 0; k < count; k++) {
    const to = ends[first + parted[k]]++
    waiting.ranks[to] = ranks[k]
    waiting.roots[to] = roots[k]
  }
}

/**
 * THE ROOTS WHOSE FIELD LANDED, TILL A FRAME PLACES THEM: a mesh of thousands of copies is placed a part a frame, so that no frame waits
 * for them all. Two roots at one world are one placement, so a part takes both: a landing is parted by the worlds of its roots. In
 * a part the ranks ascend; the parts of a landing follow those of the landings before.
 */
export function createLandings() {
  /** The roots of the landing being heard, then those that wait, parted. */
  const heard = noRoots(),
    waiting = noRoots()
  /** Where each part ends in `waiting`, and the next one to place. */
  const ends: number[] = []
  let next = 0
  /** How many of `waiting` were placed. */
  const placed = () => (next ? ends[next - 1] : 0)
  const clear = () => {
    empty(waiting)
    ends.length = next = 0
  }
  return {
    /** Whether a part waits to be placed. */
    get waiting() {
      return next < ends.length
    },
    /** `root`, at `rank`, is one of the landing: heard rank after rank. */
    hear: (rank: number, root: TrackedRoot) => add(heard, rank, root),
    /** The landing was heard whole. */
    heard() {
      part(heard, waiting, ends)
      empty(heard)
    },
    /** Visits the roots of the next part, with those after it a frame has room for, or of every part (`all`); false, none taken,
     *  where a rank holds another root than the one heard, or one a class move retired since: the roots are then read again as a
     *  whole. */
    take(
      roots: readonly TrackedRoot[],
      all: boolean,
      visit: (root: TrackedRoot, rank: number) => void,
    ) {
      const from = placed()
      let end = next + 1
      // The parts after it that a frame has room for go with it: small landings never queue behind one another.
      while (end < ends.length && (all || ends[end] - from <= MOST_PLACED)) end++
      for (let k = from; k < ends[end - 1]; k++) {
        const root = waiting.roots[k]!
        if (roots[waiting.ranks[k]] !== root || root.retired) return false
        visit(root, waiting.ranks[k])
      }
      next = end
      if (next === ends.length) clear()
      return true
    },
    /** The roots that wait, none where no part does. */
    left: () =>
      next < ends.length
        ? new Set(waiting.roots.slice(placed(), waiting.count) as TrackedRoot[])
        : undefined,
    /** The roots were read as a whole: none waits. */
    clear,
  }
}

export type Landings = ReturnType<typeof createLandings>
