// An 'active' arm alone held by its pose follower — its holds, no reflex —, its body kept off its
// model's targets by the ground they were let down into, farther than its `tuning.body.teleport`,
// then its model set down where the body lies, as a page snaps a model onto its body
// (`ragdoll.cpp` pose): no body is moved, and its targets stand there at once. Carried there over a
// step, the way from where the model stood would be a speed its holds follow, flinging the body
// that already lies there. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { STEP } from './ragdollBehaviour.fixture.ts'
import { laidArm, runOn } from './ragdollGetUpGroundArm.fixture.ts'
import { madeOf, mm } from './ragdollGetUpGround.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** How far its model may be carried by one pose before it is a model the page moved, m: 5 cm. */
const TELEPORT = 0.05
/** How far its model is let down into the ground, m, and how far a frame — under its teleport:
 *  a motion its holds follow —: they press its body on the ground some 10 cm over their targets. */
const SUNK = 0.1
const LOWERED = 0.01
/** Frames it rests — held, then pressed on the ground —, and frames it is watched once its model
 *  is set on it. */
const REST = 30
const WATCHED = 30
/** The fastest any part may move once its model is set on it, m/s — the way from where the model
 *  stood, followed over one step at the holds' 3 Hz, flings it at some 2 m/s —, and how far its
 *  root may come from where it lay, m. */
const FASTEST = 0.2
const STILL = 0.01

/** How far, m, each part's frame stands in `to` from where it stood in `from`, both bodies as the
 *  module wrote them (`bodiesOf`): the farthest, and the root's. */
function moved(from: Float32Array, to: Float32Array) {
  const off = (o: number) =>
    Math.hypot(to[o] - from[o], to[o + 1] - from[o + 1], to[o + 2] - from[o + 2])
  let farthest = 0
  for (let o = 0; o < from.length; o += PART_POSE_WORDS) farthest = Math.max(farthest, off(o))
  return { farthest, root: off(0) }
}

/** The arm of `laidArm`, its reflexes off and its teleport `TELEPORT`, made 'active' and held where
 *  it lies, its model then let down `SUNK` into the ground: its world, model, and bodies at rest
 *  pressed on the ground. */
async function pressed() {
  const { world, ragdoll, model } = await laidArm((r) => {
    r.reflexes = NO_REFLEXES
    r.tuning = { body: { teleport: TELEPORT / r.measures.leg } }
  })
  ragdoll.mode = 'active'
  let bodies = runOn(world, REST)
  for (let f = 0; f < Math.round(SUNK / LOWERED); f++) {
    model.position.y -= LOWERED
    bodies = runOn(world, 1, bodies)
  }
  return { world, model, bodies: runOn(world, REST, bodies)! }
}

test("an 'active' arm held by its holds alone, the ground keeping its body over its model's targets past its teleport, its model set down where the body lies: no part of it is flung, and it stays where it lay", async () => {
  const { world, model, bodies: lay } = await pressed()
  const targets = madeOf(world).pose.targets
  const over = lay[1] - targets[1]
  assert.ok(
    over > TELEPORT,
    `its body lies ${mm(over)} mm over its root's target, past its teleport`,
  )
  model.position.x += lay[0] - targets[0]
  model.position.y += over
  model.position.z += lay[2] - targets[2]
  let [last, fastest, drift] = [lay, 0, 0]
  for (let f = 0; f < WATCHED; f++) {
    const now = runOn(world, 1, last)!
    fastest = Math.max(fastest, moved(last, now).farthest / STEP)
    drift = Math.max(drift, moved(lay, now).root)
    last = now
  }
  assert.ok(fastest < FASTEST, `set on its body, a part of it moved at ${fastest.toFixed(2)} m/s`)
  assert.ok(drift < STILL, `set on its body, its root came ${mm(drift)} mm from where it lay`)
})
