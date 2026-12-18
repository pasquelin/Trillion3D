import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, until, type World } from './ragdollBehaviour.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

// The numbers ragdollBehaviourActsMediaTear.test.ts and ragdollBehaviourActsMediaTearLimbs.test.ts
// share: the time a torn body is left to rest, how near the ground a torn hand lies, and the
// blows and the flesh that tear it.
/** Seconds the body is left after the row's own to come to rest as it now is. */
export const AFTER = 2
/** How near the ground a hand torn off lies, m. */
export const DOWN = 0.1

/** A kick across its right shin and a blow across its open right hand from behind, N·s, and flesh
 *  far weaker than a person's, MPa: what its knee and its wrist do not stand. A blow across a limb
 *  pulls its joint by what drags the rest after it, a share of the blow, the struck part turning
 *  at its joint — some 3 N·s of a 15 N·s slap across a hand free at its wrist —: measured, 15 N·s
 *  across the hand and 45 across the shin tear nothing at 0.05 MPa, twice them tear at once. A
 *  kick across its head, N·s, sized so: its head, on no neck, hangs from its chest by a joint as
 *  thick as itself, 0.10 m, four times a shoulder's section; measured at 0.05 MPa, up to 200 N·s
 *  tear nothing, 250 to 377 its right arm off at the shoulder, its head left on, and 378 its head
 *  too, at the fourth step; twice the hardest that leaves its head on, 754, tears it off at the
 *  second step, and nothing else. */
export const KICK = 90
export const SLAP = 30
export const FLESH = 0.05
export const HEAD_KICK = 754

/** The humanoid staged as `breakable` shows it, flesh `FLESH`, balance reflex 1, its right hand
 *  torn off by a `SLAP` it stands through, then `AFTER` seconds: the world, the ragdoll and the
 *  torn hand. */
export async function slappedOff() {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  assert.ok(
    until(world, () => hand.torn, 1),
    'its right hand torn off',
  )
  world.run(frames(AFTER))
  assert.ok(ragdoll.is('standing'), 'it stands with a hand less')
  return { world, ragdoll, hand }
}

/** `ragdoll`'s right calf torn off in `world` by a `KICK` across its shin, its flesh `FLESH` the
 *  while — within a second —, then made to stand anything again (`tear.strength` 0) — its hands,
 *  holding on, hold what they did —: the calf. */
export function kickedOff(world: World, ragdoll: Ragdoll) {
  const calf = ragdoll.part('calf', 1)
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.hit(centreOf(ragdoll, calf.index), { x: -KICK, y: 0, z: 0 }, calf)
  for (let f = 0; f < frames(1) && !calf.torn; f++) world.run(1)
  ragdoll.tuning = { tear: { strength: 0 } }
  assert.ok(calf.torn, 'its calf torn off')
  return calf
}
