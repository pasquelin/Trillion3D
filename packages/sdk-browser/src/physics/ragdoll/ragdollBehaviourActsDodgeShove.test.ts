// A dodge (`ragdollActs.h` law 5) its soles bear, and a shove from its front while it lasts: the
// catch that shove asks — its capture point past the back of its soles, not along its way past
// their ends — is none its throw asks (`ragdollBalance.cpp` reactedFor), and its first step leaves
// a reaction after the shove, as any shoved body's does: not at once, as for the catch of its own
// throw, known since the dodge was asked. Lengths in metres, a frame one fixed step; its front
// -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { STEP, WAYS } from './ragdollBehaviour.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, BORNE, dodging, shovedStep } from './ragdollBehaviourActsDodge.fixture.ts'

/** How long into its dodge it is shoved, s: past its push (`dodge.push`, 0.18 s), its capture
 *  point come to rest some 0.07 m its way, within its soles, its act's 0.7 s running on. */
const SHOVED = 0.3

test('shoved from its front while it dodges, it steps a reaction after the shove', async () => {
  const { world, ragdoll } = await dodging({ dodge: { speed: BORNE } })
  const reaction = RAGDOLL_TUNING.body.reaction.default
  ragdoll.act('dodge', { toward: ASIDE })
  world.run(frames(SHOVED))
  const calm = !ragdoll.is('stumbling')
  // Its capture point past the back of its soles at once (`shovedStep`), its first step waits its
  // reaction from the shove: within the frame and a half short of it a shove's first step is held
  // to (`ragdollBehaviourReaction.test.ts`), as the frames of its count add up.
  const stepped = shovedStep(world, ragdoll, WAYS.back)
  const told = `its first step ${stepped} frames after the shove, ${frames(reaction)} a reaction`
  assert.ok(calm, `it stood on its soles as it was shoved: ${told}`)
  const waited = stepped >= 0 && stepped * STEP >= reaction - 1.5 * STEP
  assert.ok(waited, `its first step left a reaction after the shove: ${told}`)
})
