import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * THE TABLE FROM AN OBJECT OF THE GLOBAL FIELD'S OBJECT GRID TO ITS PLACEMENT IN THE SURFACE ATLAS, as
 * the words a hit reads (`../surfaceAtlas/hitWgsl.ts`, `scHitPlacement`): the count of the ranks it holds, the count of the
 * stand-ins it holds, then the placement's number — the cache's own, which names its mesh imprints to the tables
 * (`scPlacementMeshImprints`) — of each rank, then of each stand-in; `NO_PLACEMENT` for one with none; then, of each stand-in, the
 * rank of the root it stands for, whose poses a hit on it moves by (`scHitPose`), `NO_PLACEMENT` for one the roots do not hold.
 *
 * An object of the grid is named by the instance of its record (`ObjectSource.instance`): the rank of its root
 * among the roots the field's scene placed, or, for the stand-in of an HLOD actor, its own id with
 * `STAND_IN_OBJECT` set (`TrackedRoot.standIn`, `../distanceField/hlodObjects.ts`), which the rows streaming before it never move.
 * The cache follows those very roots (`placements.ts`), so a placement's instance is read off its roots: every root
 * that stands as it does, one for each primitive of a mesh, is told its placement, so that a hit of the scene's
 * triangles, which names the root of the primitive it met (`../rays/sceneTrace/`: its rank among the cut's roots, which
 * lead the list the cache follows, in order), finds the imprints as a hit of the field does. A stand-in is told by its
 * rank too: a hit of the scene's triangles on its cell's actor names that (`StHit.object`). Its id alone was not told
 * before: the field named every stand-in by the root it stands for, which several placements answered to, so a field's hit on
 * any merged cell found no imprints and took the light a surface no imprint lights is taken to give, flat and pale.
 * A rank or an id that several placements answer to is told no placement.
 */

/** The word of an instance with no placement of the cache. */
export const NO_PLACEMENT = 0xffffffff

/** The word of an instance that several placements answer to, while the table is made: none in the end. */
const SEVERAL = 0xfffffffe

/** The words before the sections: the count of ranks, the count of stand-ins (`scHitPlacement` reads past them). */
export const HIT_INSTANCES_HEAD = 2

/** The words of a table `createInstanceWords` made: its head, then its ranks' placements, its stand-ins' placements and its
 *  stand-ins' poses. */
export const instanceWordCount = (words: Uint32Array) =>
  HIT_INSTANCES_HEAD + words[0]! + 2 * words[1]!

/** One section of the table being made: the word told each number, and how many it holds. Kept from one table to the next,
 *  its array at the largest it grew to, so a table made again allocates nothing once warm. */
class Section {
  private told = new Uint32Array(16).fill(NO_PLACEMENT)
  end = 0
  /** Whether a number of the last table is one that several words answer to. */
  several = false
  /** Number `at` is `word`'s: told once, or one that several words answer to. */
  tell(at: number, word: number) {
    this.told = resized(this.told, at + 1, NO_PLACEMENT)
    const before = this.told[at]
    this.told[at] = before === NO_PLACEMENT || before === word ? word : SEVERAL
    this.end = Math.max(this.end, at + 1)
  }
  /** The `length` words told, written into `words` from `at`, one that several answer to, or none told, as none; the section left
   *  empty. */
  take(words: Uint32Array, at: number, length: number) {
    const told = (this.told = resized(this.told, length, NO_PLACEMENT))
    this.several = false
    for (let k = 0; k < length; k++) {
      const several = told[k] === SEVERAL
      this.several ||= several
      words[at + k] = several ? NO_PLACEMENT : told[k]!
    }
    told.fill(NO_PLACEMENT, 0, length)
    this.end = 0
  }
}

/**
 * The maker of the table, which holds what it makes it in — its sections and the array of its words, each at the largest it grew
 * to —, so a table made again allocates nothing once warm and all of it goes with the maker (`hitImprints.ts`). It makes the table of
 * the placements `ids` — each followed by the roots `rootsOf` says — by the rank `rankOf` says of a root, none for a root the
 * field's scene does not hold, and by the id of each stand-in among them; then, of every stand-in of `roots`, the rank of the root
 * it stands for (`TrackedRoot.standsFor`), whose poses a hit on it reads (`scHitPose`): the stand-in has none of its own. Its words
 * are the first `instanceWordCount` of the array returned, which the next table is written over.
 */
export function createInstanceWords() {
  const ranks = new Section(),
    standIns = new Section(),
    poses = new Section()
  let words = new Uint32Array(16)
  const make = (
    ids: Iterable<number>,
    rootsOf: (placement: number) => Iterable<TrackedRoot>,
    rankOf: (root: TrackedRoot) => number | undefined,
    roots: readonly TrackedRoot[],
  ): Uint32Array<ArrayBuffer> => {
    for (const placement of ids) {
      for (const root of rootsOf(placement)) {
        const own = rankOf(root)
        if (own !== undefined) ranks.tell(own, placement)
        if (root.standIn !== undefined) standIns.tell(root.standIn, placement)
      }
    }
    // The stand-ins follow every root of the cut (`HlodObjects.join`): read from the end, so a world of many roots, or with no stand-in, is not walked.
    for (let at = roots.length - 1; at >= 0; at--) {
      const { standIn, standsFor } = roots[at]!
      if (standIn === undefined || standsFor === undefined) break
      poses.tell(standIn, standsFor)
    }
    const ranked = ranks.end,
      stood = Math.max(standIns.end, poses.end)
    const count = HIT_INSTANCES_HEAD + ranked + 2 * stood
    words = resized(words, count)
    words[0] = ranked
    words[1] = stood
    ranks.take(words, HIT_INSTANCES_HEAD, ranked)
    standIns.take(words, HIT_INSTANCES_HEAD + ranked, stood)
    poses.take(words, HIT_INSTANCES_HEAD + ranked + stood, stood)
    words.fill(NO_PLACEMENT, count)
    return words
  }
  return Object.assign(make, {
    /** Whether several placements answered to a number of the last table: it says none, not which. */
    several: () => ranks.several || standIns.several,
  })
}
