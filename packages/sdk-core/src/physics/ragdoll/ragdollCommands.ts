import type { CommandWriter } from '../commands.ts'
import { OP } from '../layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_COLLISION_FLAG,
  RAGDOLL_COLLISION_WORDS,
  RAGDOLL_DRIVE_FLOATS,
  RAGDOLL_ACT_WORDS,
  RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_JOINT_POSE_WORDS,
  RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_PART_WORDS,
  RAGDOLL_POSE_WORDS,
  RAGDOLL_SHOT_WORDS,
  RAGDOLL_TARGET_WORDS,
  RAGDOLL_WEAPON_WORDS,
  RAGDOLL_WORDS,
} from './ragdollLayout.ts'

/** The head words RAGDOLL is written with, and the four — `op, id` and two words — that head
 *  RAGDOLL_DRIVE, RAGDOLL_TUNE and RAGDOLL_LIMITS, filled in place: a frame's commands allocate
 *  nothing. */
const HEAD_WORDS = 4
const made = new Uint32Array(RAGDOLL_WORDS)
const head = new Uint32Array(HEAD_WORDS)
/** RAGDOLL_POSE's head words, its `ground` a float, filled in place through their float view. */
const poseHead = new Uint32Array(RAGDOLL_POSE_WORDS),
  poseHeadFloats = new Float32Array(poseHead.buffer)
/** A target's, a weapon's, a shot's, an act's and a joint pose's whole words, filled in place
 *  through their float views. */
const target = new Uint32Array(RAGDOLL_TARGET_WORDS),
  targetFloats = new Float32Array(target.buffer)
const weapon = new Uint32Array(RAGDOLL_WEAPON_WORDS),
  weaponFloats = new Float32Array(weapon.buffer)
const shot = new Uint32Array(RAGDOLL_SHOT_WORDS),
  shotFloats = new Float32Array(shot.buffer)
const act = new Uint32Array(RAGDOLL_ACT_WORDS),
  actFloats = new Float32Array(act.buffer)
const jointPose = new Uint32Array(RAGDOLL_JOINT_POSE_WORDS),
  jointPoseFloats = new Float32Array(jointPose.buffer)
/** The support of a weapon no other hand holds. */
const NO_SUPPORT: readonly number[] = [0, 0, 0]
/** The reactions' slots of RAGDOLL_SHOT, between its impulse and its arms. */
const REACTIONS = RAGDOLL_SHOT_WORDS - 10

/** `head` holding `op, id, a, b`. */
function headOf(op: number, id: number, a: number, b: number) {
  head[0] = op
  head[1] = id
  head[2] = a
  head[3] = b
  return head
}

/** The three numbers of `v` into `floats` from `at`. */
function three(floats: Float32Array, at: number, v: ArrayLike<number>) {
  floats[at] = v[0]
  floats[at + 1] = v[1]
  floats[at + 2] = v[2]
}

/**
 * Makes the ragdoll `id` of `parts` (`RAGDOLL_PART_WORDS` a part, floats in place, the engine id
 * and the parent as words), its bodies made with `filter`, lying on as `status` tells — the status
 * it had, made again where its bodies stood; 0 for a first make (`ragdollLayout.ts` RAGDOLL).
 */
export function writeRagdoll(
  writer: CommandWriter,
  id: number,
  { filter, status }: { filter: number; status: number },
  parts: Uint32Array,
) {
  made[0] = OP.ragdoll
  made[1] = id
  made[2] = parts.length / RAGDOLL_PART_WORDS
  made[3] = filter
  made[4] = status
  writer.put(made)
  writer.put(parts)
}

/** What ragdoll `id` is asked for: its `mode` (`RAGDOLL_MODE`; animated, `RAGDOLL_GROUNDED` over it
 *  for one set on its ground), then in `drive` its reflexes' strengths and its damping
 *  (`RAGDOLL_DRIVE_FLOATS`) and per part `muscle, hold, kinematic` (`RAGDOLL_DRIVE_PART_WORDS`
 *  floats a part). */
