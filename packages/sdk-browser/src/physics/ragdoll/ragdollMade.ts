/**
 * A ragdoll made in a session's module: its id and its parts' body slots, its rig and pose, its two
 * states (`../step/twoSteps.ts`) and what it last sent — its drive, its mode —, and each frame's
 * work for it: the targets, the drive, the drawn bones, the recovery.
 */
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import { smoothstep } from '../../../../math/src/scalar/reals.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  collisionHead,
  writeRagdollCollision,
  writeRagdollDrive,
  writeRagdollJointPose,
  writeRagdollLimits,
  writeRagdollPose,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_COLLISION_WORDS,
  RAGDOLL_DRIVE_FLOATS,
  RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_GROUNDED,
  RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_MODE,
  RAGDOLL_NO_GROUND,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  RAGDOLL_TUNING_COUNT,
  type RagdollMeasures,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import { blendsUp, getUpFrame } from './ragdollGetUp.ts'
import { bitAt, LASTING, POSE_TURNS } from './ragdollParts.ts'
import { createReachSent, type ReachSent } from './ragdollReach.ts'
import { writeStrikes } from './ragdollStrikes.ts'
import type { RagdollPose } from './ragdollPose.ts'
import { limitsInto, type RagdollRig } from './ragdollRig.ts'
import type { RagdollHandle, RagdollSessionLink } from './ragdoll.ts'

/** A ragdoll made in a session's module (`createMade`). */
export interface Made {
  readonly ragdoll: RagdollHandle
  /** What its session gave its ragdoll to answer by (`RagdollHandle._session`), null until it is
   *  made in the module: a ragdoll another world made since holds that world's, not this one
   *  (`dropMade`). */
  link: RagdollSessionLink | null
  id: number
  readonly engines: readonly number[]
  /** The engine id of an object's body, -1 while it is not simulated (`ragdollReach.ts`). */
  readonly idOf: (node: Object3D) => number
  /** Where its bodies were made (`PART_POSE_WORDS` a part). */
  readonly start: Float32Array
  readonly rig: RagdollRig
  readonly pose: RagdollPose
  /** The parts' states a step before the newest and the newest (`PART_POSE_WORDS` a part), the
   *  arcs between their turns, and the parts by rank (`interpolateAll`'s list). */
  readonly from: Float32Array
  readonly to: Float32Array
  readonly arcs: Float64Array
  readonly list: Int32Array
  /** RAGDOLL_DRIVE's floats: the reflexes and the damping, then each part's asks. */
  readonly drive: Float32Array
  readonly weights: Float32Array
  /** What it last sent: its asks' count, the mode and whether, animated, it is set on its ground
   *  (`RAGDOLL_GROUNDED`: its get-up's, `writeDrive`); whether the level of detail lets it go. */
  asked: number
  mode: number
  grounded: boolean
  demoted: boolean
  remakes: number
  /** A recovery's seconds left and in all, and the share of its first snapshot its ease had left
   *  when it took its own (`recoveryShare`: 1, but for one that goes on from where an earlier one
   *  had brought its pose, `blendOn`); whether it drew its bones last frame, and whether its bodies
   *  moved since. */
  readonly recovery: { left: number; total: number; snapped: number }
  drew: boolean
  moved: boolean
  /** Its body's measures, its tuning's count it last wrote and the floats it writes it with
   *  (`ragdollTune.ts`), and what it last wrote of its reach (`ragdollReach.ts`). */
  readonly measures: RagdollMeasures
  tuned: number
  readonly tune: Float32Array
  readonly reachSent: ReachSent
  /** The count of its joints' limits its make or its last RAGDOLL_LIMITS held
   *  (`RagdollHandle._limits`), and the floats it writes them with (`writeLimits`), made by the
   *  first: a ragdoll whose limits never change holds none. */
  limited: number
  limits: Float32Array | null
  /** The count of its parts' poses changed it last wrote at (`RagdollHandle._poseChanges`), and
   *  the poses it wrote (`POSE_TURNS` a part), made by the first: a ragdoll made holds none. */
  posed: number
  poses: Float32Array | null
  /** The count of its collisions' changes it last read (`RagdollHandle._collisions`; -1: read at
   *  its first frame, a ragdoll made after a change of them); the RAGDOLL filter it was made with
   *  (`makeMade`); the RAGDOLL_COLLISION words its parts collide by in the module once a change of
   *  them was written — none while they stand as its make left them (`asMade`) —, and the words
   *  the next change is read into, swapped with them as one is written. */
  collided: number
  filter: number
  collision: Uint32Array | null
  reading: Uint32Array | null
}

