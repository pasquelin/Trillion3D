// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, casts for its ground,
// at the module's own level, while each of its parts is asked wholly over where its body stood —
// its lowest point over that body's top —: nothing. A part rising so is clear of what it stood
// over, and of anything under it: it has no ground to read. The arm is made with a teleport reach
// (`tuning.body.teleport`) far over what it is raised: its poses are carried to by its muscles; a
// pose past that reach is put at once and reads its ground where it is put. On the committed
// module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lowestOf } from './ragdollBehaviour.fixture.ts'
import { armTop, groundedArm, HAND, raisePose, runOn } from './ragdollGetUpGroundArm.fixture.ts'
import { castsOf, mm, SINK } from './ragdollGetUpGround.fixture.ts'

/** How far past the arm's own height its targets are raised at each step, m: a centimetre. */
const PAST = 0.01
/** How many steps they are raised for. */
const RAISED = 10
/** The arm's teleport reach, in its legs: far over the 1.1 m it is raised in all, its leg a few
 *  centimetres. */
const TELEPORT = 50

test('set on its ground, its targets raised past the arm’s own height at each of ten steps, all within its teleport reach — each part asked wholly over where its body stood —: no cast, its bodies on its targets', async () => {
  const {
    world,
    ragdoll,
    arm,
    pose,
    bodies: laid,
  } = await groundedArm((body) => {
    body.tuning = { body: { teleport: TELEPORT } }
  })
  // The arm's height, from its lowest point to its top: past any of its parts' own.
  const rise = armTop(ragdoll) - Math.min(lowestOf(ragdoll, 0), lowestOf(ragdoll, HAND)) + PAST
  let bodies: Float32Array | null = laid
  const casts = castsOf(world)
  const before = casts()
  const targets = pose.slice()
  let off = 0
  for (let f = 1; f <= RAISED; f++) {
    raisePose(world, arm, targets, pose, rise * f)
    bodies = runOn(world, 1, bodies)
    off = Math.max(off, Math.abs(bodies![1] - targets[1]))
  }
  assert.ok(bodies, 'its bodies are written, set on its ground')
  assert.equal(
    casts() - before,
    0,
    `its targets raised ${mm(rise)} mm at each of ${RAISED} steps: casts`,
  )
  assert.ok(off < SINK, `its root stood ${mm(off)} mm off its target, raised by none`)
})
