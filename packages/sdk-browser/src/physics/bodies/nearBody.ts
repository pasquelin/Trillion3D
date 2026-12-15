/**
 * What `bodiesNear` (`bodiesNear.ts`) writes, as the rest of the engine reads it through the
 * bodies' door (`engine.ts`): the moving bodies about a point along the ground, the grass's
 * pushers (`modules/terrain/grass/blades/pushers.ts`).
 */
import type { CharacterSettings } from '../../../../sdk-core/src/collision/characterSettings.ts'

/** Numbers a body takes in what `bodiesNear` writes: `x, y, z`, the radius it reaches, then its
 *  velocity along x and z, m/s. */
export const NEAR_BODY_FLOATS = 6

/** The possessed character as the physics draws it (`createPhysicsCharacter`): its feet at the
 *  frame's time, its velocity and the settings its capsule is sized by. */
export type NearCharacter = {
  readonly feet: ArrayLike<number>
  readonly velocity: ArrayLike<number>
  readonly settings: Pick<CharacterSettings, 'capsuleRadius'>
}

/** Row `at` of `out` written, `NEAR_BODY_FLOATS` numbers, where room is left: the count after. */
export function writeNearRow(
  out: Float32Array,
  at: number,
  x: number,
  y: number,
  z: number,
  radius: number,
  vx: number,
  vz: number,
) {
  const o = at * NEAR_BODY_FLOATS
  if (o + NEAR_BODY_FLOATS > out.length) return at
  out[o] = x
  out[o + 1] = y
  out[o + 2] = z
  out[o + 3] = radius
  out[o + 4] = vx
  out[o + 5] = vz
  return at + 1
}

/** The character's row at `at` (`writeNearRow`): its capsule's lower sphere — the part of it the
 *  ground meets —, at its velocity. The count after. */
export function writeNearCharacter(out: Float32Array, at: number, character: NearCharacter) {
  const { feet, velocity: v } = character,
    radius = character.settings.capsuleRadius
  return writeNearRow(out, at, feet[0], feet[1] + radius, feet[2], radius, v[0], v[2])
}
