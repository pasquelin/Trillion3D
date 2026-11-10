import test from 'node:test'
import assert from 'node:assert/strict'
import { localOf, ragdollWorld } from './ragdoll.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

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

// A clip writes the bones before the ragdoll's frame, every frame: a ragdoll at rest draws its
// bodies over it all the same (Unreal's physics blend runs after the animation), and its recovery
// starts from the pose last drawn (Unreal's `SnapshotPose`), not from the clip's.
test('under a playing clip a ragdoll at rest stays drawn, and its recovery starts from the pose drawn without a jump', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const bones = ragdoll.parts.map(({ bone }) => model.bone(bone)!)
  // A clip holding the T pose: each frame it writes every bone's place and turn again.
  const held = bones.map(localOf)
  const clip = () =>
    bones.forEach((node, k) => {
      const [x, y, z, qx, qy, qz, qw] = held[k]
      node.position.set(x, y, z)
      node.quaternion.set(qx, qy, qz, qw)
    })
  world.run(2, clip)
  ragdoll.fall()
  world.run(240, clip)
  const fallen = bones.map(localOf)
  const apart = (a: number[][], b: number[][]) =>
    maxOf(a.flatMap((pose, k) => pose.map((v, i) => Math.abs(v - b[k][i]))))
  assert.ok(apart(fallen, held) > 0.3, 'at rest, its bones are its bodies, not the clip')
  ragdoll.recover(0.5)
  world.run(1, clip)
  // One frame of half a second in, the eased weight of the fallen pose is above 0.99.
  const first = bones.map(localOf)
  assert.ok(apart(first, fallen) < 0.02 * apart(fallen, held), `${apart(first, fallen)}`)
  world.run(35, clip)
  assert.ok(apart(bones.map(localOf), held) < 1e-6, 'at the end, the clip')
})
