/**
 * A body's whole turning — its angular momentum about its centre of mass — as a page reads it frame
 * by frame: each part a point moving as its centre moved, and a rod its capsule long turning as its
 * frame turned. What tells a body turned by its own limbs alone, its whole turning kept, from one
 * turned from outside. Lengths in metres, a frame one fixed step.
 */
import type { RagdollPart } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, lineOf, minus, STEP } from './ragdollBehaviour.fixture.ts'
import { rotationOf } from './ragdollBehaviourBody.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How long `part`'s capsule is, end to end, m: the rod its turning is read as. */
export const rodLength = (part: RagdollPart) => 2 * (part.halfHeight + part.radius)

/** Where its centre of mass and each part's centre stood, and how each part was turned, a frame
 *  before. */
export const thenOf = (ragdoll: Ragdoll) => ({
  centre: massCentre(ragdoll),
  parts: ragdoll.parts.map((part, k) => ({
    at: centreOf(ragdoll, k),
    turn: part.quaternion.clone(),
  })),
})

/** The whole body's angular momentum about its centre of mass over the frame since `then`, N·m·s,
 *  its parts weighed by `masses`: each a point moving as its centre moved, read halfway — the
 *  frame's own middle —, and a rod its capsule's length turning as its frame turned. */
export function turningOf(
  ragdoll: Ragdoll,
  masses: readonly number[],
  then: ReturnType<typeof thenOf>,
) {
  const centre = massCentre(ragdoll).add(then.centre).multiplyScalar(0.5),
    sum = new Vector3()
  ragdoll.asset.parts.forEach((part, k) => {
    const [at, turn, was] = [centreOf(ragdoll, k), ragdoll.parts[k].quaternion, then.parts[k]]
    const m = masses[k]
    const moving = minus(at, was.at).multiplyScalar(1 / STEP)
    const middle = at.clone().add(was.at).multiplyScalar(0.5)
    sum.add(minus(middle, centre).cross(moving).multiplyScalar(m))
    const turned = turn.clone().multiply(was.turn.clone().invert())
    const spin = rotationOf(turned).multiplyScalar(1 / STEP)
    const rod = lineOf(ragdoll, k)
    const [length, along] = [rodLength(part), rod.dot(spin)]
    const across = spin.clone().addScaledVector(rod, -along)
    sum.addScaledVector(across, m * ((length * length) / 12 + (part.radius * part.radius) / 4))
    sum.addScaledVector(rod, (m * along * part.radius * part.radius) / 2)
  })
  return sum
}
