import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { fillRagdollHelper } from './ragdollHelper.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'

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
