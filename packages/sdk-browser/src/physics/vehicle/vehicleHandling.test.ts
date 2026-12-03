// How the kit's car drives under a player's keys, on the committed module (`vehicleSpec.ts`
// DRIVING, `vehicleDrive.cpp`): at full steering it turns as hard as
// its tyres grip and no harder, at a walk's pace as at speed, never spinning; a key tapped presses
// a pedal part way; at full throttle its driven wheels grip, and throttled past their grip its
// traction control holds them near it, a launch pushing at its traction limit and no harder; held at
// rest, the brake backs it up, sliding back fast it brakes.
// Every number a driving game's: what a player who lifts off, steers flat out or floors the
// accelerator expects of a road car, with the margin a fixed step's simulation needs.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type { VehicleInput } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import {
  clutchSlip,
  driveOn,
  kmh,
  MACHINES,
  reach,
  slopeRig,
  turnOf,
  vehicleRig,
  type VehicleRig,
} from './vehicles.fixture.ts'

/** The default tyre's peak, 1.2, met on stone, 0.7: the root of their product (`vehicles.cpp`
 *  combineFriction). */
const STONE_PEAK = Math.sqrt(1.2 * 0.7)

/** `seconds` of `input` given each step (`steer`'s throttle as `input(rig)` asks), read after the
 *  first `settle` seconds: the most slip angle of the front tyres and of the rear ones, the yaw
 *  turned and the ground covered over that time. */
function steady(
  rig: VehicleRig,
  input: (rig: VehicleRig) => Partial<VehicleInput>,
  seconds: number,
  settle: number,
) {
  const front: number[] = [],
    rear: number[] = []
  let yaw = rig.yaw(rig.body),
    turned = 0,
    covered = 0,
    at = rig.at(rig.body)
  for (let s = 0; s < seconds * 60; s++) {
    rig.hold(input(rig), PHYSICS_STEP)
    const [nowYaw, now] = [rig.yaw(rig.body), rig.at(rig.body)]
    if (s >= settle * 60) {
      const [l, r, rl, rr] = rig.vehicle.wheelStates.map((wheel) => wheel.lateralSlip)
      front.push(l, r)
      rear.push(rl, rr)
      turned += turnOf(yaw, nowYaw)
      covered += Math.hypot(now[0] - at[0], now[2] - at[2])
    }
    yaw = nowYaw
    at = now
  }
  return { front: maxOf(front), rear: maxOf(rear), turned: Math.abs(turned), covered }
}

test('full steering at 30 km/h turns a tight circle within the tyres’ grip, without a spin', async () => {
  // A road car at 30 km/h turns on a circle of 10 m or so at its tyres' grip, about 1 g: its full
  // lock, a 5.5 m circle, asks 1.3 g. Before the cure the front wheels went to that lock at any
  // speed: the front tyres slid past 10°, plowing on, or the car spun.
  const rig = await vehicleRig('car')
  reach(rig, kmh(30), 10)
  const hold = (r: VehicleRig) => ({ steer: 1, throttle: r.vehicle.speed < kmh(30) ? 0.5 : 0 })
  const { front, rear, turned, covered } = steady(rig, hold, 4, 1.5)
  const radius = covered / turned
  assert.ok(front < 6 * DEG2RAD, `its front tyres within their grip: ${front / DEG2RAD}°`)
  assert.ok(rear < 10 * DEG2RAD, `its rear tyres hold, no spin: ${rear / DEG2RAD}°`)
  assert.ok(radius < 15, `a tight circle: ${radius} m`)
  assert.ok(rig.vehicle.speed > kmh(20), `at its pace: ${rig.vehicle.speed} m/s`)
})

