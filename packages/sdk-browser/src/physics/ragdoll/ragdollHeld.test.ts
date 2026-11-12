import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { ASLEEP_BIT, BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { rankOf } from './ragdollBehaviourBody.fixture.ts'
import { CHEST_FRONT, FROM_FRONT } from './ragdollBehaviourKneel.fixture.ts'
import { after, fire, shotBody } from './ragdollBehaviourShot.fixture.ts'
import { heard, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** Runs `frames` frames of `world`, `mesh`'s body read at each step: where it last stood. */
function runWatching(world: World, mesh: Mesh, frames: number) {
  const at = new Vector3().copy(mesh.position)
  for (let f = 0; f < frames; f++) {
    world.frame()
    const count = world.step()
    const words = world.jolt.poses(count)
    const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
    for (let r = 0; r < count; r++)
      if ((words[r * POSE_WORDS] & ~ASLEEP_BIT & BODY_INDEX) === mesh.physics!._index)
        at.fromArray(floats, r * POSE_WORDS + 1)
    world.receive()
  }
  world.frame(0)
  return at
}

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
  const end = runWatching(world, crate, 90)
  assert.ok(forearm.position.distanceTo(from) > 0.3, 'it fell')
  const held = inFrameOf(forearm, end)
  assert.ok(
    held.distanceTo(start) < 0.03,
    `the crate kept its place on the forearm: ${held.distanceTo(start)}`,
  )
})

/** Seconds it is given to come down on its knees: `shot.kneesAfter`, `shot.kneelFold` and its
 *  landing at their defaults, with room. */
const KNEELED_BY = 2

// A person's knees (`shotBody`): the plain humanoid's joints each bend 45° at most, too little to
// kneel on. A pistol's bullet: a shove that throws the trunk past what a kneel holds before the
// knees land ends the kneel at once — a body knocked down falls, it does not kneel.
test("a shot that fells it, its knees reaction on, drops it to its knees first ('kneeled')", async () => {
  const body = await shotBody()
  const told = heard(body.ragdoll)
  fire(body, rankOf(body.ragdoll, 'chest'), CHEST_FRONT, FROM_FRONT, { knees: 1 })
  after(body, Math.round(KNEELED_BY / STEP))
  assert.ok(told.includes('kneeled'), told.join(', '))
  assert.ok(told.indexOf('lostBalance') <= told.indexOf('kneeled'), told.join(', '))
})