export function writeRagdollDrive(
  writer: CommandWriter,
  id: number,
  mode: number,
  drive: Float32Array,
) {
  const parts = (drive.length - RAGDOLL_DRIVE_FLOATS) / RAGDOLL_DRIVE_PART_WORDS
  writer.put(headOf(OP.ragdollDrive, id, mode, parts), drive)
}

/** The animated frame of each part of ragdoll `id` in the world (`poses`, `PART_POSE_WORDS` a
 *  part), reached over the next `steps` fixed steps, and the height along up of the ground their
 *  clip was made on, m (`ground`: its model's origin's; `RAGDOLL_NO_GROUND` for none, every part
 *  asked on the world's ground whole — `ragdollLayout.ts` RAGDOLL_POSE). */
export function writeRagdollPose(
  writer: CommandWriter,
  id: number,
  steps: number,
  poses: Float32Array,
  ground: number,
) {
  poseHead[0] = OP.ragdollPose
  poseHead[1] = id
  poseHead[2] = poses.length / PART_POSE_WORDS
  poseHead[3] = Math.max(1, steps)
  poseHeadFloats[4] = ground
  writer.put(poseHead, poses)
}

/** What ragdoll `id`'s head or hands are asked to reach (`ragdollLayout.ts` RAGDOLL_TARGET):
 *  `kind` (`RAGDOLL_TARGET`) for the hands `hands` (`RAGDOLL_HAND` bits), the point `at` in the
 *  world on the body of engine id `body` (`NO_INDEX`: the world's), a grip's `strength` and
 *  `pull`. */
export function writeRagdollTarget(
  writer: CommandWriter,
  id: number,
  { kind, hands, body }: { kind: number; hands: number; body: number },
  at: ArrayLike<number>,
  strength: number,
  pull: number,
) {
  target[0] = OP.ragdollTarget
  target[1] = id
  target[2] = kind
  target[3] = hands
  target[4] = body
  three(targetFloats, 5, at)
  targetFloats[8] = strength
  targetFloats[9] = pull
  writer.put(target)
}

/** What the hand on `side` (0 the left, 1 the right) of ragdoll `id` aims with
 *  (`ragdollLayout.ts` RAGDOLL_WEAPON): the body of engine id `body` (`NO_INDEX`: none), and in
 *  its frame its `muzzle`, its line's `direction`, and the other hand's `support` (`null`: none),
 *  told by the word `supported`. */
export function writeRagdollWeapon(
  writer: CommandWriter,
  id: number,
  { side, body }: { side: number; body: number },
  line: { muzzle: ArrayLike<number>; direction: ArrayLike<number> },
  support: ArrayLike<number> | null,
) {
  weapon[0] = OP.ragdollWeapon
  weapon[1] = id
  weapon[2] = side
  weapon[3] = body
  three(weaponFloats, 4, line.muzzle)
  three(weaponFloats, 7, line.direction)
  three(weaponFloats, 10, support ?? NO_SUPPORT)
  weapon[13] = support ? 1 : 0
  writer.put(weapon)
}

/** A bullet on part `part` of ragdoll `id` (`ragdollLayout.ts` RAGDOLL_SHOT): its `point` and
 *  `impulse` (N·s) in the world, each reaction's strength (`RAGDOLL_SHOT`'s five, in order; one
 *  `reactions` leaves out, 0) and what the arms do (`RAGDOLL_SHOT_ARMS`). */
export function writeRagdollShot(
  writer: CommandWriter,
  id: number,
  part: number,
  { point, impulse }: { point: ArrayLike<number>; impulse: ArrayLike<number> },
  reactions: ArrayLike<number>,
  arms: number,
) {
  shot[0] = OP.ragdollShot
  shot[1] = id
  shot[2] = part
  three(shotFloats, 3, point)
  three(shotFloats, 6, impulse)
  for (let i = 0; i < REACTIONS; i++) shotFloats[9 + i] = i < reactions.length ? reactions[i] : 0
  shot[RAGDOLL_SHOT_WORDS - 1] = arms
  writer.put(shot)
}

