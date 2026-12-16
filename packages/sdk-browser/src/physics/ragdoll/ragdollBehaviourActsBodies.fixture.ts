import { otherSeen } from './ragdollBehaviourBodies.fixture.ts'
import { rankOf } from './ragdollBehaviourBody.fixture.ts'
import { flatGap, seen } from './ragdollBehaviourStand.fixture.ts'

/** The row `grabAndThrow` shown, its body as strong as `strength` — its row's own showing at full
 *  strength —: how far across the ground the other's pelvis went from where it stood, m, whether it
 *  has fallen, and whether the thrower stands. */
export async function thrown(strength: number) {
  const { ragdoll } = await (strength === 1
    ? seen('grabAndThrow', {})
    : seen('grabAndThrow', {}, (body) => void (body.strength = strength)))
  const { ragdoll: other, frames: ends } = otherSeen(ragdoll)
  const k = rankOf(other, 'pelvis')
  return {
    went: flatGap(ends[0][k], ends[1][k]),
    fallen: other.is('fallen'),
    standing: ragdoll.is('standing'),
  }
}