/** The mode the module is asked for: the page's, or what the level of detail leaves of it — an
 *  `'active'` one moved by the animation, a `'limp'` one asleep where it lies. */
function sentMode(ragdoll: RagdollHandle, demoted: boolean) {
  const mode = RAGDOLL_MODE[ragdoll.mode]
  if (!demoted || mode === RAGDOLL_MODE.animated) return mode
  return mode === RAGDOLL_MODE.limp ? RAGDOLL_MODE.asleep : RAGDOLL_MODE.animated
}

/** The made record of `ragdoll` under `id`, its parts in the body slots `engines`, an object's
 *  body named by `idOf`. */
export function createMade(
  ragdoll: RagdollHandle,
  id: number,
  { engines, idOf }: { engines: readonly number[]; idOf: (node: Object3D) => number },
  rig: RagdollRig,
  pose: RagdollPose,
  start: Float32Array,
): Made {
  const parts = engines.length
  return {
    ...{ ragdoll, link: null, id, engines, idOf, start, rig, pose },
    from: new Float32Array(parts * PART_POSE_WORDS),
    to: new Float32Array(parts * PART_POSE_WORDS),
    arcs: new Float64Array(parts * 3),
    list: Int32Array.from({ length: parts }, (_, k) => k),
    drive: new Float32Array(RAGDOLL_DRIVE_FLOATS + parts * RAGDOLL_DRIVE_PART_WORDS),
    weights: new Float32Array(parts),
    ...{ asked: -1, mode: -1, grounded: false, demoted: false, remakes: ragdoll._remakes },
    ...{ recovery: { left: 0, total: 0, snapped: 1 }, drew: false, moved: false },
    measures: ragdoll.measures,
    tuned: -1,
    tune: new Float32Array(RAGDOLL_TUNING_COUNT),
    reachSent: createReachSent(),
    ...{ limited: ragdoll._limits, limits: null, posed: 0, poses: null },
    collided: ragdoll._collisions > 0 ? -1 : 0,
    ...{ filter: 0, collision: null, reading: null },
  }
}

/** Every channel at once, two words: what a ragdoll's stagger answers as made. */
const EVERY_CHANNEL = [0xffffffff, 0xffffffff] as const
/** The words a RAGDOLL_COLLISION write sets itself before the head's own: `op, id, part count`. */
const COMMAND_WORDS = 3

/** `words`, a ragdoll's RAGDOLL_COLLISION, as its make leaves it: every part of `filter` (RAGDOLL's),
 *  its parts kept apart as made, every moving body's blow a hit, none written as an event. */
function asMade(filter: number, words: Uint32Array) {
  words.fill(filter, RAGDOLL_COLLISION_WORDS)
  collisionHead(words, true, EVERY_CHANNEL, false)
  return words
}

/** Writes what `made`'s parts collide with when its ragdoll's collisions changed since it last
 *  read them (`RagdollHandle._collided`) and the words they make are not those the module holds:
 *  set as they stand, nothing is sent. Each collision is the one its setter resolved, its filter
 *  found again by the writer (`CommandWriter.filter`): the ragdoll's own, a part's own
 *  (`RagdollPartControl.collision`). */
