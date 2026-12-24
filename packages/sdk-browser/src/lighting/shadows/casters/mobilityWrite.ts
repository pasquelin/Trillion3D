import { arriveRank, rankBits, returns, unweighSlot, type MobilityState } from './mobilityState.ts'
import {
  MOBILITY_CACHE_STATIC,
  MOBILITY_SHADOWLESS,
  MOBILITY_WORLD_SPACE,
} from '../mobilityBits.ts'

/** What a parent slot is weighed by of its followers' words (`slotCast`). */
const HOW_IT_CASTS = MOBILITY_SHADOWLESS | MOBILITY_CACHE_STATIC

/** What the words are written from, by placement rank: how it casts (`castFlagsOf`), the square of
 *  the distance past which its object stops evaluating its offset (0 for never), and the reach of
 *  its deformation (0 for none). */
export interface RootWordSources {
  castFlags: (rank: number) => number
  disableSq?: (rank: number) => number
  deformReach?: (rank: number) => number
  /** Where the placement's skin lies this frame and the last, `lo.xyz, hi.xyz` into `out` at `o`
   *  (`posedBoxOf`); false for none. */
  posedBox?: (rank: number, out: Float32Array, o: number) => boolean
}

/** A placement's posed box as `posedBox` gives it, zeros — an empty box — for none. */
const posed = new Float32Array(6)
function posedOf(rank: number, posedBox: RootWordSources['posedBox']) {
  if (!posedBox?.(rank, posed, 0)) posed.fill(0)
  return posed
}

/** Whether placement `rank`'s posed box is `box` already, in the six planes of the room. */
function holdsPosed(s: MobilityState, rank: number, box: Float32Array) {
  const room = s.words.length
  for (let k = 0; k < 6; k++) if (s.posed[k * room + rank] !== box[k]) return false
  return true
}

/** Placement `rank`'s posed box written into the six planes of the room. */
function holdPosed(s: MobilityState, rank: number, box: Float32Array) {
  const room = s.words.length
  for (let k = 0; k < 6; k++) s.posed[k * room + rank] = box[k]
}

/**
 * Writes the words of the placements that need it — every placement once on a new layout, else the
 * ones `touch`ed since (they started or stopped moving or casting, were parked or
 * taken, turned static, or were appended in the room held) — and hands each run of words that
 * changed to `push`, as one span. A word
 * `touch`ed with nothing changed is not pushed. `castFlags` says how a placement casts:
 * `MOBILITY_SHADOWLESS` where it casts no shadow — `castShadow = false`, hidden or parked —, which
 * every caster pass skips, and the others of `castFlagsOf`. `disableSq` is written
 * beside the word, and `deformReach` the reach of the deformation; both are held as the
 * single-precision numbers the arrays store, so that a repeat compares equal and is not pushed again,
 * and a placement whose distance or reach changed is pushed too. A placement that arrives — new in
 * the layout, or casting after it cast nothing or left the scene — and is often moving starts moving
 * (`arriveRank`).
 */
export function writeRootWords(
  s: MobilityState,
  push: (first: number, count: number) => void,
  sources: RootWordSources,
) {
  if (s.wholeWords) writeWholeWords(s, push, sources)
  else if (s.changed.count) writeChangedWords(s, push, sources)
}

/** A distance or a reach a placement's sources do not say: none. */
const NONE = () => 0

/** Every placement's words written on a new layout (`writeRootWords`), pushed as one span. */
function writeWholeWords(
  s: MobilityState,
  push: (first: number, count: number) => void,
  { castFlags, disableSq = NONE, deformReach = NONE, posedBox }: RootWordSources,
) {
  const placements = s.count
  s.wholeWords = false
  s.changed.clear()
  s.worldSpace = 0
  s.leadCasts.fill(0)
  for (let rank = 0; rank < placements; rank++) {
    const cast = castFlags(rank)
    if (rank >= s.arrived || returns(s, rank, s.words[rank], cast)) arriveRank(s, rank, cast)
    if (!(cast & MOBILITY_SHADOWLESS)) s.left[rank] = 0
    s.words[rank] = rankBits(s, rank, cast)
    s.disable[rank] = disableSq(rank)
    s.reach[rank] = deformReach(rank)
    holdPosed(s, rank, posedOf(rank, posedBox))
    if (s.words[rank] & MOBILITY_WORLD_SPACE) s.worldSpace++
  }
  s.arrived = placements
  if (placements) push(0, placements)
}

/** The words of the placements `touch`ed since the last write (`writeRootWords`), each run of
 *  those that changed pushed as one span. */
function writeChangedWords(
  s: MobilityState,
  push: (first: number, count: number) => void,
  { castFlags, disableSq = NONE, deformReach = NONE, posedBox }: RootWordSources,
) {
  const placements = s.count
  const { count, pairs } = s.changed.runs()
  let first = -1,
    last = -2
  for (let run = 0; run < count; run++) {
    for (let rank = pairs[2 * run]; rank <= pairs[2 * run + 1]; rank++) {
      const cast = castFlags(rank),
        was = s.words[rank]
      if (rank >= s.arrived || returns(s, rank, was, cast)) arriveRank(s, rank, cast)
      if (!(cast & MOBILITY_SHADOWLESS)) s.left[rank] = 0
      const word = rankBits(s, rank, cast),
        disable = Math.fround(disableSq(rank)),
        reach = Math.fround(deformReach(rank)),
        box = posedOf(rank, posedBox)
      if (
        word === s.words[rank] &&
        disable === s.disable[rank] &&
        reach === s.reach[rank] &&
        holdsPosed(s, rank, box)
      )
        continue
      s.worldSpace += +((word & MOBILITY_WORLD_SPACE) !== 0) - +((was & MOBILITY_WORLD_SPACE) !== 0)
      s.words[rank] = word
      if ((word ^ was) & HOW_IT_CASTS) unweighSlot(s, rank)
      s.disable[rank] = disable
      s.reach[rank] = reach
      holdPosed(s, rank, box)
      if (rank !== last + 1) {
        if (first >= 0) push(first, last - first + 1)
        first = rank
      }
      last = rank
    }
  }
  if (first >= 0) push(first, last - first + 1)
  s.changed.clear()
  // The ones appended since the last write were touched (`appendPlacements`): all weighed now.
  s.arrived = placements
}
