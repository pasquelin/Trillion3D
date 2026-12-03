// A get-up by its clip held still at its end, through the page (`ragdollGetUp.ts`,
// `ragdollMade.ts`, `RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`): its targets still, its page sends
// none and its ground is read no more — no cast while what bears it stays —; what bears its hands
// taken away, it comes down onto what is left, raised by what that asks; put back under them, it
// rises onto it again. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { block, STEP } from './ragdollBehaviour.fixture.ts'
import { castsOf, madeOf, mm, SINK } from './ragdollGetUpGround.fixture.ts'
import {
  assertOnFloor,
  assertRaised,
  felledOn,
  floorAsks,
  MAT,
  MAT_HEIGHT,
  SECONDS,
} from './ragdollGetUpGroundRise.fixture.ts'

/** How long its clip holds its last pose, s: longer than the frames this test runs it still. */
const HOLD = 1
/** Frames run past the end of its clip's motion — its blend done long before — before it is read
 *  still: the step that reaches its last targets and the one that stops its parts there, and
 *  more. */
const SETTLED = 5
/** Frames its casts are counted over, held still; frames it is given to come down; frames it is
 *  given to rise onto what is put back under it, which its next step reads. */
const HELD = 10
const FALLS = 30
const RISES = 5

/** Asserts that its pelvis moved `by` along up, m, as far as the mat is high (`MAT_HEIGHT`) —
 *  what the mat's raised top asks of its hands over what the floor beside it does —, within
 *  `SINK`: `what` told. */
function assertByMat(by: number, what: string) {
  assert.ok(
    Math.abs(by - MAT_HEIGHT) <= SINK,
    `${what}, its pelvis moved ${mm(by)} mm: the mat is ${mm(MAT_HEIGHT)} mm high`,
  )
}

test('rising by a clip that holds its last pose still, felled across a mat’s edge — its model on the floor its legs lie on —, its hands held under its own floor over the mat’s raised top: raised by the mat’s height over its model’s floor; held still, its ground is read no more — no cast —; the mat taken from under its hands, it comes down by its height onto the floor, raised by what the floor asks; the mat put back, it rises by its height onto it again', async () => {
  const { world, ragdoll, clips, mat } = await felledOn(true, { hold: HOLD })
  assert.equal(ragdoll.mode, 'animated', 'at rest after its fall, it rose by its clip')
  world.run(Math.round(SECONDS / STEP) + SETTLED, clips)
  // Its legs lie on the floor beside the mat (`MAT`), its lowest part: its model is set there.
  const plane = ragdoll.model.position.y
  assertOnFloor(plane)
  assertRaised(world, ragdoll, MAT_HEIGHT - plane, "the mat's raised top")
  const casts = castsOf(world)
  const before = casts()
  world.run(HELD, clips)
  assert.equal(casts() - before, 0, `its clip held still, over ${HELD} frames: casts`)
  const stood = ragdoll.parts[0].position.y
  mat!.removeFromParent()
  world.run(FALLS, clips)
  assert.equal(ragdoll.mode, 'animated', 'its clip holds it still, set on its ground')
  const down = ragdoll.parts[0].position.y
  assertByMat(stood - down, 'the mat taken from under it')
  assertRaised(world, ragdoll, floorAsks(ragdoll, madeOf(world).pose.targets, plane), 'the floor')
  // Put back where it lay, a body added under its hands — their capsules in it, its clip holding
  // them centimetres under its floor —: read again, it bears them.
  block(world, MAT.size, [mat!.position.x, mat!.position.y, mat!.position.z])
  world.run(RISES, clips)
  assert.equal(ragdoll.mode, 'animated', 'its clip holds it still, set on its ground')
  assertByMat(ragdoll.parts[0].position.y - down, 'the mat put back under it')
  assertRaised(world, ragdoll, MAT_HEIGHT - plane, "the mat's raised top put back")
})
