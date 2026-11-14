// A made vehicle's live fields set in place by VEHICLE_TUNE (`vehicleTune.cpp`), what its wheels
// tell after each step (`WHEEL_TYRE_AT`), a manual gearbox and a sphere cast: the module driven by
// the page's own words, a tune written by hand under the made vehicle's id.
// Needs the module built with `vehicleTune.cpp` (layout 33).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { vehicle, type VehicleOptions } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { writeVehicleTune } from '../../../../sdk-core/src/physics/vehicle/vehicleCommands.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_POSE_WORDS,
  WHEEL_TYRE_AT,
  WHEEL_TYRE_WORDS,
} from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { flatRig, placeVehicle, RELEASED, vehicleRig, type VehicleRig } from './vehicles.fixture.ts'

type Rig = Pick<VehicleRig, 'jolt'>

/** Each wheel's tyre after the last step, of the first vehicle the module wrote. */
function tyres({ jolt }: Rig) {
  const words = jolt.vehicles()
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const count = words[1],
    first = VEHICLE_STATE_WORDS + count * WHEEL_POSE_WORDS
  return Array.from({ length: count }, (_, i) => {
    const at = first + i * WHEEL_TYRE_WORDS
    const read = (field: keyof typeof WHEEL_TYRE_AT) => floats[at + WHEEL_TYRE_AT[field]]
    return {
      onGround: read('onGround') === 1,
      compression: read('compression'),
      longitudinalSlip: read('longitudinalSlip'),
      angularVelocity: read('angularVelocity'),
      contactY: floats[at + WHEEL_TYRE_AT.contactPoint + 1],
      contactBody: words[at + WHEEL_TYRE_AT.contactBody],
    }
  })
}

/** Tunes the rig's vehicle in place to its kind's machine with `options` over it. */
function tune(rig: VehicleRig, options: Partial<VehicleOptions>) {
  const { body, wheels, kind, _id } = rig.vehicle
  const tuned = vehicle[kind](body, { wheels, ...options })
  writeVehicleTune(rig.writer, _id, engineIdOf(rig.bodies, body), tuned)
}

test('a car at rest touches its floor with each wheel, part compressed; dropped, none touches', async () => {
  const rig = await vehicleRig('car')
  // Its handbrake pulled, it stays awake: its state is written every step.
  rig.hold({ handbrake: true }, 0.2)
  const resting = tyres(rig)
  assert.equal(resting.length, 4)
  for (const tyre of resting) {
    assert.ok(tyre.onGround, 'it touches the floor')
    // A 1.5 Hz spring sags 0.11 m of its 0.2 m travel.
    assert.ok(tyre.compression > 0.35 && tyre.compression < 0.75, `${tyre.compression}`)
    assert.ok(Math.abs(tyre.contactY) < 0.02, `on the floor's top: ${tyre.contactY}`)
    assert.equal(tyre.contactBody, resting[0].contactBody, 'all on one floor')
    assert.notEqual(tyre.contactBody, NO_INDEX)
  }
  const dropped = await flatRig()
  placeVehicle(dropped, 'car', {}, [0, 3, 0])
  dropped.run(3)
  for (const tyre of tyres(dropped)) {
    assert.deepEqual([tyre.onGround, tyre.compression, tyre.contactBody], [false, 0, NO_INDEX])
  }
})

test('the handbrake locks the rear wheels: they slide unturned, the front ones roll on', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 2)
  rig.hold({ handbrake: true }, 0.3)
  const [left, right, rearLeft, rearRight] = tyres(rig)
  for (const rear of [rearLeft, rearRight]) {
    assert.ok(Math.abs(rear.angularVelocity) < 0.5, `locked: ${rear.angularVelocity} rad/s`)
    assert.ok(rear.longitudinalSlip > 0.9, `sliding: ${rear.longitudinalSlip}`)
  }
  for (const front of [left, right]) assert.ok(front.longitudinalSlip < 0.2, 'rolling')
})

test('a tune sets the grip in place: none left, the driven wheels spin, its engine and gear go on', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 1.5)
  const [speed, rpm, gear] = [rig.vehicle.speed, rig.vehicle.rpm, rig.vehicle.gear]
  assert.ok(speed > 5 && gear >= 1, `drives: ${speed} m/s in ${gear}`)
  tune(rig, { grip: 0 })
  rig.hold({ throttle: 1 }, 1 / 60)
  // Made again, it would idle in neutral: tuned, it is the vehicle it was.
  assert.ok(rig.vehicle.rpm > 0.5 * rpm && rig.vehicle.gear >= 1, `${rig.vehicle.rpm} rpm`)
  rig.hold({ throttle: 1 }, 1)
  const [, , rearLeft] = tyres(rig)
  assert.ok(rig.vehicle.speed < speed + 0.5, `no push: ${rig.vehicle.speed} m/s`)
  assert.ok(rearLeft.angularVelocity * 0.33 > rig.vehicle.speed + 5, 'its driven wheel spins')
})

test('a tune of other wheels is not the vehicle’s: it drives on as it was made', async () => {
  const rig = await vehicleRig('car')
  const { body, wheels, _id } = rig.vehicle
  const three = vehicle.car(body, { wheels: wheels.slice(0, 3), grip: 0 })
  writeVehicleTune(rig.writer, _id, engineIdOf(rig.bodies, body), three)
  rig.hold({ throttle: 1 }, 1.5)
  assert.ok(rig.vehicle.speed > 5, `still grips: ${rig.vehicle.speed} m/s`)
})

test('a manual gearbox stays in the gear its driver puts it in, neutral driving nothing', async () => {
  const rig = await vehicleRig('car', { gearbox: 'manual' })
  rig.hold({ throttle: 1, gear: 2 }, 1)
  assert.equal(rig.vehicle.gear, 2)
  rig.hold({ throttle: 1, gear: 2 }, 2)
  assert.equal(rig.vehicle.gear, 2, 'it never shifts by itself')
  const speed = rig.vehicle.speed
  rig.vehicle.drive({ ...RELEASED, throttle: 1, gear: 0 })
  rig.run(60)
  assert.equal(rig.vehicle.gear, 0)
  assert.ok(rig.vehicle.speed < speed, `coasts in neutral: ${rig.vehicle.speed} m/s`)
})

test('a sphere cast of each wheel’s own radius stands the car as its cylinders do', async () => {
  const heights = []
  for (const wheelCast of ['cylinder', 'sphere', 'ray'] as const) {
    const rig = await vehicleRig('car', { wheelCast })
    heights.push(rig.at(rig.body)[1])
  }
  const [cylinder, sphere, ray] = heights
  assert.ok(Math.abs(sphere - cylinder) < 0.01, `${sphere} against ${cylinder}`)
  assert.ok(Math.abs(ray - cylinder) < 0.01, `${ray} against ${cylinder}`)
})
