import type { CommandWriter } from '../commands.ts'
import { OP } from '../layout.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_DRIVE_PART_WORDS,
  RAGDOLL_PART_WORDS,
  RAGDOLL_POSE_WORDS,
  RAGDOLL_REFLEX_FLOATS,
  RAGDOLL_WORDS,
} from './ragdollLayout.ts'

/** The head words each command is written with, filled in place: a frame's commands allocate
 *  nothing — the four of a drive's or a pose's (`headOf`), and a RAGDOLL's. */
const head = new Uint32Array(RAGDOLL_POSE_WORDS),
  made = new Uint32Array(RAGDOLL_WORDS)

/** `head` holding `op, id, a, b`. */
function headOf(op: number, id: number, a: number, b: number) {
  head[0] = op
  head[1] = id
  head[2] = a
  head[3] = b
  return head
}

/**
 * Makes the ragdoll `id` of `parts` (`RAGDOLL_PART_WORDS` a part, floats in place, the engine id
 * and the parent as words), its bodies made with `filter`, of its model's collision group `owner`
 * (`ragdollLayout.ts` RAGDOLL).
 */
export function writeRagdoll(
  writer: CommandWriter,
  id: number,
  [filter, owner]: readonly [number, number],
  parts: Uint32Array,
) {
  made.set(headOf(OP.ragdoll, id, parts.length / RAGDOLL_PART_WORDS, filter))
  made[RAGDOLL_WORDS - 1] = owner
  writer.put(made)
  writer.put(parts)
}

/** What ragdoll `id` is asked for: its `mode` (`RAGDOLL_MODE`), then in `drive` its reflexes'
 *  strengths (`RAGDOLL_REFLEX_FLOATS`) and per part `muscle, hold, kinematic`
 *  (`RAGDOLL_DRIVE_PART_WORDS` floats a part). */
export function writeRagdollDrive(
  writer: CommandWriter,
  id: number,
  mode: number,
  drive: Float32Array,
) {
  const parts = (drive.length - RAGDOLL_REFLEX_FLOATS) / RAGDOLL_DRIVE_PART_WORDS
  writer.put(headOf(OP.ragdollDrive, id, mode, parts), drive)
}

/** The animated frame of each part of ragdoll `id` in the world (`poses`, `PART_POSE_WORDS` a
 *  part), reached over the next `steps` fixed steps. */
export function writeRagdollPose(
  writer: CommandWriter,
  id: number,
  steps: number,
  poses: Float32Array,
) {
  writer.put(headOf(OP.ragdollPose, id, poses.length / PART_POSE_WORDS, Math.max(1, steps)), poses)
}
