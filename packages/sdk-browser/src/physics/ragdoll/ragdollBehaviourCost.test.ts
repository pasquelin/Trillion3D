// Nothing for nothing: a resting body runs no controller, every reflex on (that the new reflexes
// change no step where they have nothing to answer: `ragdollBehaviourStepCasts.test.ts`). Cost: at
// rest, nothing runs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made } from './ragdollBehaviour.fixture.ts'

test('every reflex on, at rest its controller runs not at all', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  ragdoll.mode = 'active'
  world.run(150)
  assert.ok(ragdoll.settled, 'at rest')
  const resting = visits()
  world.run(30)
  assert.equal(visits() - resting, 0, 'asleep and asked nothing, no reflex ran')
})
