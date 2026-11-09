import test from 'node:test'
import assert from 'node:assert/strict'
import { localOf, ragdollWorld } from './ragdoll.fixture.ts'

test('dispose frees every body of a ragdoll and gives its bones back to the animation', async () => {
  const world = await ragdollWorld({ bodies: 16 })
  world.run(1)
  const ground = world.bodies.count.bodies
  const { ragdoll, model } = world.place()
  world.run(2)
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.equal(world.bodies.count.bodies, ground + ragdoll.parts.length, 'a body a part')
  ragdoll.fall()
  world.run(60)
  ragdoll.dispose()
  world.run(2)
  assert.equal(world.bodies.count.bodies, ground, 'every part let go of')
  assert.equal(world.jolt.active(), 0, 'nothing of it simulates')
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
  // Its slots serve again: 16 bodies hold the ground and one ragdoll at a time, never two.
  for (let i = 0; i < 2; i++) {
    const again = world.place(2 * i + 2, 0).ragdoll
    again.fall()
    world.run(60)
    assert.ok(again.parts[0].position.y < 0.95, 'a new ragdoll falls in the freed slots')
    again.dispose()
    world.run(1)
  }
  assert.equal(world.bodies.count.bodies, ground)
})
