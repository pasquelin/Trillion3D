// A body thrown (`ragdollActs.h` law 15, `ragdollActsBodies.cpp` askGrabThrow): the thrower lets go
// once its drive gives the other no more along the throw — not at the first moment the other's
// momentum turns its way —, so a strong thrower's throw goes farther than a weak one's shove.
// Realism: a hip throw carries the other through the turn before it lets go. Lengths in metres, a
// frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { otherSeen } from './ragdollBehaviourBodies.fixture.ts'
import { n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { flatGap, seen } from './ragdollBehaviourStand.fixture.ts'

/** The least a weak thrower's shove moves the other's pelvis across the ground, m: seized and
 *  driven round, it goes a short step at least. */
const SHOVED = 0.2

/** How far across the ground the other's pelvis went from where it stood, thrown by a body as
 *  strong as `strength` — its row's own showing at full strength —, m. */
async function thrown(strength: number) {
  const { ragdoll } = await (strength === 1
    ? seen('grabAndThrow', {})
    : seen('grabAndThrow', {}, (body) => void (body.strength = strength)))
  const { ragdoll: other, frames: ends } = otherSeen(ragdoll)
  const k = rankOf(other, 'pelvis')
  return flatGap(ends[0][k], ends[1][k])
}

test('a thrower lets go once its drive gives the other no more: a strong thrower throws farther than a weak one', async () => {
  const [strong, weak] = [await thrown(1), await thrown(0.3)]
  const told = `thrown ${n(strong)} m by a strong thrower, ${n(weak)} m by a weak one`
  assert.ok(weak >= SHOVED, `seized and driven round, the weak one shoves it: ${told}`)
  assert.ok(strong > weak, `the strong one throws it farther: ${told}`)
})
