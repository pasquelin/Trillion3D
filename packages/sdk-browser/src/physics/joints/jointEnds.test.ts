// A joint the physics module is asked to make (JOINT, `joints.cpp`) holds only the bodies it can
// (`bodyOf`): one whose end names a soft body, or the engine id of a body whose slot another took
// since — its generation moved on (`slotOf`) —, is not made, and the body it would hold moves as
// with none. The page writes neither; the module refuses them itself, written here straight to it.
// Run on the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { JointRecord } from '../../../../sdk-core/src/physics/joint/jointRecord.ts'
import {
  ASLEEP_BIT,
  BODY_INDEX,
  engineId,
  JOINT,
  MOTION,
  MOTOR,
  POSE_WORDS,
} from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { startModule, type Module } from '../module.fixture.ts'
import { body, id } from '../records.fixture.ts'
import { addBox, addSoft, BOX, CLOTH, softWorld } from '../soft/soft.fixture.ts'

/** The frame of a joint's end at its body's origin: `point, axis, normal`. */
const ORIGIN = [0, 0, 0, 0, 1, 0, 1, 0, 0]

/** A fixed joint, the first, between the bodies of engine ids `a` and `b` (`NO_INDEX`: the
 *  world). */
const fixed = (a: number, b: number): JointRecord => ({
  id: 0,
  kind: JOINT.fixed,
  a,
  b,
  frameA: ORIGIN,
  frameB: ORIGIN,
  limits: [0, 0, 0, 0],
  motor: { mode: MOTOR.off, target: 0, maxForce: 0, axis: 0 },
  breakForce: 0,
  breakTorque: 0,
  apart: false,
  extra: [],
})

/** Runs `writer`'s commands in `jolt`, then `steps` fixed steps: the pose of the body in `slot`
 *  after the last, `px, py, pz, qx, qy, qz, qw`. */
function stepped(jolt: Module, writer: CommandWriter, slot: number, steps: number) {
  jolt.step(writer.take(), 0)
  let pose: number[] = []
  for (let s = 0; s < steps; s++) {
    const count = jolt.step(null, PHYSICS_STEP)
    const words = jolt.poses(count)
    const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
    for (let r = 0; r < count; r++)
      if ((words[r * POSE_WORDS] & ~ASLEEP_BIT & BODY_INDEX) === slot)
        pose = Array.from(floats.subarray(r * POSE_WORDS + 1, r * POSE_WORDS + 8))
  }
  assert.equal(pose.length, 7, `slot ${slot} posed`)
  return pose
}

test('a joint whose end names a soft body is not made: the box it would hold falls as with none', async () => {
  /** A box 3 m up and a cloth hung 5 m aside, welded or not: where the box fell to. */
  const fall = async (welded: boolean) => {
    const jolt = await softWorld()
    addSoft(jolt, plane(1, 1, 4, 4), { type: 'cloth', pins: [0, 4] }, [5, 3, 0])
    addBox(jolt, 1, 3)
    const writer = new CommandWriter()
    if (welded) writer.joint(fixed(BOX, CLOTH))
    return stepped(jolt, writer, BOX & BODY_INDEX, 30)
  }
  const [welded, free] = [await fall(true), await fall(false)]
  assert.ok(free[1] < 2.5, `the box falls: ${free[1]}`)
  assert.deepEqual(welded, free)
})

test('a joint naming a body that left is not made on the body that took its slot since', async () => {
  /** A cube 3 m up in slot 1 at its second generation, welded to the world or not by the engine
   *  id of the first, gone: where the cube fell to. */
  const fall = async (welded: boolean) => {
    const jolt = await startModule()
    const writer = new CommandWriter()
    writer.gravity([0, -9.81, 0])
    writer.add({ ...body(id(1), MOTION.dynamic, 3, 0.5), mass: 1 })
    jolt.step(writer.take(), 0)
    writer.remove(1)
    writer.add({ ...body(engineId(1, 2), MOTION.dynamic, 3, 0.5), mass: 1 })
    if (welded) writer.joint(fixed(id(1), NO_INDEX))
    return stepped(jolt, writer, 1, 30)
  }
  const [welded, free] = [await fall(true), await fall(false)]
  assert.ok(free[1] < 2.5, `the cube falls: ${free[1]}`)
  assert.deepEqual(welded, free)
})
