import {
  createMobilityState,
  ensureLayout,
  holdsPose,
  movesPages,
  parkRank,
  rearriveAll,
  touchRank,
} from './mobilityState.ts'
import {
  carryArrivals,
  clearArrivals,
  hasArrivals,
  markArrivals,
  sendArrivals,
} from './mobilityArrivals.ts'
import {
  followLead,
  invalidateRank,
  moveLeadSlot,
  moveRank,
  settleMoving,
} from './mobilityMoves.ts'
import { writeRootWords } from './mobilityWrite.ts'
import { renumberPlacements } from './mobilityRanks.ts'
import type { Renumbering } from '../../../placement/ranks/rankMap.ts'
import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { ChangedRuns } from '../../../geometry/residency/ranges.ts'
import { MOBILITY_DEFORMS } from '../mobilityBits.ts'

/** What the shadow mobility answers of its state: the placements that move and the counts and words written. */
function mobilityReaders(s: ReturnType<typeof createMobilityState>) {
  return {
    moves: (rank: number) => s.moving[rank] === 1,
    cachedDynamic: (rank: number) =>
      s.moving[rank] === 1 || (s.words[rank] & MOBILITY_DEFORMS) !== 0,
    sized: (rank: number) => rank >= 0 && rank < s.count,
    /** How many placements the state is sized for (`ensure`); its arrays hold room past them. */
    get count() {
      return s.count
    },
    /** Whether a placement still moves in the pages' eyes (`movesPages`), to turn static after the frames without a move (`settle`): the
     *  images drawn count that age, so a view held before it ends would keep the caster cached as dynamic for good. One that casts no
     *  shadow into the maps, or pins its shadows, asks no image: a view held before it settles shows the shadows it shows after. */
    get settling() {
      const list = s.movingList
      for (let k = 0; k < list.length; k++) if (movesPages(s, list[k]!)) return true
      return false
    },
    /** The moves of the shadow casters so far (`MobilityState.moves`). */
    get casterMoves() {
      return s.moves
    },
    /** Those of the casters that pin their shadows to the cache (`MobilityState.pinnedMoves`). */
    get pinnedMoves() {
      return s.pinnedMoves
    },
    get words() {
      return s.words
    },
    get disable() {
      return s.disable
    },
    get reach() {
      return s.reach
    },
    /** Each placement's posed box, in six planes of the room (`writeRootWords`). */
    get posed() {
      return s.posed
    },
    /** How many placements stand for a first-person object (`MOBILITY_WORLD_SPACE`), as the words
     *  last written hold them. */
    get worldSpace() {
      return s.worldSpace
    },
    /** The placements touched and not yet written (`writeRoots`). */
    get touched() {
      return s.changed.count
    },
    holds: (rank: number, world: ArrayLike<number>, box?: ArrayLike<number>) =>
      holdsPose(s, rank, world, box),
  }
}

