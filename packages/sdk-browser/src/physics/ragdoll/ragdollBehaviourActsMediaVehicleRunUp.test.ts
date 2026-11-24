// The act in a vehicle (`ragdollActs.h` law 17) over a car's whole run-up, measured on the test
// humanoid seated in a car of the engine's own (`ragdollScenery.ts`) driven at full throttle to
// its full speed, the run read before the car meets its wall: its parts met in its seat as they
// move in it, it rides the run-up in its seat — never left behind by its seat at speed, out
// through its seat back. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { FRONT, HUMANOID, STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n, reader } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How long the car runs up, s: it reaches its full speed some 2.8 s on and meets its wall some
 *  4.3 s on (row `ejected`'s car, 12 legs a second, its wall 40 legs before its front). */
const RUN_UP = 4

test('ride: seated in its car, it rides the whole run-up in its seat as the car reaches its full speed — seated throughout, never thrown out behind its seat back', async () => {
  const row = ragdollBehaviour('ejected')
  const car = row.needs.find(
    (need): need is Extract<RagdollNeed, { kind: 'vehicle' }> => need.kind === 'vehicle',
  )
  assert.ok(car, 'its row drives a car')
  const { world, ragdoll, object, id } = await staged(row)
  assert.ok(object, 'its scene holds its car')
  const run = reader(world, id, [object])
  let [left, top, was] = [-1, 0, run.poses[0].position.clone()]
  run.run(frames(RUN_UP), (f) => {
    const seat = run.poses[0].position
    top = Math.max(top, ((seat.z - was.z) * FRONT[2]) / STEP)
    was = seat.clone()
    if (left < 0 && !ragdoll.is('seated')) left = f
  })
  const full = car.speed * HUMANOID.leg
  assert.ok(top >= full, `the car reached ${n(top)} m/s, its full speed ${n(full)}`)
  assert.ok(left < 0, `seated throughout the run-up (no more at frame ${left})`)
})
