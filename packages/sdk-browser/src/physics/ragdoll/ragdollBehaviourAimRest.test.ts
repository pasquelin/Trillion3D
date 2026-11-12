// Nothing left to pose (`ragdollTargets.cpp` setTarget and setWeapon, `ragdollReflexes.cpp`
// reflexesAtRest): a body let go of its aim, released from a reach, or handed a weapon it aims
// nowhere sleeps standing, its reflexes and its drive run no more. Realism and cost: a character
// that once aimed, grabbed or drew a weapon stands still at no cost, as one that never did — in a
// shooter, every one of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, HUMANOID } from './ragdollBehaviour.fixture.ts'
import { rankOf, tuned, wayTo } from './ragdollBehaviourBody.fixture.ts'
import {
  aimBody,
  armed,
  FAR,
  PISTOL,
  restCost,
  type AimBody,
} from './ragdollBehaviourAim.fixture.ts'

/** Frames it aims or reaches before it is let go. */
const ASKED = 90

/** Asserts `body`, `what` was done to it, fell asleep and ran neither its reflexes nor its drive
 *  asleep. */
function restsFree(body: AimBody, what: string) {
  const cost = restCost(body)
  assert.ok(cost.slept, `${what}, it never slept`)
  assert.equal(
    cost.reflexes,
    0,
    `${what}, asleep its reflexes ran ${cost.reflexes} steps of ${cost.watched}`,
  )
  assert.equal(
    cost.drives,
    0,
    `${what}, asleep its drive ran ${cost.drives} steps of ${cost.watched}`,
  )
}

test('aimed straight ahead 1.5 s, then let go (aim(null)): asleep, its reflexes and its drive run no more', async () => {
  const body = await aimBody()
  const { ragdoll, run } = body
  const eye = centreOf(ragdoll, rankOf(ragdoll, 'head'))
  ragdoll.aim(eye.add(wayTo(0, 0).multiplyScalar(FAR)), 1)
  run.run(ASKED)
  ragdoll.aim(null)
  restsFree(body, 'let go of its aim')
})

test('reaching 1.5 s for a point out of its reach (grab.reach arms + 0.3 m), then released: asleep, its reflexes and its drive run no more', async () => {
  const body = await aimBody()
  const { ragdoll, run } = body
  const far = tuned('grab.reach') * HUMANOID.arm + 0.3
  ragdoll.grab(new Vector3(0.18, 1.55, -far), { hands: 1 })
  run.run(ASKED)
  ragdoll.release()
  restsFree(body, 'released')
})

test('a pistol in its right hand, aimed nowhere: asleep, its reflexes and its drive run no more', async () => {
  const body = await aimBody()
  armed(body, 1, PISTOL)
  restsFree(body, 'handed a pistol')
})