/** What fits ragdoll `id`'s behaviours to its body (`ragdollLayout.ts` RAGDOLL_TUNE): `values`,
 *  every value of `RAGDOLL_TUNING` in its order, lengths in metres (`scaledTuning`). */
export function writeRagdollTune(writer: CommandWriter, id: number, values: Float32Array) {
  writer.put(headOf(OP.ragdollTune, id, values.length, 0), values)
}

/** Each joint's limits of ragdoll `id` set in place (`ragdollLayout.ts` RAGDOLL_LIMITS): `limits`
 *  holds per part its four limits and its soft limit (`RAGDOLL_LIMITS_PART_WORDS` floats). */
export function writeRagdollLimits(writer: CommandWriter, id: number, limits: Float32Array) {
  writer.put(headOf(OP.ragdollLimits, id, limits.length / RAGDOLL_LIMITS_PART_WORDS, 0), limits)
}

/** What ragdoll `id` is asked to do (`ragdollLayout.ts` RAGDOLL_ACT): the act `kind`
 *  (`RAGDOLL_ACT`) with its `flags` (`RAGDOLL_ACT_FLAG`), about the body of engine id `body` and
 *  the part of rank `part` (`NO_INDEX`: none), its way or its point `at`, its `weight` and its own
 *  `value`. */
export function writeRagdollAct(
  writer: CommandWriter,
  id: number,
  { kind, flags, body, part }: { kind: number; flags: number; body: number; part: number },
  at: ArrayLike<number>,
  weight: number,
  value: number,
) {
  act[0] = OP.ragdollAct
  act[1] = id
  act[2] = kind
  act[3] = flags
  act[4] = body
  act[5] = part
  three(actFloats, 6, at)
  actFloats[9] = weight
  actFloats[10] = value
  writer.put(act)
}

/** The pose part `part` of ragdoll `id` is asked (`ragdollLayout.ts` RAGDOLL_JOINT_POSE): its turns
 *  about its joint's plane axis, its normal and its twist axis, radians, the three of `turns`
 *  from `at`. */
export function writeRagdollJointPose(
  writer: CommandWriter,
  id: number,
  part: number,
  turns: ArrayLike<number>,
  at: number,
) {
  jointPose[0] = OP.ragdollJointPose
  jointPose[1] = id
  jointPose[2] = part
  for (let i = 0; i < 3; i++) jointPoseFloats[3 + i] = turns[at + i]
  writer.put(jointPose)
}

/** Writes into the head of RAGDOLL_COLLISION `words` (`ragdollLayout.ts`) whether its parts meet
 *  each other as its make lets them (`self`) and whether the blows its reflexes answer are written
 *  (`struck`: a page listens, `Ragdoll.on('struck')`), and the two words of the channels whose
 *  bodies' blows its reflexes answer (`channelMaskWords`). */
export function collisionHead(
  words: Uint32Array,
  self: boolean,
  struckBy: readonly [number, number],
  struck: boolean,
) {
  words[3] = (self ? RAGDOLL_COLLISION_FLAG.self : 0) | (struck ? RAGDOLL_COLLISION_FLAG.struck : 0)
  words[4] = struckBy[0]
  words[5] = struckBy[1]
}

/** What ragdoll `id`'s parts collide with (`ragdollLayout.ts` RAGDOLL_COLLISION): `words` holds its
 *  head's own words (`collisionHead`), then each part's filter id, which the caller wrote. */
export function writeRagdollCollision(writer: CommandWriter, id: number, words: Uint32Array) {
  words[0] = OP.ragdollCollision
  words[1] = id
  words[2] = words.length - RAGDOLL_COLLISION_WORDS
  writer.put(words)
}
