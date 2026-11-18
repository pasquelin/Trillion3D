// The engine's absolute torque and the wheels' sizes a vehicle is given (`maxTorque`,
// `wheelRadius`), set against the machine's own on the committed module: each test fails if
// `vehicleSettings.cpp` ignores the option or reads it at another word.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VehicleOptions } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { driveCar, UNLIMITED, vehicleRig } from './vehicles.fixture.ts'

/** The car's peak torque in the rig: its 1,470 kg at the sports car's 475 / 1,470 N·m per kg. */
const CAR_PEAK_TORQUE = 475

/** The steps a car of `options` takes to reach 10 m/s at full throttle, free of its tyres' grip
 *  (`UNLIMITED`): the traction limit holds the full torque and its half alike at that grip. */
async function until10(options: Partial<VehicleOptions>) {
  let steps = 0
  const free = { ...UNLIMITED, ...options }
  await driveCar(free, { throttle: 1 }, 5, (rig) => (steps += +(rig.vehicle.speed < 10)))
  return steps
}

test('maxTorque: the machine’s own torque in N·m drives as its torque per kilogram; half of it, later', async () => {
  const [own, absolute] = [await until10({}), await until10({ maxTorque: CAR_PEAK_TORQUE })]
  const half = await until10({ maxTorque: CAR_PEAK_TORQUE / 2 })
  assert.ok(half > 1.2 * own, `${half} steps against ${own}`)
  // The same torque given two ways differs by its rounding alone (per kilogram times the body's
  // mass: 6e-8 of it), which the timing of a gear change can turn into a step or two: far less
  // than what half the torque changes.
  assert.ok(Math.abs(absolute - own) <= 0.05 * (half - own), `${absolute} steps against ${own}`)
})

test('wheelRadius: wheels 10 cm larger than drawn lift the resting body by 10 cm', async () => {
  const rest = async (options: Partial<VehicleOptions>) => {
    const rig = await vehicleRig('car', options)
    rig.run(120)
    return rig.at(rig.body)[1]
  }
  const [drawn, larger] = [await rest({}), await rest({ wheelRadius: 0.43 })]
  assert.ok(Math.abs(larger - drawn - 0.1) < 0.01, `${larger} m against ${drawn} m`)
})

test('maxTorque 0 is no drive: the car rests on its wheels, its engine turning, and goes nowhere', async () => {
  const rest = async (options: Partial<VehicleOptions>) => {
    const rig = await vehicleRig('car', options)
    rig.run(120)
    return rig
  }
  const [own, none] = [await rest({}), await rest({ maxTorque: 0 })]
  const finite = (values: ArrayLike<number>) => Array.from(values).every(Number.isFinite)
  assert.ok(Number.isFinite(none.vehicle.rpm), `its engine turns at ${none.vehicle.rpm} rpm`)
  for (const { position, quaternion } of none.wheels)
    assert.ok(finite(position.elements) && finite(quaternion.elements), 'a wheel is lost')
  const [height, owned] = [none.at(none.body)[1], own.at(own.body)[1]]
  assert.ok(Math.abs(height - owned) < 1e-3, `its body rests at ${height} m, not ${owned} m`)
  none.hold({ throttle: 1 }, 2)
  const { speed, rpm } = none.vehicle
  assert.ok(Math.abs(speed) < 0.05 && Number.isFinite(rpm), `throttled: ${speed} m/s, ${rpm} rpm`)
})
