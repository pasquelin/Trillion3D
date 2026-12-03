// A grab at rest, and one refused (`ragdollReflexes.cpp` reflexesAtRest, `ragdollTargets.cpp`
// poseTargets, grabMoves and grabOf): hanging still by a hand, or stretched toward a point out of
// its reach — of the world, or on a body asleep —, a body asleep runs neither its reflexes nor its
// drive; a hand asked to grip its own arm takes no grab. Realism: nothing moves a body hanging
// still, or reaching as far as it goes for what lies still; a hand cannot close on its own arm.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAGDOLL_HAND,
  RAGDOLL_STATUS as S,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  block,
  HUMANOID,
  personJoints,
  pointOf,
  target,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import { REST_WITHIN, restCost } from './ragdollBehaviourAim.fixture.ts'
import { at, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { GRIP_BAR, underBar } from './ragdollGrip.fixture.ts'

/** Frames it reaches; frames it is watched. */
const REACH = 60
const WATCHED = 60

/** A hand on each forearm (`withHands`), tuned for its arm to its hand's 0.18 m tip. */
const HANDED = {
  asset: (a: RagdollAsset) => withHands(personJoints(a)),
  measures: { ...HUMANOID, arm: HUMANOID.arm + 0.18 },
}
/** The humanoid standing (`standingBody`), with a hand on each forearm when `handed`. */
const standing = (handed = false) => standingBody(handed ? HANDED : {})

// Its swing damped so it stills within the test: hanging still, nothing is left to drive.
test('hanging still by its right hand from a bar: asleep, its reflexes and its drive run no more', async () => {
  const { world, ragdoll, run } = await underBar()
  ragdoll.grab(GRIP_BAR, { hands: 1 })
  run.run(REACH)
  assert.ok(run.has(S.gripping), 'it never gripped the bar')
  ragdoll.damping = { linear: 4, angular: 4 }
  world.scene.remove(world.ground)
  world.touch()
  const cost = restCost({ world, ragdoll, run })
  assert.ok(cost.slept, `hanging, it never slept within ${REST_WITHIN} s`)
  assert.ok(run.has(S.gripping), `it let go at ${at(run.fell.get(S.gripping))}`)
  assert.equal(cost.reflexes, 0, 'asleep, its reflexes ran')
  assert.equal(cost.drives, 0, 'asleep, its drive was applied')
})

// A point on a body asleep stands still as one of the world does: reaching as far as it goes, the
// body rests; that body woken, the arm follows it again.
test('stretched toward a point out of its reach on a box asleep: asleep, its reflexes run no more; the box woken, they run', async () => {
  const { world, ragdoll, run } = await standing()
  const far = tuned('grab.reach') * HUMANOID.arm + 0.3
  block(world, [0.4, 1, 0.4], [0.18, 0.5, -far])
  const box = block(world, [0.2, 0.2, 0.2], [0.18, 1.1, -far], 2)
  run.run(1)
  ragdoll.grab(new Vector3(0.18, 1.2, -far), { object: box, hands: 1 })
  const cost = restCost({ world, ragdoll, run })
  assert.ok(cost.slept, `reaching, it never slept within ${REST_WITHIN} s`)
  assert.equal(cost.reflexes, 0, 'asleep, its reflexes ran')
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  const before = visits()
  world.writer.velocity(box.physics!._index, [0, 1, 0])
  run.run(10)
  assert.ok(visits() > before, 'the box woken, its reflexes never ran')
})

test('stretched toward a point out of its reach (grab.reach arms + 0.3 m): asleep, its reflexes run no more', async () => {
  const { world, ragdoll, run } = await standing()
  const far = tuned('grab.reach') * HUMANOID.arm + 0.3
  ragdoll.grab(new Vector3(0.18, 1.55, -far), { hands: 1 })
  const cost = restCost({ world, ragdoll, run })
  assert.ok(cost.slept, `reaching, it never slept within ${REST_WITHIN} s`)
  assert.ok(!run.rose.has(S.gripping), `it gripped at ${at(run.rose.get(S.gripping))}`)
  assert.equal(cost.reflexes, 0, 'asleep, its reflexes ran')
})

// A hand cannot close on its own arm: with no hand its forearm is the arm's end; with one, its
// forearm and upper arm hang behind it, the wrist beside the point asked.
test('its right hand asked to grip its own forearm or upper arm, with a hand and without: no grab is taken', async () => {
  for (const handed of [false, true])
    for (const role of ['lowerArm', 'upperArm'] as const) {
      const { world, ragdoll, id, run } = await standing(handed)
      const k = rankOf(ragdoll, role, 1)
      const point = pointOf(ragdoll, k, [0.23, 0, 0])
      const hands = RAGDOLL_HAND.right | RAGDOLL_HAND.on
      target(world, id, 'grab', hands, point.toArray(), { body: ragdoll.parts[k]._engine })
      run.run(WATCHED)
      const told = `${handed ? 'with' : 'without'} a hand, its ${role}`
      assert.ok(!run.rose.has(S.gripping), `${told} gripped at ${at(run.rose.get(S.gripping))}`)
    }
})
