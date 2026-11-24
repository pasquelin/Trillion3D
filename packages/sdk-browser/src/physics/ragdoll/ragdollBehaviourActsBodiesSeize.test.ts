// Seizing another body to throw it (`ragdollActs.h` law 15, `ragdollActsBodies.cpp` askGrabThrow):
// come within reach of the other's chest, a handle still out of its hand's reach — the belt, lower
// than the collar — is stepped in to (`walkOn`), and both hands close on the other within
// `grabThrow.seize`. Realism: a thrower steps in close to take the collar and the belt at once.
// Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How long it is watched seizing, s: its reaction and `grabThrow.seize` (1.5 s as made), past
 *  which it throws nothing and lets go. */
const SEIZING = 2

test('seizing another to throw it, a belt out of its reach is stepped in to: both hands close on the other within grabThrow.seize', async () => {
  const { world, ragdoll, about } = await staged(ragdollBehaviour('grabAndThrow'))
  assert.ok(about, 'its scene names the part it seizes')
  ragdoll.show('grabAndThrow', { object: about })
  let [left, right, both] = [false, false, false]
  for (let f = 0; f < frames(SEIZING) && !both; f++) {
    world.run(1)
    const [gripLeft, gripRight] = [ragdoll.is('gripLeft'), ragdoll.is('gripRight')]
    left ||= gripLeft
    right ||= gripRight
    both = gripLeft && gripRight
  }
  assert.ok(both, `both hands on it at once: its left ever closed ${left}, its right ${right}`)
})