function writeCollision(made: Made, writer: CommandWriter) {
  const { ragdoll } = made
  if (made.collided === ragdoll._collisions) return
  made.collided = ragdoll._collisions
  const { parts, selfCollision } = ragdoll
  const count = RAGDOLL_COLLISION_WORDS + parts.length
  const held = made.collision ?? asMade(made.filter, new Uint32Array(count))
  const words = made.reading?.length === count ? made.reading : new Uint32Array(count)
  collisionHead(words, selfCollision, ragdoll._struckWords ?? EVERY_CHANNEL, ragdoll._tellsBlows)
  const own = writer.filter(ragdoll._resolved, false)
  for (let k = 0; k < parts.length; k++) {
    const its = parts[k]._resolved
    words[RAGDOLL_COLLISION_WORDS + k] = its ? writer.filter(its, false) : own
  }
  if (sameRange(words, held, count - COMMAND_WORDS, COMMAND_WORDS, COMMAND_WORDS)) {
    made.reading = words
    return
  }
  writeRagdollCollision(writer, made.id, words)
  made.reading = held
  made.collision = words
}

/** Writes each of `made`'s parts' poses that is not the one it last wrote — none as it is made —
 *  when its ragdoll's changed since (`RagdollHandle._posed`): a ragdoll that never asked one reads
 *  nothing. */
function writePoses(made: Made, writer: CommandWriter) {
  const { ragdoll } = made,
    asked = ragdoll._poses
  if (made.posed === ragdoll._poseChanges) return
  made.posed = ragdoll._poseChanges
  if (!asked) return
  const sent = (made.poses ??= new Float32Array(asked.length))
  for (let at = POSE_TURNS; at < asked.length; at += POSE_TURNS) {
    if (sameRange(asked, sent, POSE_TURNS, at, at)) continue
    sent[at] = asked[at]
    sent[at + 1] = asked[at + 1]
    sent[at + 2] = asked[at + 2]
    writeRagdollJointPose(writer, made.id, at / POSE_TURNS, asked, at)
  }
}

/** Writes `made`'s tuning when it changed since it last did — at once when it is made. */
export function writeTune(made: Made, writer: CommandWriter) {
  const { _tuning: tuning } = made.ragdoll
  if (made.tuned === tuning.changes) return
  tuning.write(writer, made.id, made.measures, made.tune)
  made.tuned = tuning.changes
}

/** Writes `made`'s joints' limits when its ragdoll's changed in place since its make or since it
 *  last did (`RagdollHandle._limit`): each part's limits and soft limit, as RAGDOLL writes them. */
function writeLimits(made: Made, writer: CommandWriter) {
  const { ragdoll } = made
  if (made.limited === ragdoll._limits) return
  const { parts } = ragdoll.asset
  const limits = (made.limits ??= new Float32Array(parts.length * RAGDOLL_LIMITS_PART_WORDS))
  for (let k = 0; k < parts.length; k++) {
    const at = k * RAGDOLL_LIMITS_PART_WORDS
    // Its four limits, then its soft limit.
    limitsInto(limits, at, at + 4, parts[k].joint)
  }
  writeRagdollLimits(writer, made.id, limits)
  made.limited = ragdoll._limits
}

/** The key its states are kept under (`createTwoSteps`). */
export const keyOf = (made: Made) => made.id & BODY_INDEX

/** Whether `made`'s bodies are what it shows in `mode`, set on its ground or not (`grounded`):
 *  simulated, or animated and raised onto its ground by the module (`RAGDOLL_GROUNDED`). */
export const showsBodies = (mode: number, grounded: boolean) =>
  mode !== RAGDOLL_MODE.animated || grounded

/** Whether `made`, sent in `mode`, rises by its get-up's blend (`blendsUp`): animated, its bodies
 *  set on that blend (`writeTargets`). */
const blendsIn = (made: Made, mode: number) => mode === RAGDOLL_MODE.animated && blendsUp(made)

/** Writes `made`'s drive in `mode` (`sentMode`) — animated, set on its ground (`grounded`) while it
 *  rises by its get-up's blend (`blendsIn`) — when what it asks, its mode or that changed: its
 *  reflexes and damping, then per part its muscle, hold and whether the animation moves it. */
