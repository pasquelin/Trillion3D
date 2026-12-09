// A joint's cones turn about the axes the contract names them by (`RagdollJoint`): `planeHalfCone`
// about the plane axis, `normalHalfCone` about the normal one (`ragdoll.cpp` jointOf, where Jolt's
// own names were swapped). Realism: an elbow or a knee is a hinge — a cone wide one way, none the
// other — and must bend the way its asset says, never sideways.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { elbowCones, elbowTurns } from './elbowCones.fixture.ts'
import { made } from './ragdollBehaviour.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'

/** The rate the forearm is pushed at each frame, rad/s, and for how many frames. */
const PUSH = 3
const FRAMES = 60

/**
 * The right forearm of a limp humanoid in no gravity, its elbow's cones `normal` and `plane`,
 * pushed `FRAMES` frames at `PUSH` rad/s about the world's `axis` — at rest its elbow's plane axis
 * is `y`, its normal axis `z`, its twist axis `x` —: its turn from its upper arm about each axis,
 * the most and at the end, radians.
 */
async function pushed(normal: number, plane: number, axis: readonly number[]) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 1, 0], { asset: elbowCones(normal, plane) })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const lower = ragdoll.part('lowerArm', 1)
  const most = { aboutPlane: 0, aboutNormal: 0 }
  for (let f = 0; f < FRAMES; f++) {
    world.writer.angularVelocity(
      lower._engine & BODY_INDEX,
      axis.map((v) => v * PUSH),
    )
    world.run(1)
    const now = elbowTurns(ragdoll)
    most.aboutPlane = Math.max(most.aboutPlane, Math.abs(now.aboutPlane))
    most.aboutNormal = Math.max(most.aboutNormal, Math.abs(now.aboutNormal))
  }
  return { most, end: elbowTurns(ragdoll) }
}

const fixed = (v: number) => v.toFixed(3)

/** The elbow's two axes: each turn's read, the world's axis it is pushed about at rest. */
const ABOUT = {
  plane: { read: 'aboutPlane', axis: [0, 1, 0] },
  normal: { read: 'aboutNormal', axis: [0, 0, 1] },
} as const

for (const [title, open, shut, cones] of [
  [
    'a cone of 1.2 rad about the plane axis and none about the normal: the elbow bends 1.2 rad one way, none the other',
    'plane',
    'normal',
    [0, 1.2],
  ],
  [
    'the reverse cone: 1.2 rad about the normal axis, none about the plane axis',
    'normal',
    'plane',
    [1.2, 0],
  ],
] as const)
  test(title, async () => {
    const [normal, plane] = cones
    const bend = await pushed(normal, plane, ABOUT[open].axis)
    const [most, end] = [bend.most[ABOUT[open].read], Math.abs(bend.end[ABOUT[open].read])]
    assert.ok(
      Math.abs(end - 1.2) < 0.08,
      `pushed about its ${open} axis, it reached 1.2 rad (${fixed(end)})`,
    )
    assert.ok(most < 1.28, `and stopped there (${fixed(most)} rad at most)`)
    const aside = (await pushed(normal, plane, ABOUT[shut].axis)).most[ABOUT[shut].read]
    assert.ok(
      aside < 0.05,
      `pushed about its ${shut} axis, it stayed within 0.05 rad (${fixed(aside)})`,
    )
  })