/** What the shadow mobility does to its state: ensures, moves, follows and writes. */
function mobilityActions(s: ReturnType<typeof createMobilityState>) {
  return {
    ensure: (placements: number, worldOf: (rank: number) => ArrayLike<number>) =>
      ensureLayout(s, placements, worldOf),
    move: (rank: number, world: ArrayLike<number>, forced = false) =>
      moveRank(s, rank, world, forced),
    /** The placement was updated where it stands (`invalidateRank`). */
    invalidate: (rank: number) => invalidateRank(s, rank),
    follow: (rank: number, lead: number) => followLead(s, rank, lead),
    moveLead: (lead: number, ranks: readonly number[]) => moveLeadSlot(s, lead, ranks),
    settle: (threshold: number) => settleMoving(s, threshold),
    touch: (rank: number) => touchRank(s, rank),
    /** The placement is parked or taken away: its state goes back to static (`parkRank`). */
    park: (rank: number) => parkRank(s, rank),
    /** The placement's row is seated on another mesh: the primitive is removed and a new one added, its state per view and its cache
     *  entries starting clear — it leaves the scene (`parkRank`) and its word is written again, which is its arrival (`arriveRank`).
     *  The diff then names the box it left, in the layer it was cached in, and the box it enters (`castDiffWgsl.ts`), whatever the
     *  boxes are: a mesh of the same world box leaves no old shadow in the cached pages. */
    reseat(rank: number) {
      parkRank(s, rank)
      touchRank(s, rank)
    },
    /** The placements that arrived and whose cache state per view the diff has not cleared yet, a bit
     *  each (`arriveRank`). */
    get arrivals() {
      return s.arrivals
    },
    hasArrivals: () => hasArrivals(s),
    /** The placements of `arrivals` marked in `into` (`markArrivals`): what the diff walks of them. */
    markArrivals: (into: ChangedRuns) => markArrivals(s, into),
    /** The words of the arrivals the buffer the diff reads does not hold, to `write` (`sendArrivals`). */
    sendArrivals: (
      whole: boolean,
      write: (first: number, words: Uint32Array<ArrayBuffer>) => void,
    ) => sendArrivals(s, whole, write),
    /** The image being encoded runs the diff's state per view over the arrivals set now (`carryArrivals`). */
    carryArrivals: () => carryArrivals(s),
    /** That image was submitted: the arrivals it carried are told, those marked since kept (`clearArrivals`). */
    clearArrivals: () => clearArrivals(s),
    /** Every placement arrives again at the next `writeRoots` (`rearriveAll`). */
    rearrive: () => rearriveAll(s),
    /** Every word is written again at the next `writeRoots`: the buffer they go to was made anew. */
    rewrite: () => void (s.wholeWords = true),
    /** The placements take the ranks a compaction gives the roots (`renumberPlacements`). */
    renumber: (r: Renumbering) => renumberPlacements(s, r),
    writeRoots: writeRootWords.bind(null, s),
  }
}

/**
 * WHICH PLACEMENTS MOVE, as the shadow pages see them: the cache state of each
 * (cached as dynamic or as static, the frame of its last invalidation), kept for each placement — a
 * root of the cut. A placement becomes moving the first time it moves: from then on the static slice
 * of the paged shadow maps leaves it out, and its later moves redraw only the dynamic slice of
 * the pages they cross. The first move is the one that changes the static slice, so it stales those
 * pages whole.
 *
 * A moving placement that has not moved for `settle`'s threshold of frames turns static again (100
 * frames): with the receiver mask, every dynamic page is drawn again each
 * frame, so a resting dynamic caster would cost its pages forever. What the GPU reads is one word a
 * placement (`MOBILITY_*`, `../mobilityBits.ts`): the words of the placements whose mobility or
 * casting changed (`touch`) are written again, them alone.
 *
 * Its members: `moves(rank)`, whether placement `rank` has moved: the static layer does not hold
 * it; `cachedDynamic(rank)`, whether it is cached as dynamic: it has moved, or a deformation moves
 * its vertices (the sign of the boxes the CPU declares); `sized(rank)`, whether the poses are sized for it: none past the placements the state is sized for;
 * `count`, the placements it is sized for; `words`, one word a placement, room past them; `arrivals`, the placements that arrived and that no submitted run of the diff's state told yet, a bit each, with `hasArrivals`, `markArrivals`, `sendArrivals`, `carryArrivals` and `clearArrivals` (`mobilityArrivals.ts`); `holds`, `ensure`, `move`, `invalidate`, `follow`,
 * `moveLead`, `settle`, `touch`, `park`, `rearrive`, `writeRoots` and `renumber`, those of
 * `mobilityState.ts`, `mobilityMoves.ts`, `mobilityWrite.ts` and `mobilityRanks.ts`.
 */
export function createShadowMobility() {
  const s = createMobilityState()
  // The readers' getters stay live: their descriptors are carried over, not their values.
  return joined(mobilityActions(s), mobilityReaders(s))
}

export type ShadowMobility = ReturnType<typeof createShadowMobility>