export function writeDrive(
  made: Made,
  writer: CommandWriter,
  mode = sentMode(made.ragdoll, made.demoted),
  grounded = blendsIn(made, mode),
) {
  const { ragdoll, drive } = made
  if (made.asked === ragdoll._asks && made.mode === mode && made.grounded === grounded) return
  const { strength, hold } = ragdoll
  ragdoll.reflexes.writeInto(drive)
  ragdoll.damping.writeInto(drive)
  for (let k = 0; k < made.list.length; k++) {
    const o = RAGDOLL_DRIVE_FLOATS + k * RAGDOLL_DRIVE_PART_WORDS,
      own = ragdoll._strengths[k]
    drive[o] = strength * own
    drive[o + 1] = hold * Math.min(1, own)
    // In 'active', a part showing none of its simulation is the animation's.
    drive[o + 2] = mode === RAGDOLL_MODE.active && ragdoll._blends[k] === 0 ? 1 : 0
  }
  writeRagdollDrive(writer, made.id, grounded ? mode | RAGDOLL_GROUNDED : mode, drive)
  // Its bodies shown from now on where the animation was — taken by the simulation from it, or set
  // on their ground —, they start where the animation stands; made, where they were made. Shown
  // already — out of a get-up set on its ground into the simulation, or into it from the
  // simulation —, its states hold where they stand.
  const was = made.mode
  if ((was < 0 || !showsBodies(was, made.grounded)) && showsBodies(mode, grounded)) {
    made.pose.startAt(was < 0 ? made.start : made.pose.targets)
    copyStates(made)
  }
  made.asked = ragdoll._asks
  made.mode = mode
  made.grounded = grounded
}

/** Both of `made`'s states set to where its pose's bodies stand (`RagdollPose.sim`). */
function copyStates(made: Made) {
  const { position, quaternion } = made.pose.sim
  for (let k = 0; k < made.list.length; k++) {
    const o = k * PART_POSE_WORDS
    for (let i = 0; i < 3; i++) made.to[o + i] = position[k * 3 + i]
    for (let i = 0; i < 4; i++) made.to[o + 3 + i] = quaternion[k * 4 + i]
  }
  made.from.set(made.to)
  made.arcs.fill(0)
}

/** The height along up of the ground the clip of `made`'s ragdoll was made on, m, while it rises by
 *  its get-up's blend set on its ground (`rising`): the plane through its model's origin, where the
 *  clip's author stood it, up the world's +y as its get-up reads it (`ragdollGetUp.ts` groundOf):
 *  its world matrix's y translation, made current as `worldPoseOf` makes it, the very number that
 *  pose reads off it — its turn and scale left undecomposed, each frame of a get-up.
 *  Else none (`RAGDOLL_NO_GROUND`): the module reads it of a ragdoll set on its ground alone. */
const clipGround = (made: Made, rising: boolean) =>
  rising ? resolveCameraWorld(made.ragdoll.model).matrixWorld.elements[13] : RAGDOLL_NO_GROUND

/** Whether the module follows the animation in `mode`: an animated or active ragdoll. */
const follows = (mode: number) => mode === RAGDOLL_MODE.animated || mode === RAGDOLL_MODE.active

/** The frame's targets, in `mode`: sent while the module follows the animation (an animated or
 *  active ragdoll) and they moved, or it starts following them, reached over the frame's `steps`,
 *  with the ground their clip was made on (`clipGround`).
 *  Rising by its get-up's blend (`rising`, `blendsIn`), they are the pose its recovery blends,
 *  `blending` of its snapshot left (`blendTargets`) — its bodies go from where they lay into the
 *  clip at the blend's eased pace: what a body carries takes its speed —, and once its blend is
 *  done, the animation's at each frame, moved or not. Its get-up let go of in its blend — a mode
 *  set, a recovery asked: set on its ground till now (`Made.grounded`, as its last drive left it)
 *  and rising no more —, they are the animation's at once, moved or not: no pose of its blend is
 *  left for the module to put its bodies on, nor for its muscles to reach for. A limp one keeps
 *  the last — sent those of the frame it goes limp at from the plain animation or the simulation:
 *  how far its parts go on moving, the speed they keep (`freeParts`) —: where the animation would
 *  hold it, what its fall is measured against. Before the drive: a ragdoll the animation takes
 *  back is put on these — set on its ground, it goes on toward them from where its bodies stand. */
