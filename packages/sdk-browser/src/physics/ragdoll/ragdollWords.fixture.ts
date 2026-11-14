import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  ADD_WORDS,
  FILTER_WORDS,
  JOINT_WORDS,
  OP,
  UNJOINT_WORDS,
} from '../../../../sdk-core/src/physics/layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_ACT_WORDS,
  RAGDOLL_COLLISION_WORDS,
  RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_DRIVE_WORDS,
  RAGDOLL_JOINT_POSE_WORDS,
  RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_LIMITS_WORDS,
  RAGDOLL_PART_WORDS,
  RAGDOLL_POSE_WORDS,
  RAGDOLL_SHOT_WORDS,
  RAGDOLL_TARGET_WORDS,
  RAGDOLL_TUNE_WORDS,
  RAGDOLL_WEAPON_WORDS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'

/** One command a frame wrote: its opcode, then its words and their floats from its first. */
export interface Written {
  readonly op: number
  readonly words: Uint32Array
  readonly floats: Float32Array
}

/** The length in words of each command a ragdoll's world writes, read from its words `w`: a body
 *  the page moves, pushes or sets (the node follower's, the session host's) one of an opcode and a
 *  slot, then a vector and — moved — a turn, or its flags, its gravity's scale, its matter. */
const LENGTHS: Record<number, (w: Uint32Array) => number> = {
  [OP.filter]: () => FILTER_WORDS,
  [OP.add]: (w) => ADD_WORDS + w[23] * 3 + w[24],
  [OP.remove]: () => 2,
  [OP.teleport]: () => 9,
  [OP.moveKinematic]: () => 9,
  [OP.velocity]: () => 5,
  [OP.angularVelocity]: () => 5,
  [OP.impulse]: () => 5,
  [OP.angularImpulse]: () => 5,
  [OP.wake]: () => 2,
  [OP.flags]: () => 3,
  [OP.gravityScale]: () => 3,
  [OP.material]: () => 4,
  [OP.gravity]: () => 4,
  [OP.impulseAt]: () => 8,
  [OP.joint]: (w) => JOINT_WORDS + w[7],
  [OP.unjoint]: () => UNJOINT_WORDS,
  [OP.ragdoll]: (w) => RAGDOLL_WORDS + w[2] * RAGDOLL_PART_WORDS,
  [OP.ragdollDrive]: (w) => RAGDOLL_DRIVE_WORDS + w[3] * RAGDOLL_DRIVE_PART_WORDS,
  [OP.ragdollPose]: (w) => RAGDOLL_POSE_WORDS + w[2] * PART_POSE_WORDS,
  [OP.ragdollTarget]: () => RAGDOLL_TARGET_WORDS,
  [OP.ragdollWeapon]: () => RAGDOLL_WEAPON_WORDS,
  [OP.ragdollShot]: () => RAGDOLL_SHOT_WORDS,
  [OP.ragdollTune]: (w) => RAGDOLL_TUNE_WORDS + w[2],
  [OP.ragdollLimits]: (w) => RAGDOLL_LIMITS_WORDS + w[2] * RAGDOLL_LIMITS_PART_WORDS,
  [OP.ragdollAct]: () => RAGDOLL_ACT_WORDS,
  [OP.ragdollJointPose]: () => RAGDOLL_JOINT_POSE_WORDS,
  [OP.ragdollCollision]: (w) => RAGDOLL_COLLISION_WORDS + w[2],
}

/** The commands `writer` wrote since it was last taken, in order, taken: an opcode none of
 *  `LENGTHS`' throws. */
export const taken = (writer: CommandWriter) => commandsOf(writer.take())

/** The commands of the words `all` a writer gave, in order: an opcode none of `LENGTHS`' throws. */
export function commandsOf(all: Uint32Array): Written[] {
  const found: Written[] = []
  for (let at = 0; at < all.length;) {
    const length = LENGTHS[all[at]]
    if (!length) throw new Error(`No reader for opcode ${all[at]} at word ${at}.`)
    const words = all.subarray(at)
    const end = at + length(words)
    found.push({
      op: all[at],
      words: all.subarray(at, end),
      floats: new Float32Array(all.buffer, all.byteOffset + at * 4, end - at),
    })
    at = end
  }
  return found
}

/** The commands of `op` among `written`. */
export const ofOp = (written: readonly Written[], op: number) =>
  written.filter((command) => command.op === op)

/** The RAGDOLL the next frame of `page` writes, the commands it wrote taken: the ragdoll's id, and
 *  the status its bodies are made with (its last head word). */
export function madeIn(page: { frame(): void; writer: CommandWriter }) {
  page.frame()
  const [{ words }] = ofOp(taken(page.writer), OP.ragdoll)
  return { id: words[1], status: words[RAGDOLL_WORDS - 1] }
}
