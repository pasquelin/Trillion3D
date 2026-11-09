// The engine's absolute torque and the wheels' sizes a vehicle is given (`maxTorque`,
// `wheelRadius`), set against the machine's own on the committed module: each test fails if
// `vehicles.cpp` ignores the option or reads it at another word.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VehicleOptions } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { driveCar, vehicleRig } from './vehicles.fixture.ts'

/** The car's peak torque in the rig: its 1,470 kg at the Corvette's 475 / 1,470 N·m per kg. */
const CORVETTE = 475

/** The steps a car of `options` takes to reach 10 m/s at full throttle. */
async function until10(options: Partial<VehicleOptions>) {
  let steps = 0
  await driveCar(options, { throttle: 1 }, 5, (rig) => (steps += +(rig.vehicle.speed < 10)))
  return steps
}

test('maxTorque: the machine’s own torque in N·m drives as its torque per kilogram; half of it, later', async () => {
  const [own, absolute] = [await until10({}), await until10({ maxTorque: CORVETTE })]
  assert.ok(Math.abs(absolute - own) <= 1, `${absolute} steps against ${own}`)
  const half = await until10({ maxTorque: CORVETTE / 2 })
  assert.ok(half > 1.2 * own, `${half} steps against ${own}`)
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
