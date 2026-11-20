import test from 'node:test'
import assert from 'node:assert/strict'
import { VEHICLE_SPECS } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import { listen } from '../../../../sdk-core/src/world/observed.ts'
import { UNAIDED, vehicleRig } from './vehicles.fixture.ts'

/** Per kind, the gear and the speed (m/s) ten seconds of full throttle reach at least: the car
 *  and the motorcycle into third, the 61 t hull into its fourth and last. */
const REACH = { car: [3, 25], motorcycle: [3, 25], tracked: [4, 12] } as const

for (const kind of ['car', 'motorcycle', 'tracked'] as const) {
  test(`${kind}: the suspension holds the body on its wheels, level and still`, async () => {
    const rig = await vehicleRig(kind)
    const rest = rig.at(rig.body)[1]
    rig.run(300)
    assert.ok(Math.abs(rig.at(rig.body)[1] - rest) < 0.01, `it stays: ${rig.at(rig.body)[1]}`)
    assert.ok(rig.tilt() < 0.02, `level: ${rig.tilt()}`)
    assert.equal(rig.vehicle.speed.toFixed(2), '0.00')
    // Its wheels were placed as they rest: the springs sag it back exactly there.
    assert.ok(Math.abs(rest - rig.body.position.y) < 0.005, `as placed: ${rest}`)
    const posed = rig.wheels.map((wheel, i) => wheel.position.y - rig.placed[i][1])
    assert.ok(
      posed.every((gap) => Math.abs(gap) < 0.005),
      `wheels as placed: ${posed}`,
    )
  })

  test(`${kind}: the throttle accelerates it through the gears`, async () => {
    const rig = await vehicleRig(kind)
    const speeds: number[] = []
    for (let s = 0; s < 10; s++) {
      rig.hold({ throttle: 1 }, 1)
      speeds.push(rig.vehicle.speed)
    }
    const [gear, speed] = REACH[kind]
    assert.ok(rig.vehicle.gear >= gear, `gear ${rig.vehicle.gear}`)
    assert.ok(rig.vehicle.speed > speed, `speed ${rig.vehicle.speed}`)
    assert.ok(
      speeds.every((v, i) => i < 2 || v > speeds[i - 2]),
      `ever faster: ${speeds}`,
    )
    assert.ok(rig.at(rig.body)[2] < -50, 'forward is −z')
    assert.notEqual(rig.wheels[0].quaternion.w, 1, 'its wheels turn')
  })

  test(`${kind}: the brake stops it, then backs it up`, async () => {
    const rig = await vehicleRig(kind)
    rig.hold({ throttle: 1 }, 6)
    const from = rig.vehicle.speed
    let seconds = 0
    while (rig.vehicle.speed > 0.5 && seconds < 20) {
      rig.hold({ brake: 1 }, 0.25)
      seconds += 0.25
    }
    assert.ok(from / seconds > 5, `over half a g: ${from} m/s in ${seconds} s`)
    rig.hold({ brake: 1 }, 2)
    assert.ok(rig.vehicle.speed < -0.5 && rig.vehicle.gear === -1, `reverse ${rig.vehicle.speed}`)
    rig.hold({ throttle: 1 }, 2)
    assert.ok(rig.vehicle.speed > -0.5, 'the throttle brakes the backing first')
  })

  for (const steer of [1, -1])
    test(`${kind}: steering ${steer > 0 ? 'right' : 'left'} turns it that way`, async () => {
      const rig = await vehicleRig(kind)
      rig.hold({ throttle: 1 }, 2)
      const yaw = rig.yaw(rig.body)
      rig.hold({ throttle: 1, steer }, 2)
      // Facing −z, a turn to the right is a clockwise one seen from above: a yaw that falls.
      const turned = rig.yaw(rig.body) - yaw
      assert.ok(-steer * turned > 0.3, `turned ${turned}`)
    })
}

test('car: full lock at speed does not roll it over, its anti-roll bars at their own stiffness', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 4)
  let worst = 0
  for (let s = 0; s < 180; s++) {
    rig.hold({ throttle: 1, steer: 1 }, 1 / 60)
    worst = Math.max(worst, rig.tilt())
  }
  assert.ok(worst < 0.1, `upright: ${worst}`)
  // Steady in a turn, a bar as stiff as its axle's springs holds each axle with its springs' roll
  // stiffness twice over (`k t²` against `k t² / 2`): a third of the roll, gravity's lever aside.
  const roll = async (antiRoll: number) => {
    const car = await vehicleRig('car', { antiRoll })
    car.hold({ throttle: 1 }, 3)
    car.hold({ throttle: 0.2, steer: 0.4 }, 2)
    return Math.abs(car.roll())
  }
  const [free, barred] = [await roll(0), await roll(1)]
  assert.ok(barred / free > 0.2 && barred / free < 0.4, `a third: ${barred} of ${free}`)
})

