import type { TrackedRoot } from '../distanceField/objectTable.ts'

/**
 * THE TABLE FROM AN OBJECT OF THE GLOBAL FIELD'S OBJECT GRID TO ITS PLACEMENT IN THE SURFACE ATLAS, as
 * the words a hit reads (`../surfaceAtlas/hitWgsl.ts`, `scHitPlacement`): the count of the ranks it holds, the count of the
 * stand-ins it holds, then the placement's number — the cache's own, which names its mesh imprints to the tables
 * (`scPlacementMeshImprints`) — of each rank, then of each stand-in; `NO_PLACEMENT` for one with none.
 *
 * An object of the grid is named by the instance of its record (`ObjectSource.instance`): the rank of its root
 * among the roots the field's scene placed, or, for the stand-in of an HLOD cell's actors, its own id with
 * `STAND_IN_OBJECT` set (`TrackedRoot.standIn`, `../distanceField/hlodObjects.ts`), which the rows streaming before it never move.
 * The cache follows those very roots (`placements.ts`), so a placement's instance is read off its roots: every root
 * that stands as it does, one for each primitive of a mesh, is told its placement, so that a hit of the scene's
 * triangles, which names the root of the primitive it met (`../rays/sceneTrace/`: its rank among the cut's roots, which
 * lead the list the cache follows, in order), finds the imprints as a hit of the field does. A stand-in is told by its
 * rank too: a hit of the scene's triangles on its cell's actor names that (`StHit.object`). Its id alone was not told
 * before: the field named every stand-in by the world DAG's root, which several placements answered to, so a field's hit on
 * any merged cell found no imprints and took the light a surface no imprint lights is taken to give, flat and pale.
 * A rank or an id that several placements answer to is told no placement.
 */

/** The word of an instance with no placement of the cache. */
const NO_PLACEMENT = 0xffffffff

/** The word of an instance that several placements answer to, while the table is made: none in the end. */
const SEVERAL = 0xfffffffe

/** The words before the placements: the count of ranks, the count of stand-ins. */
const HEAD = 2

/** One section of the table being made: the placement told each number, and how many it holds. */
function section() {
  let told = new Uint32Array(16).fill(NO_PLACEMENT)
  let end = 0
  return {
    /** Number `at` is `placement`'s: told once, or one that several placements answer to. */
    tell(at: number, placement: number) {
      if (at >= told.length) {
        const grown = new Uint32Array(Math.max(16, 2 * (at + 1))).fill(NO_PLACEMENT)
        grown.set(told.subarray(0, end))
        told = grown
      }
      const before = told[at]
      told[at] = before === NO_PLACEMENT || before === placement ? placement : SEVERAL
      end = Math.max(end, at + 1)
    },
    get end() {
      return end
    },
    /** The placements told, written into `words` from `at`, one that several answer to as none. */
    write(words: Uint32Array, at: number) {
      for (let k = 0; k < end; k++) words[at + k] = told[k] === SEVERAL ? NO_PLACEMENT : told[k]!
    },
  }
}

/** The table of the placements `ids` — each followed by the roots `rootsOf` says — by the rank `rankOf` says of a root, none for
 *  a root the field's scene does not hold, and by the id of each stand-in among them: written in `scratch`, or in a larger array where
 *  it does not fit. Its words are the first `HEAD + words[0] + words[1]` of the array returned. */
export function instanceWords(
  ids: Iterable<number>,
  rootsOf: (placement: number) => Iterable<TrackedRoot>,
  rankOf: (root: TrackedRoot) => number | undefined,
  scratch: Uint32Array<ArrayBuffer>,
): Uint32Array<ArrayBuffer> {
  const ranks = section(),
    standIns = section()
  for (const placement of ids) {
    for (const root of rootsOf(placement)) {
      const own = rankOf(root)
      if (own !== undefined) ranks.tell(own, placement)
      if (root.standIn !== undefined) standIns.tell(root.standIn, placement)
    }
  }
  const count = HEAD + ranks.end + standIns.end
  const words = scratch.length >= count ? scratch : new Uint32Array(Math.max(16, 2 * count))
  words[0] = ranks.end
  words[1] = standIns.end
  ranks.write(words, HEAD)
  standIns.write(words, HEAD + ranks.end)
  words.fill(NO_PLACEMENT, count)
  return words
}
