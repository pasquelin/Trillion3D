import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fillRagdollHelper } from './ragdollHelper.ts'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'

test('setPart remakes the ragdoll where it lies, the part changed, every body kept', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.fall()
  world.run(300)
  const lying = ragdoll.parts.map(({ position }) => [...position.elements])
  const bodies = world.bodies.count.bodies
  const head = ragdoll.part('head')
  ragdoll.setPart(head.index, { radius: 0.14, mass: 6 })
  assert.equal(ragdoll.asset.parts[head.index].radius, 0.14)
  assert.throws(() => ragdoll.setPart(head.index, { radius: 0 }), RangeError)
  world.run(2)
  assert.equal(world.bodies.count.bodies, bodies, 'made again, as many bodies')
  const moved = Math.max(
    ...ragdoll.parts.map(({ position }, k) => gap(position.elements, lying[k])),
  )
  assert.ok(moved < 0.1, `it stays where it lay (${moved.toFixed(3)} m)`)
})

test('the guides draw a capsule a part and a cone a joint, where the parts stand', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  const guides = Object.assign(new Group(), { update() {} })
  fillRagdollHelper(guides, ragdoll)
  assert.equal(guides.children.length, ragdoll.parts.length, 'a mark a part')
  const cones = guides.children.reduce((sum, mark) => sum + mark.children.length - 1, 0)
  assert.equal(cones, ragdoll.parts.length - 1, 'a cone a joint, on its parent')
  ragdoll.fall()
  world.run(120)
  guides.update()
  guides.children.forEach((mark, k) =>
    assert.deepEqual([...mark.position.elements], [...ragdoll.parts[k].position.elements]),
  )
})
