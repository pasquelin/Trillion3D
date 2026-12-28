import { hashOf, wordsOfDoubles } from './placedIndex.ts'
import type { TrackedRoot } from './objectTable.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'

/** The roots a frame places of the fields that landed, about: a landing of no more is placed at once. */
const MOST_PLACED = 8192

/** What each root is hashed as placing: their world alone parts them. */
const PLACED = { mesh: 0, hlodCell: false }

const noRoots = () => ({
  ranks: new Int32Array(64),
  roots: [] as (TrackedRoot | undefined)[],
  count: 0,
})
type Roots = ReturnType<typeof noRoots>

function add(to: Roots, rank: number, root: TrackedRoot) {
  to.ranks = resized(to.ranks, to.count + 1)
  to.ranks[to.count] = rank
  to.roots[to.count++] = root
}

function empty(roots: Roots) {
  roots.roots.fill(undefined, 0, roots.count)
  roots.count = 0
}

const at = wordsOfDoubles()
/** The part of each root heard, filled and read within one `part`. */
let parted = new Uint32Array(64)

/** The ranks heard, ascending with their roots, follow in `waiting` parted, where each part ends in `ends`. */
function part(heard: Roots, waiting: Roots, ends: number[]) {
  const parts = ceilDiv(heard.count, MOST_PLACED)
  parted = resized(parted, heard.count)
  for (let k = 0; k < heard.count; k++) {
    const root = heard.roots[k]!
    parted[k] = parts > 1 ? (hashOf(at, PLACED, root, root.world.elements) >>> 0) % parts : 0
  }
  for (let of = 0; of < parts; of++) {
    for (let k = 0; k < heard.count; k++)
      if (parted[k] === of) add(waiting, heard.ranks[k], heard.roots[k]!)
    ends.push(waiting.count)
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
    /** Visits the roots of the next part, or of every part (`all`); false, all of them let go, where a rank holds another root than
     *  the one heard, or one a class move retired since: the roots are then read again as a whole. */
    take(
      roots: readonly TrackedRoot[],
      all: boolean,
      visit: (root: TrackedRoot, rank: number) => void,
    ) {
      const from = next ? ends[next - 1] : 0
      next = all ? ends.length : next + 1
      const to = ends[next - 1]
      for (let k = from; k < to; k++) {
        const root = waiting.roots[k]!
        if (roots[waiting.ranks[k]] !== root || root.retired) {
          clear()
          return false
        }
        visit(root, waiting.ranks[k])
      }
      if (next === ends.length) clear()
      return true
    },
    /** The roots were read as a whole: none waits. */
    clear,
  }
}

export type Landings = ReturnType<typeof createLandings>