test('full steering at 120 km/h, the throttle let go, turns the car without a spin', async () => {
  // Lifting off while steering flat out is how a car spins: a player's car turns at its grip and
  // keeps its tail. Before the cure the front wheels went to their 29° lock in a quarter second.
  const rig = await vehicleRig('car')
  reach(rig, kmh(120), 30)
  const { front, rear, turned } = steady(rig, () => ({ steer: 1 }), 3, 0)
  assert.ok(front < 6 * DEG2RAD, `its front tyres within their grip: ${front / DEG2RAD}°`)
  assert.ok(rear < 8 * DEG2RAD, `its rear tyres hold, no spin: ${rear / DEG2RAD}°`)
  assert.ok(turned > 20 * DEG2RAD, `it turns: ${turned / DEG2RAD}° in 3 s`)
  assert.ok(rig.vehicle.speed > kmh(70), `rolling on forward: ${rig.vehicle.speed} m/s`)
})

test('a key tapped presses the brake part way; held, fully within a fifth of a second', async () => {
  // A key is all or nothing: a step of it was the whole pedal at once, a jolt. Pressed as a foot
  // presses it (`pedalTime`, 0.2 s), a step's tap brakes a twelfth of a full step's. Two cars
  // driven alike, one tapping the brake for a step, both then let go: the tap's own loss.
  const [coasting, tapped] = [await vehicleRig('car'), await vehicleRig('car')]
  for (const rig of [coasting, tapped]) reach(rig, 20, 15)
  assert.equal(tapped.vehicle.speed, coasting.vehicle.speed, 'alike up to the tap')
  coasting.hold({}, PHYSICS_STEP)
  tapped.hold({ brake: 1 }, PHYSICS_STEP)
  for (const rig of [coasting, tapped]) rig.hold({}, 4 * PHYSICS_STEP)
  const tap = coasting.vehicle.speed - tapped.vehicle.speed
  // A full step of brakes locking the wheels at 1 g takes 0.16 m/s off.
  assert.ok(tap > 0 && tap < 0.05, `a tap takes ${tap} m/s off`)
  const before = tapped.vehicle.speed
  tapped.hold({ brake: 1 }, 0.2)
  const from = tapped.vehicle.speed
  tapped.hold({ brake: 1 }, 0.2)
  const held = (from - tapped.vehicle.speed) / 0.2
  assert.ok(held > 6, `held, the brakes are full: ${held} m/s² (${before - from} m/s ramping)`)
})

test('at full throttle from a standstill, the driven wheels grip: no spin', async () => {
  // The car's 475 N·m through first gear pushed its rear tyres past their grip: they spun, and
  // the module, shifting up only while no driven wheel spins, held first gear to the redline.
  // Held to 0.8 of their grip (`tractionLimit`), the clutch slipping at the launch, they roll.
  const rig = await vehicleRig('car')
  const slips: number[] = []
  for (let s = 0; s < 4 * 60; s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = rig.vehicle.wheelStates
    if (s >= 60) slips.push(rearLeft.longitudinalSlip, rearRight.longitudinalSlip)
  }
  const most = maxOf(slips)
  assert.ok(most < 0.2, `its rear tyres roll: slip up to ${most}`)
  assert.ok(rig.vehicle.speed > 10, `and drive it: ${rig.vehicle.speed} m/s in 4 s`)
})

test('at a full-throttle launch, the driven tyres push the car at its traction limit and no harder', async () => {
  // Over the car's first second the clutch slips, the engine turning faster than the wheels at the
  // clutch: held so that it hands them what their tyres take at 0.8 of their peak grip
  // (`tractionLimit`), its friction clutch slipping at that (`vehicleDrive.cpp` clutchTorque). Held
  // to the engine's whole torque, its own spin-up in it, the clutch handed them some 22 % past it.
  // Free of rolling resistance, air drag and engine braking, the car speeds up by its rear tyres'
  // push alone, less what spins up its front wheels (1 %) and what their drag takes: their push
  // over their peak grip under their load reads 0.8 and a little less; 0.82 leaves 2.5 % for the
  // load the limit reads, the last step's, a step behind the load as the car squats.
  const rig = await vehicleRig('car', { rollingResistance: 0, airDrag: 0, engineBraking: 0 })
  const shares: number[] = []
  let speed = rig.vehicle.speed
  for (let s = 0; s < 60; s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = rig.vehicle.wheelStates
    const push = (MACHINES.car.mass * (rig.vehicle.speed - speed)) / PHYSICS_STEP
    speed = rig.vehicle.speed
    // Past the pedal's ramp (0.2 s).
    if (s >= 15) shares.push(push / (STONE_PEAK * (rearLeft.load + rearRight.load)))
  }
  const share = mean(shares)
  assert.ok(share < 0.82, `no harder than the limit: ${share} of their peak grip`)
  assert.ok(share > 0.7, `but at it: ${share}`)
})

