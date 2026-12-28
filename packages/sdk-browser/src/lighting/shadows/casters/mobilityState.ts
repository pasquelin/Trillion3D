import { poseHoldsBox, sameElements } from '../../../../../math/src/matrix/matrixElements.ts'
import {
  MOBILITY_CACHE_STATIC,
  MOBILITY_MOVING,
  MOBILITY_OFTEN_MOVING,
  MOBILITY_SHADOWLESS,
} from '../mobilityBits.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { grownLength, resized } from '../../../../../math/src/sequence/resized.ts'
import { bitWords } from '../../../../../math/src/scalar/integers.ts'
import { clearBit, setBit } from '../../../../../math/src/scalar/bits.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'

/**
 * The state of `createShadowMobility`, fields of one object (`mobility.ts`): what the shadows keep
 * of each placement — a root of the cut.
 *
 * `count`: the placements it is sized for. The arrays per placement hold room past them, grown by
 * doubling (`grownLength`): the roots a growth appends take
 * the room in place, and the room past `count` holds what no placement wrote, zero.
 * `moving` and `lastMoved`: whether each placement moves (its pages cached as dynamic), and the
 * `settle` frame it last moved at; `frame`: `settle` calls so far (the scene frame number);
 * `movingList`: the placements moving now, the ones `settle` walks; `changed`: the placements
 * whose word must be written again, once each (`createChangedRuns`); `poses`: the pose each placement was last
 * seen at, from the layout on — a write that leaves it where it stands, a sleeping body's pose copied
 * again, is no move; a NaN first element once a parent slot held it, unknown; `words`: one word a
 * placement (`MOBILITY_*`), what the GPU reads it by, and `disable` the distance word beside it; `wholeWords`: every word is written at the next
 * `writeRoots`; `arrived`: the first placement the layout added since the last full write, which
 * `arriveRank` weighs as it is written; `arrivals`: the placements that arrived and that no submitted
 * run of the diff's state per view told yet (`mobilityArrivals.ts`), a bit each (`bitWords`) — the
 * words of it that hold a set bit are `lit`, those the buffer the kernel reads does not hold yet are
 * `unsent` (`sendArrivals`), those the image encoded last carries `carried`; `left`: the placements parked or taken since they were last written, whose
 * return is an arrival whatever the word they were written with says. `leads`: the parent slot each placement follows on the GPU
 * (`../../../placement/compose/gpuCompose.ts`), -1 for none — it takes no CPU pose while the parent
 * moves — sized by `follow` itself, since a link may come before `ensure`; per slot, `leadMoved`
 * the `settle` frame its parent last moved at, `leadMoving` 1 once its followers were made moving, `leadCasts` how they cast (`slotCast`).
 */
export function createMobilityState() {
  return {
    count: 0,
    moving: new Uint8Array(0),
    lastMoved: new Uint32Array(0),
    /** The moves of the shadow casters since the state was made: another count, and a shadow moved, whether or not a cache holds it. */
    moves: 0,
    /** The moves of those that pin their shadows to the cache (`MOBILITY_CACHE_STATIC`): a shadow moved only where no cache holds it. */
    pinnedMoves: 0,
    frame: 0,
    movingList: [] as number[],
    changed: createChangedRuns(),
    poses: new Float64Array(0),
    words: new Uint32Array(0),
    /** The square of the distance past which each placement's object stops evaluating its offset,
     *  0 for never (`writeRootWords`), what the GPU reads after the words. */
    disable: new Float32Array(0),
    /** The reach of each placement's deformation (`ClusterRoot.deformReach`), the part of its mark's
     *  reach the offsets do not add: what the GPU reads after the distances (`writeRootWords`). */
    reach: new Float32Array(0),
    /** Where each placement's skin lies this frame and the last (`posedBoxOf`), in six planes of the
     *  room — `lo.x`, `lo.y`, `lo.z`, `hi.x`, `hi.y`, `hi.z` —, zeros, an empty box, for none: what
     *  the GPU reads after the reaches (`writeRootWords`, `pagedShadowPosedBounds`). */
    posed: new Float32Array(0),
    /** How many placements' words carry `MOBILITY_WORLD_SPACE`: whether a sun takes a first-person clipmap. */
    worldSpace: 0,
    wholeWords: true,
    arrived: 0,
    arrivals: new Uint32Array(1),
    lit: createChangedRuns(),
    unsent: createChangedRuns(1),
    /** The arrival bits the image encoded last carries, told once it is submitted, and their words
     *  (`mobilityArrivals.ts`, `carryArrivals`). */
    carried: new Uint32Array(1),
    carriedWords: createChangedRuns(),
    left: new Uint8Array(0),
    leads: new Int32Array(0),
    leadMoved: new Uint32Array(0),
    leadMoving: new Uint8Array(0),
    leadCasts: new Uint8Array(0),
  }
}

