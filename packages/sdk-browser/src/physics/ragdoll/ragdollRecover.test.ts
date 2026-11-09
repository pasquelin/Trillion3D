import test from 'node:test'
import assert from 'node:assert/strict'
import { localOf, ragdollWorld } from './ragdoll.fixture.ts'

test('recover blends the fallen pose back into the animation, which it is at the end exactly', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  world.run(2)
  const animated = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  ragdoll.fall()
  world.run(240)
  const fallen = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.notDeepEqual(fallen, animated, 'fallen, its bones are its bodies')
  ragdoll.recover(0.5)
  assert.equal(ragdoll.mode, 'animated')
  world.run(15)
  const midway = ragdoll.parts.map(({ bone }) => localOf(model.bone(bone)!))
  assert.notDeepEqual(midway, animated, 'a quarter of a second in, it is still on its way')
  assert.notDeepEqual(midway, fallen, 'and no longer where it lay')
  world.run(20)
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )
  assert.ok(!ragdoll.fallen, 'animated, it has not fallen')
})
