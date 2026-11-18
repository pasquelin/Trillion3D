// What a vehicle's grip does to how it drives, read through the page (`vehicle.grip`,
// `vehicle.wheelStates`): a lower grip scale lowers the hardest turn a car takes in proportion, a
// tyre that grips little along itself spins its driven wheel where the default one rolls at every
// step — its throttle free of the grip and its engine unbraked (`UNAIDED`), all of a third of its
// torque spinning it —, and a track's wheels tell no slip.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type {
  VehicleInput,
  VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { UNAIDED, vehicleRig, type VehicleRig } from './vehicles.fixture.ts'

/** The steps the car's body is read apart, to measure its acceleration: a twentieth of a second,
 *  so that no single step's jolt of its springs reads as a turn. */
const SPAN = 3

/** The car's greatest acceleration across its path over `seconds` of `input`, m/s²: from the
 *  ground positions of its body `SPAN` steps apart, the change of its velocity across it. */
function peakAcross(rig: VehicleRig, input: Partial<VehicleInput>, seconds: number) {
  const span = SPAN / 60,
    path: number[][] = []
  let peak = 0
  for (let s = 0; s < seconds * 60; s++) {
    rig.hold(input, 1 / 60)
    const [x, , z] = rig.at(rig.body)
    path.push([x, z])
    if (path.length <= 2 * SPAN) continue
    const [a, b, c] = [path.at(-1 - 2 * SPAN)!, path.at(-1 - SPAN)!, path.at(-1)!]
    const before = [(b[0] - a[0]) / span, (b[1] - a[1]) / span]
    const after = [(c[0] - b[0]) / span, (c[1] - b[1]) / span]
    const velocity = [(before[0] + after[0]) / 2, (before[1] + after[1]) / 2]
    const change = [(after[0] - before[0]) / span, (after[1] - before[1]) / span]
    // Its part across the velocity: |change × velocity| / |velocity|.
    const cross = change[0] * velocity[1] - change[1] * velocity[0]
    peak = Math.max(peak, Math.abs(cross) / Math.hypot(velocity[0], velocity[1]))
  }
  return peak
}

test('half the grip, about half the hardest turn: a car at full steering turns at its grip', async () => {
  const peaks: number[] = []
  for (const grip of [1, 0.5]) {
    const rig = await vehicleRig('car')
    rig.hold({ throttle: 1 }, 2.5)
    // Set on both, so that both turn from the same tune: its value alone differs.
    rig.vehicle.grip = grip
    peaks.push(peakAcross(rig, { steer: 1 }, 1.5))
  }
  const [dry, wet] = peaks
  // Its tyres' lateral friction peaks at 1.2 (`lateralGrip`): full steering asks 0.8 of it of the
  // front tyres (`steerGrip`), where the friction met is the grip's scale times the tyre's
  // (`vehicleWheelsTune.cpp`).
  assert.ok(dry > 6, `the car turns hard on its full grip: ${dry} m/s²`)
  assert.ok(wet > 0.38 * dry && wet < 0.62 * dry, `${wet} m/s² on half its grip, ${dry} on all`)
})

