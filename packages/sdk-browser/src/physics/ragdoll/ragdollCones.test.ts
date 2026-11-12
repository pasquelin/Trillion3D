// A joint's cones turn about the axes the contract names them by (`RagdollJoint`): `planeHalfCone`
// about its plane axis, `normalHalfCone` about its normal one — Jolt names each cone by the axis the
// twist axis leans toward, the other of the two (`ragdoll.cpp` jointOf). An elbow or a knee is a
// hinge — a cone wide one way, none the other — and bends the way its asset says, never sideways.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** The push at the wrist each frame, N·s — over a limp joint's friction —, and for how many
 *  frames. */
const PUSH = 0.1
const FRAMES = 90
/** Where the forearm is pushed: along it from its elbow, m (its wrist is at 0.25). */
const WRIST = 0.22
/** The elbow's axes in its upper arm's frame at rest (`ragdollModel.fixture.ts` POINTING): its
 *  twist axis is `x`, along the arm. */
const AXES = { plane: [0, 1, 0], normal: [0, 0, 1] } as const

/** The humanoid with its right elbow's cones `normal` and `plane`. */
const elbow = (asset: RagdollAsset, normal: number, plane: number): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'lowerArm' && part.side === 1
      ? { ...part, joint: { ...part.joint, normalHalfCone: normal, planeHalfCone: plane } }
      : part,
  ),
})

/**
 * The right forearm of a limp humanoid in no gravity, its elbow's cones `normal` and `plane`,
 * pushed at its wrist `FRAMES` frames to turn about its elbow's `about` axis: its turn from its
 * upper arm about each axis, the most and at the end, radians.
 */
async function pushed(normal: number, plane: number, about: keyof typeof AXES) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll, asset } = world.place()
  ragdoll.setAsset(elbow(asset, normal, plane))
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const upper = ragdoll.part('upperArm', 1),
    lower = ragdoll.part('lowerArm', 1)
  const turns = () => {
    const relative = upper.quaternion.clone().invert().multiply(lower.quaternion)
    const along = new Vector3(1, 0, 0).applyQuaternion(relative)
    return {
      plane: Math.abs(Math.atan2(-along.z, along.x)),
      normal: Math.abs(Math.atan2(along.y, along.x)),
    }
  }
  const most = { plane: 0, normal: 0 }
  for (let f = 0; f < FRAMES; f++) {
    const along = new Vector3(1, 0, 0).applyQuaternion(lower.quaternion)
    const wrist = along.clone().multiplyScalar(WRIST).add(lower.position)
    // A turn about an axis moves the wrist across that axis and the forearm.
    const way = new Vector3().fromArray(AXES[about]).applyQuaternion(upper.quaternion).cross(along)
    ragdoll.hit(wrist, way.multiplyScalar(PUSH))
    world.run(1)
    const now = turns()
    most.plane = Math.max(most.plane, now.plane)
    most.normal = Math.max(most.normal, now.normal)
  }
  return { most, end: turns() }
}

const fixed = (v: number) => v.toFixed(3)

for (const [bends, locked] of [
  ['plane', 'normal'],
  ['normal', 'plane'],
] as const)
  test(`a cone of 1.2 rad about the ${bends} axis and none about the ${locked} one: the elbow bends 1.2 rad about the first, none about the other`, async () => {
    const cones = bends === 'plane' ? ([0, 1.2] as const) : ([1.2, 0] as const)
    const bent = await pushed(cones[0], cones[1], bends)
    assert.ok(
      Math.abs(bent.end[bends] - 1.2) < 0.08,
      `pushed about its ${bends} axis, it reached 1.2 rad (${fixed(bent.end[bends])})`,
    )
    assert.ok(bent.most[bends] < 1.3, `and stopped there (${fixed(bent.most[bends])} rad at most)`)
    const aside = await pushed(cones[0], cones[1], locked)
    assert.ok(
      aside.most[locked] < 0.05,
      `pushed about its ${locked} axis, it stayed within 0.05 rad (${fixed(aside.most[locked])})`,
    )
  })
