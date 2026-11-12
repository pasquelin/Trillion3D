// A joint's cones turn about the axes the contract names them by (`RagdollJoint`): `planeHalfCone`
// about the plane axis, `normalHalfCone` about the normal one (`ragdoll.cpp` jointOf, where Jolt's
// own names were swapped). Realism: an elbow or a knee is a hinge — a cone wide one way, none the
// other — and must bend the way its asset says, never sideways.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made } from './ragdollBehaviour.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** The rate the forearm is pushed at each frame, rad/s, and for how many frames. */
const PUSH = 3
const FRAMES = 60

/** The humanoid with its right elbow's cones `normal` and `plane`. */
const elbow =
  (normal: number, plane: number) =>
  (asset: RagdollAsset): RagdollAsset => ({
    parts: asset.parts.map((part) =>
      part.role === 'lowerArm' && part.side === 1
        ? { ...part, joint: { ...part.joint, normalHalfCone: normal, planeHalfCone: plane } }
        : part,
    ),
  })

/**
 * The right forearm of a limp humanoid in no gravity, its elbow's cones `normal` and `plane`,
 * pushed `FRAMES` frames at `PUSH` rad/s about the world's `axis` — at rest its elbow's plane axis
 * is `y`, its normal axis `z`, its twist axis `x` —: its turn from its upper arm about each axis,
 * the most and at the end, radians.
 */
async function pushed(normal: number, plane: number, axis: readonly number[]) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 1, 0], { asset: elbow(normal, plane) })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const upper = ragdoll.part('upperArm', 1).index,
    lower = ragdoll.part('lowerArm', 1)
  const turns = () => {
    const relative = ragdoll.parts[upper].quaternion.clone().invert().multiply(lower.quaternion)
    const a = new Vector3(1, 0, 0).applyQuaternion(relative)
    return { aboutPlane: Math.atan2(-a.z, a.x), aboutNormal: Math.atan2(a.y, a.x) }
  }
  const most = { aboutPlane: 0, aboutNormal: 0 }
  for (let f = 0; f < FRAMES; f++) {
    world.writer.angularVelocity(
      lower._engine & BODY_INDEX,
      axis.map((v) => v * PUSH),
    )
    world.run(1)
    const now = turns()
    most.aboutPlane = Math.max(most.aboutPlane, Math.abs(now.aboutPlane))
    most.aboutNormal = Math.max(most.aboutNormal, Math.abs(now.aboutNormal))
  }
  return { most, end: turns() }
}

const fixed = (v: number) => v.toFixed(3)

test('a cone of 1.2 rad about the plane axis and none about the normal: the elbow bends 1.2 rad one way, none the other', async () => {
  const bend = await pushed(0, 1.2, [0, 1, 0])
  const [most, end] = [bend.most.aboutPlane, Math.abs(bend.end.aboutPlane)]
  assert.ok(
    Math.abs(end - 1.2) < 0.08,
    `pushed about its plane axis, it reached 1.2 rad (${fixed(end)})`,
  )
  assert.ok(most < 1.28, `and stopped there (${fixed(most)} rad at most)`)
  const side = await pushed(0, 1.2, [0, 0, 1])
  const aside = side.most.aboutNormal
  assert.ok(
    aside < 0.05,
    `pushed about its normal axis, it stayed within 0.05 rad (${fixed(aside)})`,
  )
})

test('the reverse cone: 1.2 rad about the normal axis, none about the plane axis', async () => {
  const bend = await pushed(1.2, 0, [0, 0, 1])
  const [most, end] = [bend.most.aboutNormal, Math.abs(bend.end.aboutNormal)]
  assert.ok(
    Math.abs(end - 1.2) < 0.08,
    `pushed about its normal axis, it reached 1.2 rad (${fixed(end)})`,
  )
  assert.ok(most < 1.28, `and stopped there (${fixed(most)} rad at most)`)
  const side = await pushed(1.2, 0, [0, 1, 0])
  const aside = side.most.aboutPlane
  assert.ok(
    aside < 0.05,
    `pushed about its plane axis, it stayed within 0.05 rad (${fixed(aside)})`,
  )
})
