import { resized } from '../../../../../math/src/sequence/resized.ts'
import { MOVE_MOVING, MOVE_NONE, MOVE_PROMOTED } from '../../../placement/update.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'
import { MOBILITY_CACHE_STATIC, MOBILITY_SHADOWLESS } from '../mobilityBits.ts'
import {
  holdsPose,
  promoteRank,
  slotCast,
  touchRank,
  unweighSlot,
  type MobilityState,
} from './mobilityState.ts'

/**
 * Placement `rank` was posed at `world`: it moved unless `world` is the pose it was last seen
 * at, or whatever its pose when `forced` — a node moved, or a pose `holds` already weighed as
 * a move (a row taken or parked where it stands is no move). A pose `holds` keeps is not
 * stored: the next one is weighed against the last move. Returns
 * `MOVE_NONE`, `MOVE_MOVING` — it was moving already, its static casters stay — or
 * `MOVE_PROMOTED`, its first move.
 */
export function moveRank(
  s: MobilityState,
  rank: number,
  world: ArrayLike<number>,
  forced: boolean,
) {
  if (rank < 0 || rank >= s.count) return MOVE_PROMOTED
  if (!forced && holdsPose(s, rank, world)) return MOVE_NONE
  s.poses.set(world, rank * 16)
  countMove(s, s.words[rank])
  s.lastMoved[rank] = s.frame
  if (s.moving[rank]) return MOVE_MOVING
  promoteRank(s, rank)
  return MOVE_PROMOTED
}

/**
 * Placement `rank` was updated where it stands — the distances it is drawn at changed —: cached as
 * dynamic from now on and last invalidated at this frame, unless its object pins its shadows to the cache (`MOBILITY_CACHE_STATIC`): its
 * move is then counted apart, for the images whose shadows no cache holds (`countMove`). Returns whether it left the static slice.
 */
export function invalidateRank(s: MobilityState, rank: number) {
  if (rank < 0 || rank >= s.count) return false
  countMove(s, s.words[rank])
  if (s.words[rank] & MOBILITY_CACHE_STATIC) return false
  s.lastMoved[rank] = s.frame
  if (s.moving[rank]) return false
  promoteRank(s, rank)
  return true
}

/** Placement `rank` follows parent slot `lead` from now on, or none when -1. A still follower
 *  joining a slot is made moving at its parent's next move. */
export function followLead(s: MobilityState, rank: number, lead: number) {
  if (rank >= s.leads.length) {
    if (lead < 0) return
    s.leads = resized(s.leads, rank + 1, -1)
  }
  unweighSlot(s, rank)
  s.leads[rank] = lead
  // Linked or let go, its world is another's: the pose it was last seen at is no longer the one it
  // holds — its next move weighs none (`moveRank`).
  if (rank < s.count) s.poses[rank * 16] = NaN
  if (lead < 0) return
  if (lead >= s.leadMoved.length) growSlots(s, lead + 1)
  unweighSlot(s, rank)
  if (!(rank < s.count && s.moving[rank])) s.leadMoving[lead] = 0
}

/** A caster moved at this frame, casting as `cast` says (`MOBILITY_*`): the moves count it unless it casts no shadow. One that pins its
 *  shadows is counted apart: only where no cache holds them are they drawn anew. */
function countMove(s: MobilityState, cast: number) {
  if (cast & MOBILITY_SHADOWLESS) return
  if (cast & MOBILITY_CACHE_STATIC) s.pinnedMoves++
  else s.moves++
}

/** The per-slot arrays hold `size` slots, the ones they held kept. */
function growSlots(s: MobilityState, size: number) {
  s.leadMoved = resized(s.leadMoved, size)
  s.leadMoving = resized(s.leadMoving, size)
  s.leadCasts = resized(s.leadCasts, size)
}

/**
 * Parent slot `lead` moved: every placement of `ranks` that follows it
 * moved with it, as one `move` each would weigh it, without a pose per placement. Its first move makes its still followers moving, once; a later one only
 * stamps the slot's frame, which `settle` reads for each follower. Returns `MOVE_PROMOTED` when a
 * follower left the static slice, else `MOVE_MOVING`.
 */
export function moveLeadSlot(s: MobilityState, lead: number, ranks: readonly number[]) {
  if (lead < 0 || lead >= s.leadMoved.length) return MOVE_PROMOTED
  s.leadMoved[lead] = s.frame
  countMove(s, slotCast(s, lead, ranks))
  if (s.leadMoving[lead]) return MOVE_MOVING
  let promoted = false
  for (const rank of ranks) {
    if (rank >= s.count || s.leads[rank] !== lead || s.moving[rank]) continue
    promoteRank(s, rank)
    promoted = true
  }
  s.leadMoving[lead] = s.count ? 1 : 0
  return promoted ? MOVE_PROMOTED : MOVE_MOVING
}

/**
 * One scene frame: every moving placement that has not moved for more than `threshold` frames
 * — itself, nor the parent slot it follows (`moveLead`) — turns static. Its word is written anew at
 * the next `writeRoots`, its own alone; the diff of the instance boxes (`castDiff.ts`) then stales
 * the pages of its box in the static layer, so the static slice draws it. Walks the moving
 * placements only.
 */
export function settleMoving(s: MobilityState, threshold: number) {
  s.frame = (s.frame + 1) >>> 0
  const frame = s.frame,
    list = s.movingList
  for (let k = list.length - 1; k >= 0; k--) {
    const rank = list[k],
      lead = rank < s.leads.length ? s.leads[rank] : -1
    // Parked since (`parkRank`): already static, its word written, nothing to touch.
    if (!s.moving[rank]) {
      list[k] = list[list.length - 1]
      list.pop()
      continue
    }
    let rest = (frame - s.lastMoved[rank]) >>> 0
    if (lead >= 0) rest = Math.min(rest, (frame - s.leadMoved[lead]) >>> 0)
    if (rest <= threshold) continue
    s.moving[rank] = 0
    rootWritten(rank)
    list[k] = list[list.length - 1]
    list.pop()
    touchRank(s, rank)
    if (lead >= 0) s.leadMoving[lead] = 0
  }
}