function writeTargets(
  made: Made,
  writer: CommandWriter,
  moved: boolean,
  mode: number,
  steps: number,
  blending: number,
  rising: boolean,
) {
  const changed =
    rising && blending > 0
      ? made.pose.blendTargets(blending, made.ragdoll._torn)
      : (moved || rising || made.grounded) && made.pose.target()
  // Let go limp, it is sent the frame's targets once more — but from its get-up's ground, where
  // they are its clip's, not where its bodies go.
  const letGo = mode === RAGDOLL_MODE.limp && follows(made.mode) && !made.grounded
  if ((follows(mode) && (changed || mode !== made.mode)) || letGo)
    writeRagdollPose(writer, made.id, steps, made.pose.targets, clipGround(made, rising))
}

/** Each part's drawn weight, its bodies shown (`shown`, `showsBodies`): its blend, else none — but
 *  a part torn off's, whole whatever its blend: it lies where its body went in every mode —, and
 *  every part's set on its ground (`Made.grounded`): its body is the pose its get-up sets, raised
 *  onto it; whether one changed. */
function weigh(made: Made, shown: boolean) {
  const { _blends: blends, _torn: torn } = made.ragdoll
  let changed = false
  for (let k = 0; k < made.weights.length; k++) {
    const whole = made.grounded || (torn && bitAt(torn, k))
    const weight = whole ? 1 : shown ? blends[k] : 0
    changed ||= made.weights[k] !== weight
    made.weights[k] = weight
  }
  return changed
}

/** `made`'s recovery moved on by `seconds` of the simulation: the share of its snapshot its pose
 *  keeps, eased by its time left (`smoothstep`: 1 to 0, no speed at either end) — the blend leaves
 *  the pose drawn and lands on the animation without a jump in speed —; none once it is done, or
 *  with none going on. One whose snapshot was taken part way through that ease, x₀ of its time
 *  left (made again in a get-up's blend, `blendOn`), holds the pose the ease had brought it to,
 *  s(x₀) of the first snapshot left in it (`snapped`): what is left of it is the ease's share over
 *  that, s(x) / s(x₀). Its pose goes on from the one drawn at the ease's pace; but that pose holds
 *  the animation's of the frame it was taken at, by 1 − s(x₀): the animation's own motion since is
 *  left out by (1 − s(x₀)) s(x) / s(x₀) of it — that whole share at once as it is made again, 16 %
 *  of the clip's speed three quarters of the blend's time from its end —, none by its end. */
function recoveryShare(made: Made, seconds: number) {
  const { recovery } = made
  if (recovery.left <= 0) return 0
  recovery.left = Math.max(0, recovery.left - seconds)
  return smoothstep(recovery.left / recovery.total) / recovery.snapped
}

/** Draws `made`'s bones: blended with its bodies while simulated and they, the animation
 *  (`moved`) or a weight changed, from its snapshot while it recovers (`share` of it left) — a
 *  part torn off from its body still —, given back to the animation once neither. Set on its
 *  ground (`Made.grounded`), its bodies are the pose its recovery blends raised onto it
 *  (`writeTargets`): drawn from them, blend and all. */
function drawMade(made: Made, moved: boolean, share: number) {
  const { pose } = made
  if (share > 0 && !made.grounded) {
    made.weights.fill(share)
    const { _torn: torn } = made.ragdoll
    for (let k = 0; torn && k < made.weights.length; k++) if (bitAt(torn, k)) made.weights[k] = 1
    pose.draw(made.weights, true, torn)
    made.drew = true
    return
  }
  const shown = showsBodies(made.mode, made.grounded)
  // Drawn from its bodies while they are what it shows (`showsBodies`), or while a part torn off
  // lies where it went; an animated one weighs nothing, its weights left as they are.
  if (shown || made.ragdoll._torn) {
    const weighed = weigh(made, shown)
    if (weighed || made.moved || moved || !made.drew) pose.draw(made.weights, false)
    made.drew = true
  } else if (made.drew) {
    pose.restore()
    made.drew = false
  }
  made.moved = false
}

