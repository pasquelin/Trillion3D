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
