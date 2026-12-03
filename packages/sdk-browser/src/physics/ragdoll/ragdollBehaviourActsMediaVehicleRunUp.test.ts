// The act in a vehicle (`ragdollActs.h` law 17) over a car's whole run-up, on the test humanoid
// seated in a car of the engine's own (`ragdollScenery.ts`). Two things are proved: the humanoid
// rides the run-up in its seat, its parts met in its seat as they move in it, never left behind
// by its seat at speed nor out through its seat back; and the car, whose driver lets go of the
// throttle once it has its full speed, reaches that speed and holds it up to its wall instead of
// going on accelerating. Lengths in metres, speeds in m/s read from the car's pose a frame to the
// next, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { FRONT, HUMANOID, STEP } from './ragdollBehaviour.fixture.ts'
import { frames, n, reader } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How long the car runs up for the ride, s: the run is read before the car meets its wall (row
 *  `ejected`'s car, 12 legs a second, its wall 40 legs before its front). */
const RUN_UP = 4
/** How long the car must be seen at its full speed, s. */
const HOLD = 1
/** The steps between the driver's choice and its reading: it reads a speed one step old, its
 *  throttle (`driveCar`: off at `speed >= most`, on under it) reaches the car on the next step,
 *  and the pose is read one step after that. The car goes on rising at its rate at its full
 *  speed for these steps, which is what its overshoot is made of. */
const DRIVER_LAG_STEPS = 3
/** The steps over which the rise is read, those which precede the frame of the full speed: the
 *  steps of the lag, the car's rate at its full speed being the one that makes the overshoot. */
const RISE_STEPS = DRIVER_LAG_STEPS
/** The steps of play over that lag: a speed read from two poses is the mean over a step, so it
 *  differs from the speed of the instant by half a step of the rise. */
const READ_STEPS = 0.5

/** The row `ejected`'s vehicle need: its car's `speed` (legs a second) and the `ahead` legs from
 *  its front to its wall at its staging. */
function carOf() {
  const row = ragdollBehaviour('ejected')
  const car = row.needs.find(
    (need): need is Extract<RagdollNeed, { kind: 'vehicle' }> => need.kind === 'vehicle',
  )
  assert.ok(car, 'its row drives a car')
  return { row, car }
}

/** Stages row `ejected`'s humanoid in its car, runs `seconds`, and gives the car's full speed
 *  (`car.speed` legs a second), the metres of its way to its wall (`car.ahead` legs), its speed
 *  at each frame, the metres it has run since its staging at each frame and the frame the humanoid
 *  is no longer seated at (-1 if it is throughout). */
async function runUp(seconds: number) {
  const { row, car } = carOf()
  const { world, ragdoll, object, id } = await staged(row)
  assert.ok(object, 'its scene holds its car')
  const run = reader(world, id, [object])
  const [speeds, travelled] = [[] as number[], [] as number[]]
  const start = run.poses[0].position.clone()
  let [left, was] = [-1, start.clone()]
  run.run(frames(seconds), (f) => {
    const pose = run.poses[0].position
    speeds.push(((pose.z - was.z) * FRONT[2]) / STEP)
    travelled.push((pose.z - start.z) * FRONT[2])
    was = pose.clone()
    if (left < 0 && !ragdoll.is('seated')) left = f
  })
  return {
    full: car.speed * HUMANOID.leg,
    wall: car.ahead * HUMANOID.leg,
    speeds,
    travelled,
    left,
  }
}

test('ride: seated in its car, it rides the whole run-up in its seat as the car reaches its full speed — seated throughout, never thrown out behind its seat back', async () => {
  const { full, speeds, left } = await runUp(RUN_UP)
  const top = Math.max(0, maxOf(speeds))
  assert.ok(top >= full, `the car reached ${n(top)} m/s, its full speed ${n(full)}`)
  assert.ok(left < 0, `seated throughout the run-up (no more at frame ${left})`)
})

test('ride: its car reaches its full speed and holds it up to its wall', async () => {
  // A car that sets off with its full speed only at its wall, its speed rising evenly, covers
  // its way in twice the time it takes at that speed all along: the run lasts that time. The
  // test requires the car to reach its wall within it; a longer wait before it sets off fails
  // there, with that message.
  const { car } = carOf()
  const { full, wall, speeds, travelled } = await runUp((2 * car.ahead) / car.speed)
  const reached = speeds.findIndex((speed) => speed >= full)
  const top = Math.max(0, maxOf(speeds))
  assert.ok(reached >= 0, `the car reached ${n(top)} m/s, its full speed ${n(full)}`)
  // The frames read are those before the wall: the one whose path reaches the wall may be the
  // strike, so the frames end a frame's path at its full speed short of the wall.
  const struck = travelled.findIndex((way) => way >= wall - full * STEP)
  const way = travelled[travelled.length - 1] ?? 0
  assert.ok(
    struck >= 0,
    `the run ended before its car reached its wall: ${n(way)} m travelled, wall at ${n(wall)} m`,
  )
  const end = struck
  assert.ok(
    end - reached >= frames(HOLD),
    `its full speed came at frame ${reached}, its wall at frame ${end}, ${HOLD} s of hold wanted`,
  )
  // What the car may stray from its full speed by: the lag of its driver, in the steps of the
  // car's own greatest rise in a frame over the frames which precede its full speed, plus the
  // read's half step. The same margin holds under the full speed: the driver, over its full
  // speed, lifts the throttle and does not brake (`driveCar` brakes under half its speed once
  // it has it), so the car only coasts, which slows it by less in a step than the throttle
  // speeds it up.
  const from = Math.max(1, reached - RISE_STEPS + 1)
  const rises = speeds.slice(from, reached + 1).map((speed, i) => speed - speeds[from + i - 1])
  const rise = Math.max(0, maxOf(rises))
  const margin = (DRIVER_LAG_STEPS + READ_STEPS) * rise
  const held = speeds.slice(0, end)
  const most = Math.max(0, maxOf(held))
  assert.ok(most <= full + margin, `the car went to ${n(most)} m/s, past ${n(full)} + ${n(margin)}`)
  const least = minOf(held.slice(reached))
  assert.ok(
    least >= full - margin,
    `the car fell to ${n(least)} m/s, under its full speed ${n(full)} - ${n(margin)}`,
  )
})