export type MobilityState = ReturnType<typeof createMobilityState>

/** What `leadCasts` holds of a parent slot: not weighed since a follower came, left or changed how it casts; or whether one casts,
 *  and none but to the cache it pins its shadows to. */
const UNWEIGHED = 0,
  CASTS = 1,
  CASTS_NOTHING = 2,
  CASTS_PINNED = 3

/** The followers of parent slot `lead`, among `ranks`, weighed: how they cast. */
function weighSlot(s: MobilityState, lead: number, ranks: readonly number[]) {
  let pinned = false
  for (const rank of ranks) {
    if (s.leads[rank] !== lead || s.words[rank] & MOBILITY_SHADOWLESS) continue
    if (!(s.words[rank] & MOBILITY_CACHE_STATIC)) return CASTS
    pinned = true
  }
  return pinned ? CASTS_PINNED : CASTS_NOTHING
}

/** How the followers of parent slot `lead`, among `ranks`, cast, as one placement's word says it (`countMove`): weighed once, then held till
 *  `unweighSlot`. */
export function slotCast(s: MobilityState, lead: number, ranks: readonly number[]) {
  if (s.leadCasts[lead] === UNWEIGHED) s.leadCasts[lead] = weighSlot(s, lead, ranks)
  const cast = s.leadCasts[lead]
  if (cast === CASTS) return 0
  return cast === CASTS_PINNED ? MOBILITY_CACHE_STATIC : MOBILITY_SHADOWLESS
}

/** Placement `rank` joins or leaves the slot it follows, or changes how it casts: the slot is weighed again (`slotCast`). */
export function unweighSlot(s: MobilityState, rank: number) {
  const lead = rank < s.leads.length ? s.leads[rank] : -1
  if (lead >= 0) s.leadCasts[lead] = UNWEIGHED
}

/** Placement `rank`'s word must be written again: it starts or stops casting, or is parked or
 *  taken (`MOBILITY_SHADOWLESS`). */
export function touchRank(s: MobilityState, rank: number) {
  if (rank >= 0 && rank < s.count) s.changed.mark(rank)
}

/** Placement `rank` is parked or taken away: the cache state of its row goes back to static — not
 *  moving, never moved —, so that a placement that reuses the row starts as a new one. Its pose is
 *  kept: shown again where it stands it is no move. Its word is written anew by the caller, and its
 *  return is an arrival even if it comes before that write (`left`). It stays in `movingList` until
 *  `settleMoving` drops it. */
export function parkRank(s: MobilityState, rank: number) {
  if (rank < 0 || rank >= s.count) return
  if (s.moving[rank]) rootWritten(rank)
  s.moving[rank] = 0
  s.lastMoved[rank] = 0
  s.left[rank] = 1
}

/** Placement `rank` moves at this frame: the static slice leaves it out. */
function startMoving(s: MobilityState, rank: number) {
  s.moving[rank] = 1
  rootWritten(rank)
  s.lastMoved[rank] = s.frame
  s.movingList.push(rank)
}