test('backing up a slope in a manual gearbox’s reverse, the driven tyres push at its traction limit and no harder', async () => {
  // The traction limit reckons the car's speed-up with the slope's gravity along the way its gear
  // drives it (`vehicleDrive.cpp` tractionTorque): a manual gearbox's reverse drives it back under
  // the throttle, its pedal read forward. Read off the pedal, the 8° slope's gravity was reckoned
  // speeding the car up it, 2.7 m/s² past what it does, and the engine was handed the spin-up of
  // that with its clutch engaged, some 20 N·m at the clutch, worked by hand: its rear tyres pushed
  // some 0.9 of their peak grip. Facing down the slope, its clutch engaged past its idle at the
  // clutch (2.4 m/s backing), nothing slowing it but the slope.
  const slope = 8 * DEG2RAD
  const { rig, ...car } = await slopeRig(slope, {
    gearbox: 'manual',
    rollingResistance: 0,
    airDrag: 0,
    engineBraking: 0,
  })
  const reverse = { throttle: 1, gear: -1 }
  driveOn(rig, car, reverse, 3)
  assert.equal(car.vehicle.gear, -1)
  assert.ok(car.vehicle.speed < -3, `backs up the slope: ${car.vehicle.speed} m/s`)
  const slip = Math.abs(clutchSlip(car))
  assert.ok(slip < 10, `its clutch engaged: ${slip} rpm apart`)
  const climbing = 9.81 * Math.sin(slope)
  const shares: number[] = []
  let speed = car.vehicle.speed
  for (let s = 0; s < 60; s++) {
    driveOn(rig, car, reverse, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = car.vehicle.wheelStates
    const push = MACHINES.car.mass * ((speed - car.vehicle.speed) / PHYSICS_STEP + climbing)
    speed = car.vehicle.speed
    shares.push(push / (STONE_PEAK * (rearLeft.load + rearRight.load)))
  }
  const share = mean(shares)
  assert.ok(share < 0.82, `no harder than the limit: ${share} of their peak grip`)
  assert.ok(share > 0.7, `but at it: ${share}`)
})

test('at a full-throttle launch the engine runs at the bottom of its torque band, its clutch slipping, then turns with its wheels', async () => {
  // A road car's automatic launches as its torque converter stalls, near the bottom of the
  // engine's torque band (some 2,000 to 2,500 rpm for a V8), and a driver launching a manual holds
  // his engine there as his clutch slips (`vehicleSpec.ts` LAUNCH): the car's curve first reaches
  // 90 % of its peak at 2,330 rpm. Held at its idle as the clutch slipped, its engine handed the
  // wheels no more than its idle's torque cut by the clutch's rising friction, and the car's
  // launch fell some 0.7 m/s short of its tyres' push over its first 1.5 s.
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 1.2)
  const { rpm, gear } = rig.vehicle
  assert.equal(gear, 1)
  assert.ok(Math.abs(rpm - 2330) < 100, `its engine at its launch speed: ${rpm} rpm`)
  assert.ok(clutchSlip(rig) > 500, `its clutch slipping: ${clutchSlip(rig)} rpm`)
  // Past 32 km/h (2,330 rpm in first) the wheels have caught the engine: the clutch grips.
  reach(rig, 10, 4)
  assert.equal(rig.vehicle.gear, 1)
  const slip = Math.abs(clutchSlip(rig))
  assert.ok(slip < 10, `the engine turns with its wheels at the clutch: ${slip} rpm apart`)
})

