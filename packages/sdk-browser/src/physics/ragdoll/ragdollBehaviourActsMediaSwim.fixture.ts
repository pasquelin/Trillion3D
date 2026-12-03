import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

// What ragdollBehaviourActsMediaSwim.test.ts and ragdollBehaviourActsMediaSwimLegs.test.ts share:
// the body set swimming in the `buoyancy` row's water, the way it is asked to swim, and how long
// it swims before it is read and is read.
/** How long it swims before it is read, and how long it is read, s. */
export const SETTLED = 3
export const READ = 6
/** Its front, the way it is asked to swim. */
export const AHEAD = { x: 0, y: 0, z: -1 }

/**
 * The body in `buoyancy`'s scene — its water a little denser than it, its surface 1.2 heights
 * over its soles: it floats, its head at the surface —, asked to swim trained along `toward`; with
 * none, it treads water.
 */
export async function swimming(toward?: { x: number; y: number; z: number }) {
  const { world, ragdoll } = await staged(ragdollBehaviour('buoyancy'))
  ragdoll.tuning = { swim: { skill: 1 } }
  ragdoll.act('swim', toward ? { toward } : {})
  return { world, ragdoll, surface: world.water.surface(0, 0)! }
}