/** Placement `rank` starts moving at this frame: the static slice leaves it out. */
export function promoteRank(s: MobilityState, rank: number) {
  startMoving(s, rank)
  touchRank(s, rank)
}

/** The cast flags that keep a placement out of the dynamic layer: it casts no shadow
 *  (`MOBILITY_SHADOWLESS`) or never invalidates them (`MOBILITY_CACHE_STATIC`). */
const KEEPS_STATIC = MOBILITY_SHADOWLESS | MOBILITY_CACHE_STATIC

/** Whether a placement whose word is `cast` moves often (`MOBILITY_OFTEN_MOVING`) and casts shadows
 *  that can be invalidated: neither shadowless nor pinned to its cached shadows. */
const movesOften = (cast: number) => !(cast & KEEPS_STATIC) && !!(cast & MOBILITY_OFTEN_MOVING)

/** Whether placement `rank` moves as the shadow pages see it: it is moving, and its word as last written holds neither flag of
 *  `KEEPS_STATIC` — one that casts no shadow into the maps changes no page by moving or settling (every caster pass skips it),
 *  one pinned to its cached shadows never moves for them (`rankBits`). Such a placement stays moving for the other readers
 *  (`moves`, the distance fields). */
export const movesPages = (s: MobilityState, rank: number) =>
  s.moving[rank] === 1 && !(s.words[rank] & KEEPS_STATIC)

/** Placement `rank`, whose word is `cast`, arrives in the scene — new in the layout, or taken from
 *  a parked row —: one that is often moving (`MOBILITY_OFTEN_MOVING`) is cached as dynamic from its
 *  first image, its first box in the dynamic layer alone, and settles to static after the frames
 *  without a move as any other does. One that casts no shadow (`MOBILITY_SHADOWLESS`), or never
 *  invalidates them (`MOBILITY_CACHE_STATIC`), does not. Every arrival is told to the diff's memory
 *  (`arrivals`): an instance added to the scene starts with no cache state in any view; one an image
 *  carries unsubmitted arrives again for the next (`mobilityArrivals.ts`). Its word is written by the
 *  caller. */
export function arriveRank(s: MobilityState, rank: number, cast: number) {
  s.arrivals = resized(s.arrivals, bitWords(rank + 1))
  setBit(s.arrivals, rank)
  clearBit(s.carried, rank)
  s.lit.mark(rank >>> 5)
  s.unsent.mark(rank >>> 5)
  if (s.moving[rank] === 1) return
  if (movesOften(cast)) startMoving(s, rank)
}

/** Whether the placement `rank` that was written with the word `was` and is now written with `cast`
 *  arrives: it casts again after it cast nothing, or after it left the scene since (`parkRank`),
 *  even between two writes. */
export const returns = (s: MobilityState, rank: number, was: number, cast: number) =>
  !(cast & MOBILITY_SHADOWLESS) && (!!(was & MOBILITY_SHADOWLESS) || s.left[rank] === 1)

/** Every placement arrives again at the next write: the state the arrival path decides on — whether
 *  it moves — is gone. */
export function rearriveAll(s: MobilityState) {
  s.moving.fill(0)
  rootWritten()
  s.lastMoved.fill(0)
  s.movingList.length = 0
  s.arrived = 0
  s.wholeWords = true
}

/** The word of a placement: moving, and how it casts (`cast`, the flags `castFlags` gave: its
 *  `MOBILITY_SHADOWLESS` and the others). A placement whose object says its
 *  transform never invalidates its shadows (`MOBILITY_CACHE_STATIC`) never moves as the shadow pages
 *  see it: its pose is not told to the static slice. */
export function rankBits(s: MobilityState, rank: number, cast: number) {
  if (rank < 0) return 0
  return (s.moving[rank] === 1 && !(cast & MOBILITY_CACHE_STATIC) ? MOBILITY_MOVING : 0) | cast
}

