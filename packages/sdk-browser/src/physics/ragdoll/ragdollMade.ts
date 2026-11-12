/**
 * A ragdoll made in a session's module: its id and its parts' body slots, its rig and pose, its two
 * states (`../step/twoSteps.ts`) and what it last sent — its drive, its mode —, and each frame's
 * work for it: the targets, the drive, the drawn bones, the recovery.
 */
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  writeRagdollDrive,
  writeRagdollLimits,
  writeRagdollPose,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_DRIVE_FLOATS,
  RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_MODE,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_TUNING_COUNT } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { getUpFrame } from './ragdollGetUp.ts'
import { createReachSent } from './ragdollReach.ts'
import { writeStrikes } from './ragdollStrikes.ts'
import type { RagdollPose } from './ragdollPose.ts'
import { limitsInto, type RagdollRig } from './ragdollRig.ts'
import type { RagdollHandle, RagdollSessionLink } from './ragdoll.ts'

/** A made ragdoll (`createMade`). */
export type Made = ReturnType<typeof createMade>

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
) {
  const parts = engines.length
  return {
    ragdoll,
    id,
    engines,
    /** The engine id of an object's body, -1 while it is not simulated (`ragdollReach.ts`). */
    idOf,
    /** Where its bodies were made (`PART_POSE_WORDS` a part). */
    start,
    rig,
    pose,
    /** The parts' states a step before the newest and the newest (`PART_POSE_WORDS` a part), the
     *  arcs between their turns, and the parts by rank (`interpolateAll`'s list). */
    from: new Float32Array(parts * PART_POSE_WORDS),
    to: new Float32Array(parts * PART_POSE_WORDS),
    arcs: new Float64Array(parts * 3),
    list: Int32Array.from({ length: parts }, (_, k) => k),
    /** RAGDOLL_DRIVE's floats: the reflexes and the damping, then each part's asks. */
    drive: new Float32Array(RAGDOLL_DRIVE_FLOATS + parts * RAGDOLL_DRIVE_PART_WORDS),
    weights: new Float32Array(parts),
    /** What it last sent: its asks' count and the mode; whether the level of detail lets it go. */
    asked: -1,
    mode: -1,
    demoted: false,
    remakes: ragdoll._remakes,
    /** A recovery's seconds left and in all; whether it drew its bones last frame, and whether its
     *  bodies moved since. */
    recovery: { left: 0, total: 0 },
    drew: false,
    moved: false,
    /** Its body's measures, its tuning's count it last wrote and the floats it writes it with
     *  (`ragdollTune.ts`), and what it last wrote of its reach (`ragdollReach.ts`). */
    measures: ragdoll.measures,
    tuned: -1,
    tune: new Float32Array(RAGDOLL_TUNING_COUNT),
    reachSent: createReachSent(),
    /** The count of its joints' limits its make or its last RAGDOLL_LIMITS held
     *  (`RagdollHandle._limits`), and the floats it writes them with (`writeLimits`), made by the
     *  first: a ragdoll whose limits never change holds none. */
    limited: ragdoll._limits,
    limits: null as Float32Array | null,
    /** The link its make handed its ragdoll (`RagdollHandle._session`): its drop lets go of the
     *  ragdoll's state only while the ragdoll still holds it (`dropMade`). */
    link: null as RagdollSessionLink | null,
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

/** Writes `made`'s drive in `mode` (`sentMode`) when what it asks or its mode changed: its reflexes
 *  and damping, then per part its muscle, hold and whether the animation moves it. */
export function writeDrive(
  made: Made,
  writer: CommandWriter,
  mode = sentMode(made.ragdoll, made.demoted),
) {
  const { ragdoll, drive } = made
  if (made.asked === ragdoll._asks && made.mode === mode) return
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
  writeRagdollDrive(writer, made.id, mode, drive)
  // Taken by the simulation from the animation, its bodies start where the animation stands; made,
  // where they were made.
  const was = made.mode
  if ((was === RAGDOLL_MODE.animated || was < 0) && mode !== RAGDOLL_MODE.animated) {
    made.pose.startAt(was < 0 ? made.start : made.pose.targets)
    copyStates(made)
  }
  made.asked = ragdoll._asks
  made.mode = mode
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

/** The frame's targets, in `mode`: sent while the module follows the animation (an animated or
 *  active ragdoll) and they moved, or it starts following them, reached over the frame's `steps`.
 *  A limp one keeps the last: where the animation would hold it, what its fall is measured against.
 *  Before the drive: a ragdoll the animation takes back is put on these. */
function writeTargets(
  made: Made,
  writer: CommandWriter,
  moved: boolean,
  mode: number,
  steps: number,
) {
  const changed = moved && made.pose.target()
  const following = mode === RAGDOLL_MODE.animated || mode === RAGDOLL_MODE.active
  if (following && (changed || mode !== made.mode))
    writeRagdollPose(writer, made.id, steps, made.pose.targets)
}

/** Each part's drawn weight, in `simulated`: its blend, else none; whether one changed. */
function weigh(made: Made, simulated: boolean) {
  let changed = false
  for (let k = 0; k < made.weights.length; k++) {
    const weight = simulated ? made.ragdoll._blends[k] : 0
    changed ||= made.weights[k] !== weight
    made.weights[k] = weight
  }
  return changed
}

/** Draws `made`'s bones: blended with its bodies while simulated and they, the animation
 *  (`moved`) or a weight changed, from its snapshot while it recovers (`seconds` of the simulation
 *  on), given back to the animation once neither. Returns whether a recovery goes on. */
function drawMade(made: Made, moved: boolean, seconds: number) {
  const { pose, recovery } = made
  if (recovery.left > 0) {
    recovery.left = Math.max(0, recovery.left - seconds)
    const x = recovery.left / recovery.total
    // Eased: the blend leaves the pose drawn and lands on the animation without a jump in speed.
    made.weights.fill(x * x * (3 - 2 * x))
    if (recovery.left > 0) {
      pose.draw(made.weights, true)
      made.drew = true
      return true
    }
  }
  const simulated = made.mode !== RAGDOLL_MODE.animated,
    weighed = weigh(made, simulated)
  if (simulated) {
    if (weighed || made.moved || moved || !made.drew) pose.draw(made.weights, false)
    made.drew = true
  } else if (made.drew) {
    pose.restore()
    made.drew = false
  }
  made.moved = false
  return false
}

/** Starts the recovery `made`'s ragdoll asked for, in place of one going on: the pose drawn now is
 *  kept, the drawing blends from it to the animation over its seconds (none — a mode set —: at
 *  once). */
function beginRecovery(made: Made) {
  const seconds = made.ragdoll._recover
  if (seconds === null) return
  made.ragdoll._recover = null
  if (!made.drew) return
  // None — a mode set —: the recovery going on ends, nothing kept to blend from.
  if (seconds > 0) made.pose.snap()
  made.recovery.left = made.recovery.total = seconds
}

/** `made`'s parts' frames into its ragdoll's: where its bodies stand while simulated, else where
 *  the animation holds them. */
export function showParts(made: Made) {
  const simulated = made.mode !== RAGDOLL_MODE.animated,
    { parts } = made.ragdoll
  made.ragdoll._shown = simulated
  for (let k = 0; k < parts.length; k++) {
    const { p, q } = made.pose.part(k, simulated)
    parts[k].position.set(p[0], p[1], p[2])
    parts[k].quaternion.set(q[0], q[1], q[2], q[3])
    parts[k]._framed = true
  }
}

/** `made`'s frame: its get-up and recovery begun, the animation read, the targets of the frame's
 *  `steps`, its tuning, its joints' limits and its drive sent, then where its head and hands reach,
 *  what it is asked to do and the hits and shots asked since — on its bodies as the drive left them —, its bones drawn — a
 *  recovery moved on by `seconds` —, its parts shown; whether a recovery or a get-up goes on. */
export function frameMade(made: Made, writer: CommandWriter, steps: number, seconds: number) {
  const gettingUp = getUpFrame(made, seconds)
  beginRecovery(made)
  const moved = made.pose.read(),
    was = made.mode,
    mode = sentMode(made.ragdoll, made.demoted)
  writeTargets(made, writer, moved, mode, steps)
  writeTune(made, writer)
  writeLimits(made, writer)
  writeDrive(made, writer, mode)
  made.ragdoll._reach.write(writer, made.id, made.reachSent, made.idOf)
  made.ragdoll._acts.write(writer, made.id, made.measures, made.idOf)
  // Let go by the level of detail, it takes no strike: its bodies sleep or follow the animation.
  if (made.demoted) made.ragdoll._strikes.length = 0
  else writeStrikes(made.ragdoll._strikes, writer, made.id, made.engines)
  // Given back to the animation, it has neither fallen nor settled.
  if (mode === RAGDOLL_MODE.animated && made.ragdoll._status) made.ragdoll._told(0, 0, false)
  const shown = moved || made.moved || mode !== was
  const recovering = drawMade(made, moved, seconds)
  made.ragdoll._recovering = recovering
  if (shown) showParts(made)
  return recovering || gettingUp
}