/** Starts the recovery `made`'s ragdoll asked for, in place of one going on: the pose drawn now is
 *  kept, and blends from it to the animation over its seconds (none — a mode set —: at once) —
 *  drawn, or, rising by its get-up, its bodies set on it (`writeTargets`). */
function beginRecovery(made: Made) {
  const seconds = made.ragdoll._recover
  if (seconds === null) return
  made.ragdoll._recover = null
  if (!made.drew) return
  // None — a mode set —: the recovery going on ends, nothing kept to blend from.
  if (seconds > 0) made.pose.snap(made.ragdoll._torn)
  made.recovery.left = made.recovery.total = seconds
  made.recovery.snapped = 1
}

/** `made`'s parts' frames into its ragdoll's: where its bodies stand while simulated or set on
 *  their ground (`showsBodies`), else where the animation holds them. */
export function showParts(made: Made) {
  const shown = showsBodies(made.mode, made.grounded),
    { parts, _torn: torn } = made.ragdoll
  made.ragdoll._shown = shown
  for (let k = 0; k < parts.length; k++) {
    // A part torn off is where its body went, in every mode.
    const { p, q } = made.pose.part(k, shown || bitAt(torn, k))
    parts[k].position.set(p[0], p[1], p[2])
    parts[k].quaternion.set(q[0], q[1], q[2], q[3])
    parts[k]._framed = true
  }
}

/** `made`'s frame: its get-up and recovery begun, the animation read, a recovery moved on by
 *  `seconds`, the targets of the frame's `steps`, its tuning, its joints' limits and its drive
 *  sent, then where its head and hands reach, what it is asked to do, its parts' poses and the hits
 *  and shots asked since — on its bodies as the drive left them —, its bones drawn, its parts
 *  shown; whether a recovery or a get-up goes on. Its commands go in the page's waking message
 *  `flush` (`SessionState.wakes`). */
export function frameMade(
  made: Made,
  writer: CommandWriter,
  steps: number,
  seconds: number,
  flush: number,
) {
  const gettingUp = getUpFrame(made, seconds)
  beginRecovery(made)
  const moved = made.pose.read(),
    was = made.mode,
    wasGrounded = made.grounded,
    mode = sentMode(made.ragdoll, made.demoted),
    rising = blendsIn(made, mode),
    share = recoveryShare(made, seconds)
  writeTargets(made, writer, moved, mode, steps, share, rising)
  writeTune(made, writer)
  writeLimits(made, writer)
  writeCollision(made, writer)
  writeDrive(made, writer, mode, rising)
  made.ragdoll._reach.write(writer, made.id, made.reachSent, made.idOf)
  made.ragdoll._acts.write(writer, made.id, made.measures, made.idOf)
  writePoses(made, writer)
  // Let go by the level of detail, it takes no strike: its bodies sleep or follow the animation.
  // None asked, the queue is left as it stands: a list's length written is a call of its own.
  const strikes = made.ragdoll._strikes
  if (strikes.length > 0) {
    if (made.demoted) strikes.length = 0
    else writeStrikes(strikes, writer, made.id, made.engines)
  }
  // Given back to the animation, it has neither fallen nor settled; what lasts for its rig's life
  // — a part torn off, a joint broken — it keeps, told once.
  const { ragdoll } = made
  if (mode === RAGDOLL_MODE.animated && ragdoll._status & ~LASTING)
    ragdoll._told(ragdoll._status & LASTING, ragdoll._broken, ragdoll._torn)
  // What it was asked is written: the answer of a tick that heard it tells where it is.
  if (ragdoll._woken === 2) {
    ragdoll._woken = 1
    ragdoll._wokenAt = flush
  }
  const shown = moved || made.moved || mode !== was || made.grounded !== wasGrounded
  const recovering = share > 0
  drawMade(made, moved, share)
  made.ragdoll._recovering = recovering
  if (shown) showParts(made)
  return recovering || gettingUp
}
