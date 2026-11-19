// A tune that gears a driving car's engine to its wheels anew lets its clutch go (`vehicleTune.cpp`
// tuneVehicle): the clutch slips the engine onto the new gearing, as through a shift, where held it
// set the engine at once to the new gearing's speed, its angular momentum made from nothing.
// Needs the module built with that `vehicleTune.cpp`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { VEHICLE_SPECS } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import { vehicleRig } from './vehicles.fixture.ts'

/** The car's final drive (`VEHICLE_SPECS.car`), and the one its tune sets. */
const FINAL_DRIVE = 3.42,
  TUNED = 4.1
/** The module's clutch capacity over its engine's peak torque, its torque reserve
 *  (`vehicleDrive.cpp` CLUTCH_RESERVE), and its engine's inertia per N·m of that peak, the car's
 *  spec giving none (`vehicleTune.cpp` ENGINE_INERTIA_PER_TORQUE). */
const CLUTCH_RESERVE = 1.3,
  INERTIA_PER_TORQUE = 5e-4

test('a final drive set while driving throws the engine to its new speed in no step', async () => {
  const rig = await vehicleRig('car', { gearbox: 'manual' })
  // In second, its clutch engaged, to some 3,500 rpm: the new gearing's speed, 20 % up, well under
  // its 6,000 rpm redline.
  for (let s = 0; s < 600 && rig.vehicle.rpm < 3500; s++) rig.hold({ throttle: 1, gear: 2 }, 1 / 60)
  const rpm = rig.vehicle.rpm
  assert.ok(rpm >= 3500 && rpm < 4500, `drives: ${rpm} rpm`)
  assert.equal(rig.vehicle.gear, 2)
  const { limitedSlip } = rig.vehicle.spec
  rig.vehicle.set({
    differentials: [{ left: 2, right: 3, ratio: TUNED, split: 0.5, limitedSlip, torqueShare: 1 }],
  })
  rig.hold({ gear: 2 }, PHYSICS_STEP)
  const jump = rpm * (TUNED / FINAL_DRIVE - 1)
  // Slipping, the clutch hands the engine its capacity at most, whatever the tyres hand back
  // through it; and the throttle let go lifts over half its `pedalTime`, 5/6 of it still pressed
  // over the step, the engine driving with that of its curve's top at most, less its braking. Over
  // its inertia, both a peak torque's worth, a step turns it up by `(1.3 + 5/6)·dt / 5e-4` rad/s,
  // 679 rpm: short of the 697 a held clutch set it up by, its wheels' speed in the new gearing.
  const { torqueCurve, pedalTime } = VEHICLE_SPECS.car
  const pressed = 1 - (2 * PHYSICS_STEP) / pedalTime
  const top = maxOf(torqueCurve.map(([, torque]) => torque))
  const spin = ((CLUTCH_RESERVE + pressed * top) * PHYSICS_STEP) / INERTIA_PER_TORQUE
  const most = spin * (30 / Math.PI)
  assert.ok(most < jump, `a slipping clutch turns the engine up ${most} rpm, a held one ${jump}`)
  assert.ok(
    rig.vehicle.rpm - rpm < most,
    `${rpm} rpm to ${rig.vehicle.rpm} in a step, past the ${most} a slipping clutch hands it`,
  )
})