test('a tyre that grips little along itself spins its driven wheel, where the default one rolls at every step', async () => {
  // Its throttle free to ask more than its tyres grip: a traction limit would hold the icy one
  // rolling. Its engine unbraked: at a third of the throttle, its engine braking would take back
  // most of the third of its torque the icy tyre is spun by, at the revs it spins it to.
  const ice: Partial<VehicleOptions> = {
    ...UNAIDED,
    longitudinalGrip: [
      [0, 0],
      [0.06, 0.15],
      [0.2, 0.12],
    ],
  }
  /** The car of `options` after a second and a half at a third of its torque — the default tyre
   *  carries it —, its rear left wheel's slip at each step of the last half second, its rear
   *  wheels' mean spin. */
  const rearLeft = async (options: Partial<VehicleOptions>) => {
    const rig = await vehicleRig('car', options)
    const slips: number[] = []
    for (let s = 0; s < 90; s++) {
      rig.hold({ throttle: 0.3 }, 1 / 60)
      if (s >= 60) slips.push(rig.vehicle.wheelStates[2].longitudinalSlip)
    }
    const [, , left, right] = rig.vehicle.wheelStates
    return {
      speed: rig.vehicle.speed,
      spin: (left.angularVelocity + right.angularVelocity) / 2,
      slips,
    }
  }
  const [rolling, spinning] = [await rearLeft(UNAIDED), await rearLeft(ice)]
  // Every step read: a wheel gripping at one and sliding at the next is no rolling tyre.
  const most = maxOf(rolling.slips),
    least = minOf(spinning.slips)
  assert.ok(most < 0.15, `the default tyre rolls: slips up to ${most}, ${rolling.slips}`)
  assert.ok(least > 0.5, `the icy tyre spins: slips from ${least}`)
  // Both rear wheels' rims: the differential hands the spin from one to the other step by step,
  // one wheel read at one step reading either.
  const rim = spinning.spin * 0.33
  assert.ok(rim > spinning.speed + 2, `its rim at ${rim} m/s, the car at ${spinning.speed}`)
  assert.ok(spinning.speed < rolling.speed, `${spinning.speed} m/s against ${rolling.speed}`)
})

test('four driven wheels, the front ones on ice: past the centre limited slip the rear axle takes the torque', async () => {
  // Between the differentials, past `centreLimitedSlip` (1.4) of their speeds the slower takes all
  // the torque (Jolt's split, `WheeledVehicleController::PostCollide`): a friction between the
  // differentials' inputs holds them together up to what that split moves (`vehicleDrive.cpp`
  // readSplit, solveSlips). Its front tyres peak at
  // 0.05 along themselves (0.19 met on stone): at half throttle in first, half the torque spins
  // them, the rear tyres gripping all of it. Open between them, the front axle spins on at even
  // torque; limited, it turns at no more than 1.4 times the rear's or so. Each wheel's share read
  // from the differentials' own share alone, the limited one spun as the open one.
  const ice = {
    longitudinalGrip: [
      [0, 0],
      [0.06, 0.05],
      [0.2, 0.04],
    ],
  } as const
  const axles = async (centreLimitedSlip: number) => {
    const rig = await vehicleRig('car', {
      ...UNAIDED,
      drive: 'all',
      centreLimitedSlip,
      wheelSpecs: [ice, ice],
    })
    // Over its last half second: the split is read at each step, so the front axle runs past the
    // limit for a step and is handed nothing at the next.
    let front = 0,
      rear = 0
    for (let s = 0; s < 90; s++) {
      rig.hold({ throttle: 0.5 }, 1 / 60)
      if (s < 60) continue
      const spins = rig.vehicle.wheelStates.map((wheel) => Math.abs(wheel.angularVelocity))
      front += spins[0] + spins[1]
      rear += spins[2] + spins[3]
    }
    return front / rear
  }
  const [limited, open] = [await axles(1.4), await axles(Infinity)]
  assert.ok(open > 2.5, `open, the icy axle spins on: ${open} times the rear's spin`)
  assert.ok(limited < 1.7, `limited, it turns at ${limited} times the rear's spin`)
})

test('a tracked vehicle’s wheels tell their ground and their spin, and no slip: tracks have none', async () => {
  const rig = await vehicleRig('tracked')
  rig.hold({ throttle: 1 }, 1)
  const wheels = rig.vehicle.wheelStates
  for (const wheel of wheels) {
    assert.ok(wheel.onGround && wheel.compression > 0, `on its ground: ${wheel.compression}`)
    assert.deepEqual([wheel.longitudinalSlip, wheel.lateralSlip], [0, 0])
  }
  assert.ok(
    wheels.every((wheel) => wheel.angularVelocity > 1),
    'every wheel rolls on',
  )
})
