// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, is never set on, at the
// module's own level: a shelf standing out of the side of a wall it is carried into, over its hand
// — a body of its own, its underside within the forearm's own height over the forearm's top. The
// wall's top lies beyond the reach of the sweep onto a side's top; under the shelf, the arm has
// room: it stays where it stands. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRagdollPose } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import {
  alongArm,
  armTop,
  boxAt,
  GAP,
  laidArm,
  setOnGround,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import { mm, SINK } from './ragdollGetUpGround.fixture.ts'

/** The wall the arm is carried into, m: the Wall test's (`ragdollGetUpGroundWall.test.ts`), 40 cm
 *  square, half a metre tall — its top far over the reach of the forearm's sweep onto a side's
 *  top, whose capsule starts 18.5 cm up, a centimetre and the forearm's own height (8 cm) over its
 *  top (9.5 cm). */
const WALL = [0.4, 0.5, 0.4] as const
/** The shelf standing out of the wall's side over the arm, m: how far out — a shelf's depth, over
 *  the forearm's far part, over none of its upper arm as it is laid —, how thick, and how far its
 *  underside lies over the arm's top (`armTop`, its upper arm's, 10.5 cm up): 2 cm over the
 *  forearm's top, under its own height. Its top 14.5 cm up, between where the sweep onto a side's
 *  top starts and ends (18.5 cm, 10.5 cm): that sweep comes down on it. */
const SHELF = { out: 0.2, thick: 0.03, clear: 0.01 } as const
/** How far the arm is carried along its length, m, and over how long, s: as into the Wall test's
 *  wall, its hand's end, `GAP` short of the wall, goes 27 cm into it. */
const CARRIED = 0.3
const OVER = 0.5

/** The arm of `laidArm`, a wall `GAP` past its hand's end and the shelf (`SHELF`) out of the
 *  wall's side over its hand — each static, a body of its own —, set on its ground and carried
 *  along its length into the wall: whether its bodies were written, how far, m, its root stood at
 *  most over where its targets held it, and how deep, at most, any part of it went into the shelf
 *  (`watchArm`). */
async function intoWallUnderShelf() {
  const { world, ragdoll, arm, pose } = await laidArm()
  const { hand, way } = alongArm(ragdoll)
  const face = hand.centre.clone().addScaledVector(way, hand.halfHeight + hand.radius + GAP)
  const wall = face.clone().addScaledVector(way, WALL[0] / 2)
  boxAt(world, WALL, [wall.x, WALL[1] / 2, wall.z], 'wall')
  const { out, thick, clear } = SHELF
  const middle = face.clone().addScaledVector(way, -out / 2)
  const at = [middle.x, armTop(ragdoll) + clear + thick / 2, middle.z]
  const shelf = boxAt(world, [out, thick, WALL[2]], at, 'shelf')
  setOnGround(world, arm)
  const targets = pose.slice()
  const frames = Math.round(OVER / STEP)
  return watchArm(world, ragdoll, targets, [shelf.surface], frames, (f) => {
    const by = way.clone().multiplyScalar((CARRIED * f) / frames)
    for (let o = 0; o < pose.length; o += PART_POSE_WORDS) {
      targets[o] = pose[o] + by.x
      targets[o + 2] = pose[o + 2] + by.z
    }
    writeRagdollPose(world.writer, arm.id, 1, targets)
  })
}

test('carried along the ground into the side of a wall under a shelf over its hand — its underside within the forearm’s own height over the forearm’s top, a body of its own —, the arm is never raised onto the shelf: it stays where the wall leaves it, under the shelf, at every frame', async () => {
  const { written, most, deepest } = await intoWallUnderShelf()
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most < SINK,
    `carried into the wall under the shelf, it rose ${mm(most)} mm toward the shelf's top`,
  )
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the shelf`)
})
