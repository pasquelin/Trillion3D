// A tune that gears a driving car's engine to its wheels anew lets its clutch go (`vehicleTune.cpp`
// tuneVehicle): the clutch slips the engine onto the new gearing, as through a shift, where held it
// set the engine at once to the new gearing's speed, its angular momentum made from nothing.
// Needs the module built with that `vehicleTune.cpp`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { vehicleRig } from './vehicles.fixture.ts'

/** The car's final drive (`VEHICLE_SPECS.car`), and the one its tune sets. */
const FINAL_DRIVE = 3.42,
  TUNED = 4.1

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
  // The throttle let go, so that only what the tyres hand back turns the engine up.
  rig.hold({ gear: 2 }, 1 / 60)
  const jump = rpm * (TUNED / FINAL_DRIVE - 1)
  // Held, it was at 1.2 times its speed after the step; slipping, the tyres turn it up over steps,
  // the car's own speed spent on it.
  assert.ok(
    rig.vehicle.rpm - rpm < 0.6 * jump,
    `${rpm} rpm to ${rig.vehicle.rpm} in a step, the new gearing's ${rpm + jump}`,
  )
})
