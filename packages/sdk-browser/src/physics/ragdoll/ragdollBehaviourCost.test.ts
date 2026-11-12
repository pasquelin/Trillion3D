// Nothing for nothing: the new reflexes (teeter, over a wall, windmill) change no step where they
// have nothing to answer, and a resting body still runs no controller. Realism and cost: a body
// on flat ground pushed lightly moves the same with them on or off, at no cost at rest. (The
// plain active ragdoll's digest before this work: `ragdollReflexCost.test.ts` and
// `ragdollBehaviourDamping.test.ts`; no digest of a balancing one was recorded before it.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { FRONT, made } from './ragdollBehaviour.fixture.ts'
import { foldPoses, shove } from './ragdollReflexes.fixture.ts'

/** The digest of 300 steps of a balancing humanoid on flat ground, shoved 40 N·s (a step, then
 *  it stands), its new reflexes at `strength`. */
async function lightPush(strength: number) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  ragdoll.reflexes = { teeter: strength, overWall: strength, windmill: strength, getUp: 0 }
  ragdoll.mode = 'active'
  world.run(30)
  shove(ragdoll, FRONT, 40)
  let hash = 2166136261
  for (let f = 0; f < 300; f++) {
    world.run(1)
    hash = foldPoses([ragdoll], hash)
  }
  return hash.toString(16)
}

test('on flat ground, a light push: the new reflexes on or off, the same steps bit for bit', async () => {
  assert.equal(await lightPush(1), await lightPush(0))
})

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