test('motorcycle: in a steady turn it leans as the turn asks, atan(v² / (r g))', async () => {
  // Steady at 0.15 of its throttle as the turn was set: its engine braking would take back most of
  // that, slowing it through the turn (`UNAIDED`).
  const rig = await vehicleRig('motorcycle', UNAIDED)
  rig.hold({ throttle: 1 }, 2)
  rig.turning({ throttle: 0.15, steer: 0.4 }, 2)
  const asked = rig.turning({ throttle: 0.15, steer: 0.4 }, 1)
  // The module's lean controller aims at the tyres' force, and its own righting impulse carries a share
  // of the turn: the lean falls short of the ideal by up to 30 %.
  assert.ok(asked > 0.4, `a real turn: ${asked}`)
  assert.ok(rig.tilt() > 0.7 * asked && rig.tilt() < 1.1 * asked, `lean ${rig.tilt()} of ${asked}`)
})

test('tracked: steered at a standstill, it turns on the spot', async () => {
  const rig = await vehicleRig('tracked')
  rig.hold({ steer: 1 }, 2)
  assert.ok(rig.yaw(rig.body) < -0.5, `pivoted ${rig.yaw(rig.body)}`)
  assert.ok(Math.hypot(rig.at(rig.body)[0], rig.at(rig.body)[2]) < 0.5, 'in place')
  // Parked as it pivots, it drives all the same: its engine is never held at idle.
  const idle = VEHICLE_SPECS.tracked.idleRPM
  assert.ok(rig.vehicle.rpm > 1.1 * idle, `pivoting at ${rig.vehicle.rpm} rpm, idle ${idle}`)
})

test('tracked: rolling free in gear, its engine brakes it', async () => {
  // A tank's turbine brakes its tracks through its gear, 0.1 of its peak torque at its redline
  // (`vehicleSpec.ts` ENGINE BRAKING): some 325 N·m at 2,150 rpm, 0.4 m/s² or so through second gear.
  // The module's tracked controller sets its engine's speed from its tracks in gear and damps it
  // only out of gear: the braking set on that damping never braked a tank in gear, which rolled
  // on as one with none. Each read a second let go, in gear, its pedal up.
  const lost = async (engineBraking: number) => {
    const rig = await vehicleRig('tracked', { engineBraking })
    rig.hold({ throttle: 1 }, 4)
    rig.hold({}, 0.2)
    const from = rig.vehicle.speed
    rig.hold({}, 1)
    assert.ok(rig.vehicle.gear >= 1, `in gear at ${rig.vehicle.speed} m/s: ${rig.vehicle.gear}`)
    return from - rig.vehicle.speed
  }
  const [braked, free] = [await lost(VEHICLE_SPECS.tracked.engineBraking), await lost(0)]
  assert.ok(braked > free + 0.2, `${braked} m/s lost braked, ${free} m/s unbraked`)
})

test('the handbrake holds the car on its rear wheels', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1, handbrake: true }, 2)
  const held = rig.vehicle.speed
  const free = await vehicleRig('car')
  free.hold({ throttle: 1 }, 2)
  assert.ok(held < free.vehicle.speed / 2, `held ${held}, free ${free.vehicle.speed}`)
})

test('a vehicle taken out gives its wheels back their pose, its body left without wheels', async () => {
  const rig = await vehicleRig('car')
  const placed = rig.placed[0]
  rig.hold({ throttle: 1 }, 1)
  assert.notDeepEqual(rig.wheels[0].position.toArray(), placed, 'posed by the simulation')
  rig.driven.delete(rig.vehicle)
  rig.run(60)
  assert.deepEqual(rig.wheels[0].position.toArray(), placed)
  assert.equal(rig.wheels[0].quaternion.z.toFixed(6), Math.sin(Math.PI / 4).toFixed(6))
  assert.equal(rig.vehicle.speed, 0)
  assert.ok(rig.at(rig.body)[1] < 0.3, 'the body fell onto the ground')
})

// A wheel's quaternion is written only when it changes, so a parked car re-stales nothing.
test('a parked car notifies no wheel; a driven one notifies its turning wheels', async () => {
  const rig = await vehicleRig('car')
  // Parked until it sleeps: its wheels' turn, crept by the solver, stops changing.
  let [steps, before] = [0, NaN]
  for (; steps < 60 * 60 && rig.wheels[0].quaternion.x !== before; steps++) {
    before = rig.wheels[0].quaternion.x
    rig.run(1)
  }
  assert.ok(steps < 60 * 60, 'it came to rest')
  let heard = 0
  for (const wheel of rig.wheels) listen(wheel.quaternion, () => heard++)
  rig.run(60)
  assert.equal(heard, 0, 'parked: the same turn, told to nobody')
  rig.hold({ throttle: 1 }, 1)
  assert.ok(heard > 0 && heard <= 4 * 60, `driven: each wheel told once a step at most, ${heard}`)
})
