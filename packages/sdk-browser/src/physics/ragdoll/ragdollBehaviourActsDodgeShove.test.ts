// A dodge (`ragdollActs.h` law 5) its soles bear, and a shove while it lasts: from its front — its
// capture point past the back of its soles, not along its way past their ends —, or its way —
// past their ends by more than its throw alone carries it, which is to none of them —: the catch
// that shove asks is none its throw asks (`ragdollBalance.cpp` thrownRuns, reactedFor), and its
// first step leaves a reaction after the shove, as any shoved body's does: not at once, as for the
// catch of its own throw, known since the dodge was asked. Lengths in metres, a frame one fixed
// step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { WAYS } from './ragdollBehaviour.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import {
  ASIDE,
  BORNE,
  dodging,
  reactedTo,
  shovedStep,
} from './ragdollBehaviourActsDodge.fixture.ts'

/** How long into its dodge it is shoved, s: past its push (`dodge.push`, 0.18 s), its capture
 *  point come to rest some 0.07 m its way, within its soles, its act's 0.7 s running on. */
const SHOVED = 0.3

/** Dodging at a speed its soles bear, shoved `toward` a way `SHOVED` into its act: it stood on its
 *  soles as it was shoved, and its first step waits its reaction from the shove (`reactedTo`). */
async function shovedWhileDodging(toward: readonly [number, number, number]) {
  const { world, ragdoll } = await dodging({ dodge: { speed: BORNE } })
  const reaction = RAGDOLL_TUNING.body.reaction.default
  ragdoll.act('dodge', { toward: ASIDE })
  world.run(frames(SHOVED))
  const calm = !ragdoll.is('stumbling')
  const stepped = shovedStep(world, ragdoll, toward)
  const told = `its first step ${stepped} frames after the shove, ${frames(reaction)} a reaction`
  assert.ok(calm, `it stood on its soles as it was shoved: ${told}`)
  assert.ok(reactedTo(stepped), `its first step left a reaction after the shove: ${told}`)
}

test('shoved from its front while it dodges, it steps a reaction after the shove', async () => {
  await shovedWhileDodging(WAYS.back)
})

test('shoved its way while it dodges, it steps a reaction after the shove', async () => {
  await shovedWhileDodging(WAYS.right)
})
