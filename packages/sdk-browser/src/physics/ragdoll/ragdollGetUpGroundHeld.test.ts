// A get-up by its clip held still at its end, through the page (`ragdollGetUp.ts`,
// `ragdollMade.ts`, `RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`): its targets still, its page sends
// none and its ground is read no more — no cast while what bears it stays —; what bears its hands
// taken away, it comes down onto what is left, set on it. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { assertSetOn, bearingDepth, capsulesOf, castsOf, mm } from './ragdollGetUpGround.fixture.ts'
import { felledOn, FLOOR, MAT, MAT_TOP, SECONDS } from './ragdollGetUpGroundRise.fixture.ts'

/** How long its clip holds its last pose, s: longer than the frames this test runs it still. */
const HOLD = 1
/** Frames run past the end of its clip's motion — its blend done long before — before it is read
 *  still: the step that reaches its last targets and the one that stops its parts there, and
 *  more. */
const SETTLED = 5
/** Frames its casts are counted over, held still; frames it is given to come down. */
const HELD = 10
const FALLS = 30

test('rising by a clip that holds its last pose still, on a mat’s raised top: held still, its ground is read no more — no cast —; the mat taken from under its hands, it comes down onto the floor and is set on it', async () => {
  const { world, ragdoll, clips, mat } = await felledOn(true, HOLD)
  assert.equal(ragdoll.mode, 'animated', 'at rest after its fall, it rose by its clip')
  world.run(Math.round(SECONDS / STEP) + SETTLED, clips)
  assertSetOn(bearingDepth(capsulesOf(ragdoll), [MAT_TOP]), "mat's raised top")
  const casts = castsOf(world)
  const before = casts()
  world.run(HELD, clips)
  assert.equal(casts() - before, 0, `its clip held still, over ${HELD} frames: casts`)
  const stood = ragdoll.parts[0].position.y
  mat!.removeFromParent()
  world.run(FALLS, clips)
  assert.equal(ragdoll.mode, 'animated', 'its clip holds it still, set on its ground')
  const down = stood - ragdoll.parts[0].position.y
  assert.ok(
    down > MAT.size[1] / 2,
    `the mat taken from under it, it came down ${mm(down)} mm: the mat is ${mm(MAT.size[1])} mm thick`,
  )
  assertSetOn(bearingDepth(capsulesOf(ragdoll), [FLOOR]), 'floor')
})