/** Whether `world` leaves placement `rank` where it was last seen: the same pose, or, given its
 *  local `box`, one that moves it by less than a float32 step (`poseHoldsBox`). */
export const holdsPose = (
  s: MobilityState,
  rank: number,
  world: ArrayLike<number>,
  box?: ArrayLike<number>,
) => (box ? poseHoldsBox(s.poses, world, box, rank * 16) : sameElements(s.poses, world, rank * 16))

/** The state is made again for `placements` roots, with room for them alone where they are fewer,
 *  else for twice the room it had at least (`grownLength`): the ones that stay keep theirs, the new
 *  ones start still at the poses `worldOf` gives. */
function resizePlacements(
  s: MobilityState,
  placements: number,
  worldOf: (rank: number) => ArrayLike<number>,
) {
  const kept = Math.min(s.count, placements)
  const room = placements < s.count ? placements : grownLength(s.moving.length, placements)
  const held = { moving: s.moving, poses: s.poses, lastMoved: s.lastMoved, left: s.left }
  // Every slot's followers are weighed again at its parent's next move (`moveLead`).
  s.leadMoving.fill(0)
  s.leadCasts.fill(UNWEIGHED)
  s.moving = new Uint8Array(room)
  // Grown, whether a placement moves reads as it did for every rank (`appendPlacements`).
  if (!s.count || placements < s.count) rootWritten()
  s.poses = new Float64Array(room * 16)
  s.lastMoved = new Uint32Array(room)
  s.left = new Uint8Array(room)
  s.left.set(held.left.subarray(0, kept))
  s.moving.set(held.moving.subarray(0, kept))
  s.lastMoved.set(held.lastMoved.subarray(0, kept))
  s.movingList = []
  for (let rank = 0; rank < kept; rank++) if (s.moving[rank]) s.movingList.push(rank)
  s.poses.set(held.poses.subarray(0, kept * 16))
  s.count = placements
  for (let rank = kept; rank < placements; rank++) s.poses.set(worldOf(rank), rank * 16)
  // The words of a table of another size are all written again.
  s.changed.clear()
  s.words = new Uint32Array(Math.max(1, room))
  s.worldSpace = 0
  s.disable = new Float32Array(Math.max(1, room))
  s.reach = new Float32Array(Math.max(1, room))
  s.posed = new Float32Array(6 * Math.max(1, room))
  s.wholeWords = true
  // Placements the last resize added and no write has weighed yet stay arrivals.
  s.arrived = Math.min(s.arrived, kept)
}

/** The roots grew to `placements` within the room the state holds: the new ones take it where
 *  they stand, still at the poses `worldOf` gives, their words touched — they arrive at the next
 *  write (`arriveRank`), the others' left as they are. Whether a placement moves reads as it did for every rank: no root is
 *  written (`rootWritten`). */
function appendPlacements(
  s: MobilityState,
  placements: number,
  worldOf: (rank: number) => ArrayLike<number>,
) {
  // Every slot's followers are weighed again at its parent's next move (`moveLead`).
  s.leadMoving.fill(0)
  s.leadCasts.fill(UNWEIGHED)
  for (let rank = s.count; rank < placements; rank++) {
    s.poses.set(worldOf(rank), rank * 16)
    s.changed.mark(rank)
  }
  s.count = placements
}

/** Sizes the state for `placements` roots; a new layout starts still, at the poses `worldOf` gives,
 *  its placements arriving at the next write (`arriveRank`). The placements keep their state when the
 *  roots grow: within the room held, only the new ones are written (`appendPlacements`); past it,
 *  every word is written anew. */
export function ensureLayout(
  s: MobilityState,
  placements: number,
  worldOf: (rank: number) => ArrayLike<number>,
) {
  if (s.count === placements) return
  if (placements > s.count && placements <= s.moving.length)
    appendPlacements(s, placements, worldOf)
  else resizePlacements(s, placements, worldOf)
}
