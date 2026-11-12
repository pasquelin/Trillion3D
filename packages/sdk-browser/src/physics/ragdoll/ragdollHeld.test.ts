import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { reader } from './ragdollBehaviourBody.fixture.ts'
import { kneeling } from './ragdollBehaviourKneel.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

/** `point` in `part`'s frame as it stands. */
const inFrameOf = (part: RagdollPartControl, point: Vector3) =>
  point.clone().sub(part.position).applyQuaternion(new Quaternion().copy(part.quaternion).invert())

test('a crate cuffed to a forearm, apart from it, is carried by it as the body falls', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.reflexes = NO_REFLEXES
  const forearm = ragdoll.part('lowerArm', 1)
  world.run(1)
  // Inside the forearm's capsule: only `collide: false` lets the two rest so.
  const crate = new Mesh(box(0.1, 0.1, 0.1), new Material('meshStandard'))
  crate.position.copy(forearm.position).add(new Vector3(0.14, 0, 0))
  crate.physics = 'dynamic'
  world.scene.add(crate)
  world.wanted.add(joint.fixed(forearm, crate, { collide: false }))
  world.touch()
  const start = inFrameOf(forearm, crate.position)
  const from = forearm.position.clone()
  ragdoll.fall()
  // The crate's body read at each step: where it last stood.
  const run = reader(world, -1, [crate])
  run.run(90)
  assert.ok(forearm.position.distanceTo(from) > 0.3, 'it fell')
  const held = inFrameOf(forearm, run.poses[0].position)
  assert.ok(
    held.distanceTo(start) < 0.03,
    `the crate kept its place on the forearm: ${held.distanceTo(start)}`,
  )
})

// A person's knees (`shotBody`): the plain humanoid's joints each bend 45° at most, too little to
// kneel on. A pistol's bullet: a shove that throws the trunk past what a kneel holds before the
// knees land ends the kneel at once — a body knocked down falls, it does not kneel.
test("a shot that fells it, its knees reaction on, drops it to its knees first ('kneeled')", async () => {
  const { body } = await kneeling()
  // The frames its balance went and its knees landed (`'lostBalance'`, `'kneeled'`).
  const [lost, knelt] = [body.run.rose.get(S.lost), body.run.rose.get(S.kneeling)]
  assert.ok(knelt !== undefined, 'it kneeled')
  assert.ok(
    lost !== undefined && lost <= knelt,
    `its balance went at frame ${lost}, before its knees landed at frame ${knelt}`,
  )
})