test('throttled past their peak grip, the driven tyres are cut back near it: they never spin on', async () => {
  // Tyres that grip little along themselves, peaking at 0.15 (0.32 met on stone, as on ice in
  // `vehicleGrip.test.ts`), asked twice their peak: past it their curve falls to 0.8 of it, and
  // the throttle held to twice the peak still asks the engine in first gear some 220 N·m, of
  // which their tail takes 80. Uncut, they spin on, their rims at the engine's redline (23 m/s)
  // within some 2 s, the car near 3 m/s: a slip of 4 to 6. The traction control hands a tyre
  // spinning past twice the slip its curve's peak ends at (0.12) less, by that slip over its own:
  // the throttle settles where it spins at some three times that slip, its rim a metre a second
  // or so past the ground. Read at the first slip of the peak — 0 on a curve held flat from rest
  // to it, as every curve along a tyre is — the cut never acted; and on the kit's own tyres at
  // 1.2 of their peak the engine barely outpulls their tail: they spun 0.3 at most on average,
  // cut or not.
  const rig = await vehicleRig('car', {
    tractionLimit: 2,
    longitudinalGrip: [
      [0, 0],
      [0.06, 0.15],
      [0.2, 0.12],
    ],
  })
  const slips: number[] = []
  for (let s = 0; s < 3 * 60; s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = rig.vehicle.wheelStates
    if (s >= 60) slips.push(rearLeft.longitudinalSlip, rearRight.longitudinalSlip)
  }
  const slip = mean(slips)
  assert.ok(slip < 1, `its rear tyres held near their peak's slip: ${slip} on average`)
  // Both rear rims after 3 s: uncut, at the redline.
  const spins = rig.vehicle.wheelStates.slice(2).map((wheel) => Math.abs(wheel.angularVelocity))
  const rim = mean(spins) * MACHINES.car.radius
  const { speed } = rig.vehicle
  assert.ok(rim < speed + 3, `their rims at ${rim} m/s, the car at ${speed}`)
  assert.ok(speed > 2.5, `and drive it: ${speed} m/s in 3 s`)
})

test('held at a standstill, the brake backs the car up', async () => {
  // A player's brake key, held once the car stands, is reverse. The module did so before the
  // cure (`vehicles.cpp` applyInput): this guards it under the pedals' ramp.
  const rig = await vehicleRig('car')
  rig.hold({ brake: 1 }, 3)
  assert.ok(rig.vehicle.speed < -1, `backs up: ${rig.vehicle.speed} m/s`)
  assert.equal(rig.vehicle.gear, -1)
  rig.hold({}, 0.5)
  // The throttle, the car backing, is its brake: as hard as a road car's at full pedal — 6 m/s²
  // and more over its first second, the pedal's ramp in it —, and it stops the car within two.
  const backing = rig.vehicle.speed
  rig.hold({ throttle: 1 }, 1)
  const braked = rig.vehicle.speed - backing
  assert.ok(braked > 6, `the throttle brakes the backing: ${braked} m/s in 1 s from ${backing}`)
  rig.hold({ throttle: 1 }, 1)
  assert.ok(rig.vehicle.speed > -0.1, `and stops it: ${rig.vehicle.speed} m/s`)
})

test('sliding back fast, the brake held brakes the car: it backs up only from a standstill', async () => {
  // After a spin a car slides back at speed, its player on the brake. The brake pedal is reverse
  // from a standstill alone (`vehicles.cpp` applyInput): before the cure any speed under 0.1 m/s
  // forward, backward ones too, made it reverse, so the brakes were let go and the reverse gear
  // pushed the slide on.
  const rig = await vehicleRig('car')
  // 10 m/s backward (+z, the car faces −z).
  rig.writer.impulse(rig.body.physics!._index, [0, 0, 10 * MACHINES.car.mass])
  rig.hold({ brake: 1 }, PHYSICS_STEP)
  const from = rig.vehicle.speed
  assert.ok(from < -8, `slides back: ${from} m/s`)
  rig.hold({ brake: 1 }, 1)
  // Braked near its tyres' grip, some 8 m/s² past the pedal's ramp.
  const braked = rig.vehicle.speed - from
  assert.ok(braked > 5, `braked: ${braked} m/s in 1 s from ${from}`)
  assert.ok(rig.vehicle.speed < 0, `still sliding back: ${rig.vehicle.speed} m/s`)
})
