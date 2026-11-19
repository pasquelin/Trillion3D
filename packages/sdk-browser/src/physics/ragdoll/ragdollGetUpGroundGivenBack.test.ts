// What an arm alone, laid along the ground as a hand lies and raised by its ground onto a board
// under its hand (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`), stands at once given back to the plain
// animation, at the module's own level (`ragdoll.cpp` drive, placeAll): its lift let go of, its
// bodies are put on its pose at once — read in a paused frame, as an editor pauses its world, where
// no step drives them — and stand there still at the next step; set on its ground again, it rises
// from its pose by what its ground asks then, none of its earlier lift kept. On the committed
// module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRagdollDrive } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { RAGDOLL_MODE } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { physicsRaycast } from '../raycast.ts'
import type { PhysicsSession } from '../session/session.ts'
import { lowestOf, type World } from './ragdollBehaviour.fixture.ts'
import {
  boxAt,
  HAND,
  laidArm,
  raisePose,
  runOn,
  setOnGround,
  topOf,
  underMiddle,
} from './ragdollGetUpGroundArm.fixture.ts'
import {
  assertSetOn,
  bearingDepth,
  capsuleIn,
  capsulesOf,
  mm,
  SINK,
} from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A board under the middle of the hand, m thick: its top 3.5 cm over the forearm's lowest point,
 *  1.5 cm up — what the arm rises by, set on its ground. */
const BOARD = 0.05
/** How far its pose is raised while it is plain animated, m: 2 cm, its forearm still 1.5 cm in the
 *  board — what it rises by set on its ground again, where from its first lift of 3.5 cm it would
 *  come down 2.7 mm in that step, as a body let go falls from rest. */
const RAISED = 0.02

/** The channel a ray asks a ragdoll's parts by: its bodies ignore the sight channel. */
const PARTS = { exact: true, channels: ['prop'] } as const

/** How far over the top of `ragdoll`'s forearm where the targets `targets` hold it its body's top
 *  stands, m: read by a ray cast straight down onto the middle of its line, as a page casts one
 *  (`physicsRaycast`) — the module writes none of the bodies of a ragdoll plain animated. */
async function forearmOver(world: World, ragdoll: Ragdoll, targets: Float32Array) {
  const session = {
    cast: async (query: Uint32Array) => world.jolt.cast(query),
    objectOf: world.bodies.slots.objectOf,
    partOf: world.bodies.slots.partOf,
    engineIdOf: () => -1,
    materialOf: () => -1,
  } as unknown as PhysicsSession
  const posed = capsuleIn(ragdoll, targets, HAND)
  const down = new Ray(new Vector3(posed.centre.x, 1, posed.centre.z), new Vector3(0, -1, 0))
  const hit = await physicsRaycast(session, down, PARTS, 2)
  assert.ok(hit?.part?.index === HAND, 'the ray cast down onto its forearm meets it')
  return hit.point.y - topOf(posed)
}

test('raised onto a board under its hand, then given back to the plain animation: its bodies are put on its pose at once, raised by none, and stand there still at the next step; set on its ground again, its pose raised meanwhile, it rises from that pose onto the board by what the board asks of it then — none of its first lift kept', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const { size, at } = underMiddle(ragdoll, pose, HAND, BOARD)
  const board = boxAt(world, size, at, 'board').surface
  // How far the board asks the arm to rise from its pose raised `by`, m.
  const asks = (by: number) => BOARD - lowestOf(ragdoll, HAND) - by
  setOnGround(world, arm)
  const risen = runOn(world, 10)
  assert.ok(risen, 'its bodies are written, set on its ground')
  const rose = risen[1] - pose[1]
  assert.ok(
    Math.abs(rose - asks(0)) < SINK,
    `set on its ground, it rose ${mm(rose)} mm: the board asks ${mm(asks(0))} mm`,
  )
  // Given back in a paused frame: what it was put to, no step has driven it from.
  writeRagdollDrive(world.writer, arm.id, RAGDOLL_MODE.animated, arm.drive)
  world.hold()
  const put = await forearmOver(world, ragdoll, pose)
  assert.ok(
    Math.abs(put) < SINK,
    `given back to the plain animation, its forearm was put ${mm(put)} mm over its pose`,
  )
  world.run(1)
  const next = await forearmOver(world, ragdoll, pose)
  assert.ok(
    Math.abs(next) < SINK && Math.abs(next - put) < SINK,
    `at the next step, its forearm stood ${mm(next)} mm over its pose: it moved ${mm(next - put)} mm`,
  )
  const targets = pose.slice()
  raisePose(world, arm, targets, pose, RAISED)
  setOnGround(world, arm)
  const again = runOn(world, 1)
  assert.ok(again, 'its bodies are written, set on its ground again')
  const rise = again[1] - targets[1]
  assert.ok(
    Math.abs(rise - asks(RAISED)) < SINK,
    `set on its ground again, it rose ${mm(rise)} mm from its pose: the board asks ${mm(asks(RAISED))} mm, its first lift was ${mm(rose)} mm`,
  )
  assertSetOn(bearingDepth(capsulesOf(ragdoll, again), [board]), 'board')
})
