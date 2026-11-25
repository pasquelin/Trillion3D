// A dodge (`ragdollActs.h` law 5) lasting as long as one may, its stumble steadied while the act
// runs on: then its capture point is read on the feet it stands on as any body's (`Acts::stepped`),
// not against their ends as on the feet it was thrown off. At its own speed, its step catches the
// throw — no second step —, and a shove its way is caught a reaction after it, not at once as the
// catch of its own throw. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { WAYS, type World } from './ragdollBehaviour.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, dodging, reactedTo, shovedStep } from './ragdollBehaviourActsDodge.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How long into its dodge it is shoved its way, s: its stumble steadied by some 1.8 s — its
 *  foot down by 0.5 s, its far foot closed beside it by 0.9 s, its centre slower than
 *  `balance.steadySpeed` 0.3 s on and steady `balance.steadyTime` (0.5 s) after —, its act
 *  (`dodge.time` at its most, 3 s) running on past a reaction after the shove. */
const SHOVED = 2.5

/** `ragdoll` asked to dodge and run `SHOVED` into it, then shoved its way (`shovedStep`): each
 *  catch its stumble began with before that (`stumbling` rising, steadied before another),
 *  whether it still stumbled as shoved, and the frames its first step waited. */
function shovedOnceSteadied(world: World, ragdoll: Ragdoll) {
  ragdoll.act('dodge', { toward: ASIDE })
  let [catches, stumbling] = [0, false]
  for (let f = 0; f < frames(SHOVED); f++) {
    world.run(1)
    if (ragdoll.is('stumbling') && !stumbling) catches++
    stumbling = ragdoll.is('stumbling')
  }
  return { catches, stumbling, stepped: shovedStep(world, ragdoll, WAYS.right) }
}

test('a dodge at its longest takes one step, and a shove its way once it steadied waits a reaction', async () => {
  const time = RAGDOLL_TUNING.dodge.time.maximum
  const reaction = RAGDOLL_TUNING.body.reaction.default
  const { world, ragdoll } = await dodging({ dodge: { time } })
  const { catches, stumbling, stepped } = shovedOnceSteadied(world, ragdoll)
  const told =
    `${catches} catches before the shove, stumbling as shoved: ${stumbling}; its first step ` +
    `${stepped} frames after the shove, ${frames(reaction)} a reaction`
  assert.ok(catches === 1, `its step caught its throw, no second one: ${told}`)
  assert.ok(!stumbling, `its stumble steadied while the act ran on: ${told}`)
  assert.ok(reactedTo(stepped), `its first step left a reaction after the shove: ${told}`)
})
