// How the kit's car drives under a player's keys, on the committed module (`vehicleSpec.ts`
// DRIVING, `vehicleDrive.cpp`): let go, it slows to a stop; at full steering it turns as hard as
// its tyres grip and no harder, at a walk's pace as at speed, never spinning; a key tapped presses
// a pedal part way; at full throttle its driven wheels grip, and throttled past their grip its
// traction control holds them near it, a launch pushing at its traction limit and no harder; held at
// rest, the brake backs it up, sliding back fast it brakes.
// Every number a driving game's: what a player who lifts off, steers flat out or floors the
// accelerator expects of a road car, with the margin a fixed step's simulation needs.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEG2RAD, TAU } from '../../../../math/src/constants.ts'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type {
  VehicleInput,
  VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { VEHICLE_SPECS } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import {
  driveOn,
  MACHINES,
  slopeRig,
  turnOf,
  UNLIMITED,
  vehicleRig,
  type VehicleRig,
} from './vehicles.fixture.ts'

/** Kilometres an hour, in metres a second. */
const kmh = (speed: number) => speed / 3.6

/** Full throttle until the car runs at `speed` m/s, within `seconds`. */
function reach(rig: VehicleRig, speed: number, seconds: number) {
  for (let s = 0; s < seconds * 60 && rig.vehicle.speed < speed; s++)
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
  assert.ok(rig.vehicle.speed >= speed, `reaches ${speed} m/s: ${rig.vehicle.speed} m/s`)
}

const CAR = VEHICLE_SPECS.car
/** The steps the car's gearbox takes through a shift and its clutch to grip after it
 *  (`switchTime`, `clutchReleaseTime`). */
const SHIFT = Math.ceil((CAR.switchTime + CAR.clutchReleaseTime) / PHYSICS_STEP)

/** Full throttle until the car runs at `speed` m/s in a gear held a whole shift long, its clutch
 *  gripping fully, within `seconds`: what follows reads it in gear whenever its shifts fall. */
function reachInGear(rig: VehicleRig, speed: number, seconds: number) {
  let gear = rig.vehicle.gear,
    held = 0
  for (let s = 0; s < seconds * 60 && (rig.vehicle.speed < speed || held < SHIFT); s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    held = rig.vehicle.gear === gear ? held + 1 : 0
    gear = rig.vehicle.gear
  }
  assert.ok(gear >= 1 && held >= SHIFT, `in gear ${gear} for ${held} steps`)
  assert.ok(rig.vehicle.speed >= speed, `reaches ${speed} m/s: ${rig.vehicle.speed} m/s`)
}

/** The car's engine against its driven rear wheels' mean spin at the clutch through its gear,
 *  rpm: what the clutch slips. */
function clutchSlip(rig: VehicleRig) {
  const [, , rearLeft, rearRight] = rig.vehicle.wheelStates
  const spin = (Math.abs(rearLeft.angularVelocity) + Math.abs(rearRight.angularVelocity)) / 2
  const geared = CAR.gears[rig.vehicle.gear - 1] * CAR.finalDrive
  return rig.vehicle.rpm - (spin * geared * 60) / TAU
}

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

test('let go at 90 km/h, the car slows at once, falls below 20 km/h within 20 s and stops within 30 s', async () => {
  // A road car lifting off in gear slows by its engine, its tyres and the air, 1 to 2.5 m/s² at
  // 90 km/h; a driving game's comes to rest, never rolling on free. Before the cure the module's
  // gearbox went to neutral below 44 km/h with no throttle and nothing but 1.5 % of the speed a
  // second slowed it: still past 30 km/h 20 s after. Read in a gear its clutch grips fully, past a
  // shift, so that the shift's phase never decides it.
  const rig = await vehicleRig('car')
  reachInGear(rig, kmh(90), 20)
  const from = rig.vehicle.speed
  rig.hold({}, 1)
  const lost = from - rig.vehicle.speed
  assert.ok(lost > 1.5, `slows by ${lost} m/s in its first second let go`)
  let slow = -1,
    stopped = -1
  for (let s = 60; s < 30 * 60 && stopped < 0; s++) {
    rig.hold({}, PHYSICS_STEP)
    if (slow < 0 && rig.vehicle.speed < kmh(20)) slow = s / 60
    if (Math.abs(rig.vehicle.speed) < 0.1) stopped = s / 60
  }
  assert.ok(slow >= 0 && slow < 20, `below 20 km/h ${slow} s after: ${rig.vehicle.speed} m/s`)
  assert.ok(stopped >= 0 && stopped < 30, `stops ${stopped} s after: ${rig.vehicle.speed} m/s`)
})

test('in gear past a shift, the clutch holds the engine to its wheels; let go, the car never speeds up once the pedal is up', async () => {
  // A road car's clutch, engaged, does not slip: its friction holds the engine to the wheels up to
  // its capacity (`vehicleSpec.ts` CLUTCH). Jolt's viscous clutch at its own strength, 10 N·m·s,
  // slipped by the engine's torque over it, and the traction limit, spinning the engine up at its
  // wheels' pace, kept open the gap each shift left: at 90 km/h in third at full throttle the
  // engine ran some 540 rpm past the wheels at the clutch, and let go it pushed the car on, from
  // 25.03 to 25.27 m/s in 83 ms. Engaged, it slips the torque over its strength, some 2 rpm. Let
  // go, the car speeds up only while the pedal lifts, in half of `pedalTime`.
  const rig = await vehicleRig('car')
  reachInGear(rig, kmh(90), 20)
  const slips: number[] = []
  for (let s = 0; s < 15; s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    slips.push(Math.abs(clutchSlip(rig)))
  }
  const slip = maxOf(slips)
  assert.ok(slip < 10, `the engine turns with its wheels at the clutch: ${slip} rpm apart at most`)
  const speeds: number[] = []
  for (let s = 0; s < 60; s++) {
    rig.hold({}, PHYSICS_STEP)
    speeds.push(rig.vehicle.speed)
  }
  // The step the pedal is up, and every one after it.
  const up = speeds.slice(Math.round(CAR.pedalTime / 2 / PHYSICS_STEP) - 1)
  const rising = up.filter((speed, k) => k > 0 && speed > up[k - 1]).length
  assert.equal(rising, 0, `no step speeds it up once the pedal is up: ${up.join(', ')}`)
})

/** The car of `options` in first gear at 13 m/s (3,420 rpm, past its launch speed, below its shift
 *  up), its clutch gripping, its pedal let go for `coast` seconds. */
async function inFirst(options: Partial<VehicleOptions>, coast: number) {
  const rig = await vehicleRig('car', options)
  reach(rig, 13, 8)
  rig.hold({}, coast)
  assert.equal(rig.vehicle.gear, 1, `still in first at ${rig.vehicle.speed} m/s`)
  return rig
}

for (const [limit, options] of [
  ['held to its tyres', {}],
  ['free of its tyres', UNLIMITED],
] as const)
  test(`floored in first, its throttle ${limit}, the clutch holds the engine to its wheels as the pedal goes down`, async () => {
    // A friction clutch engaged hands the wheels the engine's torque at once: the engine speeds up
    // with them (`vehicleSpec.ts` CLUTCH). Jolt's viscous clutch, reckoning the ground's last
    // impulse a torque outside a wheel free of the body, passed 0.082 of the engine's torque in
    // first and 0.917 of its own last a step: as the pedal went down in 0.2 s, the engine ran some
    // 250 rpm ahead of its wheels and the traction limit cut its throttle, a jolt; free of the
    // limit it ran away for some 12 steps. Engaged, it slips the torque over its stiffness, some
    // 2 rpm, and a step's rolling and air the clutch reads at the next.
    const rig = await inFirst(options, 0.3)
    const slips: number[] = []
    for (let s = 0; s < 30; s++) {
      rig.hold({ throttle: 1 }, PHYSICS_STEP)
      slips.push(Math.abs(clutchSlip(rig)))
    }
    assert.equal(rig.vehicle.gear, 1)
    const slip = maxOf(slips)
    assert.ok(slip < 10, `the engine turns with its wheels: ${slip} rpm apart at most (${slips})`)
  })

test('let go in first, the clutch holds the engine to its wheels as the pedal comes up', async () => {
  // Let go in 0.1 s, the engine's torque falls to its braking and the clutch follows it at once.
  // Jolt's clutch, its strength lowered to the torque meant, read the gap with the wrong sign and
  // opened for a step: the engine fell some 100 rpm below its wheels, then was pulled back at the
  // car's cost.
  const rig = await inFirst({}, 0)
  const slips: number[] = []
  for (let s = 0; s < 20; s++) {
    rig.hold({}, PHYSICS_STEP)
    slips.push(Math.abs(clutchSlip(rig)))
  }
  assert.equal(rig.vehicle.gear, 1)
  const slip = maxOf(slips)
  assert.ok(slip < 10, `the engine turns with its wheels: ${slip} rpm apart at most (${slips})`)
})

test('let go a second into a launch, the car is never shoved on: its engine falls back by its own braking', async () => {
  // An automatic launches as a torque converter does, its clutch slipping, the engine held at its
  // launch speed above its wheels (`vehicleSpec.ts` LAUNCH): let go, a converter hands the wheels
  // what the engine drives it with, and the engine falls back by its friction and pumping. Free to
  // close the gap within the step, the clutch drew the engine from 2,330 rpm onto its wheels as the
  // pedal lifted, at what the tyres took, and its spin shoved the car on by some 0.6 m/s, worked by
  // hand: the step the pedal is up and the next few gained speed.
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 1)
  assert.ok(clutchSlip(rig) > 500, `launching, its clutch slipping: ${clutchSlip(rig)} rpm`)
  const speeds: number[] = []
  for (let s = 0; s < 30; s++) {
    rig.hold({}, PHYSICS_STEP)
    speeds.push(rig.vehicle.speed)
  }
  // From the step before the pedal is up: the last the pedal still pressed.
  const up = Math.round(CAR.pedalTime / 2 / PHYSICS_STEP) - 2
  const gained = maxOf(speeds.slice(up + 1)) - speeds[up]
  assert.ok(gained < 0.01, `no shove once the pedal is up: ${gained} m/s gained`)
})

test('coasting, an automatic shifting down blips its engine up to its wheels by the time its clutch grips', async () => {
  // A road automatic's engine control blips the throttle through a shift down, so the engine meets
  // its wheels at the clutch in the lower gear as the clutch grips (`vehicleSpec.ts` COASTING):
  // after the switch's 0.5 s and the clutch's 0.3 s release. Left to the clutch, the car's engine
  // fell to its idle through the switch, its braking on, where its wheels asked 2,090 rpm in first,
  // and the clutch pulled it up at the car's cost, some 0.65 m/s, worked by hand. Landed over the
  // clutch's release alone, the switch's time left unread, it met its wheels 0.2 s before the clutch
  // could grip: a quarter second in, it had closed 0.83 of its gap, where landing as the clutch
  // grips closes 0.31. Its wheels in first below the engine's launch speed, a clutch that held the
  // engine at that speed whichever way never gripped there: ahead of its wheels it fell a step by
  // its braking, behind them it was thrown past them, and it ran 57 rpm below them.
  const rig = await vehicleRig('car')
  reachInGear(rig, kmh(90), 20)
  assert.equal(rig.vehicle.gear, 2)
  for (let s = 0; s < 30 * 60 && rig.vehicle.gear === 2; s++) rig.hold({}, PHYSICS_STEP)
  assert.equal(rig.vehicle.gear, 1, 'coasting, it shifts down into first')
  const from = -clutchSlip(rig)
  assert.ok(from > 300, `its engine below its wheels in first: ${from} rpm`)
  rig.hold({}, CAR.switchTime / 2)
  const closed = 1 - -clutchSlip(rig) / from
  assert.ok(closed > 0.15 && closed < 0.5, `a quarter second in, ${closed} of its gap closed`)
  rig.hold({}, CAR.switchTime / 2 + CAR.clutchReleaseTime + 2 * PHYSICS_STEP)
  const wheels = rig.vehicle.rpm - clutchSlip(rig)
  const off = Math.abs(clutchSlip(rig)) / wheels
  assert.ok(
    off < 0.02,
    `its clutch gripping, its engine at ${rig.vehicle.rpm} rpm, its wheels at ${wheels}`,
  )
})

test('shifted on the move, its clutch let up, a manual gearbox’s engine slips onto its wheels in the new gear and hands the car the spin it sheds', async () => {
  // Engaged, the clutch lets go once its gear is no longer the one it engaged in (`vehicleSpec.ts`
  // CLUTCH, `vehicleDrive.cpp` settleClutch): the engine goes on at its speed and the clutch slips
  // it onto the wheels in the new gear, a step at 0.3 of its grip shedding some 120 rpm, then
  // engages, angular momentum kept as a friction clutch keeps it. Held, the engine was set to the
  // new gear's speed within the step: from second into third at 15 m/s it fell some 710 rpm at
  // once, the 18 N·m·s of spin it shed lost where, handed through the clutch, they speed the car
  // up by some 0.16 m/s. Nothing slows the car but its clutch: no engine braking, rolling, air
  // drag nor wheel drag; let up to 0.3 of its grip, a driver's foot easing it, so that its tyres
  // take what it hands.
  const inertia = 0.24
  const rig = await vehicleRig('car', {
    gearbox: 'manual',
    engineInertia: inertia,
    engineBraking: 0,
    rollingResistance: 0,
    airDrag: 0,
    wheelDamping: 0,
  })
  for (let s = 0; s < 10 * 60 && rig.vehicle.speed < 15; s++)
    rig.hold({ throttle: 1, gear: 2 }, PHYSICS_STEP)
  rig.hold({ gear: 2 }, 0.5)
  assert.equal(rig.vehicle.gear, 2)
  assert.ok(Math.abs(clutchSlip(rig)) < 10, `engaged in second: ${clutchSlip(rig)} rpm apart`)
  const [from, speed] = [rig.vehicle.rpm, rig.vehicle.speed]
  assert.ok(speed >= 15, `rolls at ${speed} m/s`)
  // The engine's speed in third at the wheels' speed in second.
  const third = (from * CAR.gears[2]) / CAR.gears[1]
  rig.hold({ gear: 3, clutch: 0.3 }, PHYSICS_STEP)
  assert.equal(rig.vehicle.gear, 3)
  const shed = from - rig.vehicle.rpm
  assert.ok(
    shed > 0 && shed < 0.5 * (from - third),
    `a step after the shift, ${shed} rpm of the ${from - third} to third shed`,
  )
  // Its tyres grip back what spun their wheels past the road, the clutch slipping again while they
  // pull harder than it holds: two seconds settle it.
  rig.hold({ gear: 3, clutch: 0.3 }, 2)
  assert.ok(Math.abs(clutchSlip(rig)) < 10, `engaged in third: ${clutchSlip(rig)} rpm apart`)
  // The angular impulse the clutch took off the engine, `Ie·Δω`, through third gear's ratio at the
  // road moves the car and spins up its four wheels with it.
  const impulse = (inertia * (from - rig.vehicle.rpm) * TAU) / 60
  const road = (CAR.gears[2] * CAR.finalDrive) / MACHINES.car.radius
  const moved = MACHINES.car.mass + (4 * CAR.wheelInertia) / MACHINES.car.radius ** 2
  const handed = (impulse * road) / moved
  const gained = rig.vehicle.speed - speed
  assert.ok(
    Math.abs(gained - handed) < 0.1 * handed,
    `${gained} m/s gained, ${handed} handed through the clutch`,
  )
})

test('a car rolling free, nothing slowing it, keeps its speed: its body has no damping of its own', async () => {
  // What slows a vehicle is its tyres' rolling, the air and its engine (`vehicleSpec.ts` DRIVING),
  // each a real one's. A body's own linear damping, 0.01 of its speed a second, took 370 N off the
  // car at 90 km/h, more than the air: 5 s from 10 m/s, some 0.5 m/s lost. In first gear, its
  // engine unbraked, its wheels undamped, nothing rolling nor dragging.
  const free = {
    engineBraking: 0,
    rollingResistance: 0,
    airDrag: 0,
    wheelDamping: 0,
    coastBrake: 0,
  }
  const rig = await vehicleRig('car', free)
  reach(rig, 10, 5)
  rig.hold({}, CAR.pedalTime)
  assert.equal(rig.vehicle.gear, 1)
  const from = rig.vehicle.speed
  rig.hold({}, 5)
  const lost = from - rig.vehicle.speed
  assert.ok(Math.abs(lost) < 0.05, `${lost} m/s lost in 5 s from ${from} m/s`)
})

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
  // (`tractionLimit`), its friction clutch slipping at that (`vehicleDrive.cpp` clutchTorque). Held to the engine's whole torque, its own spin-up in it, the clutch handed
  // them some 22 % past it. Free of rolling resistance, air drag and engine braking, the car speeds
  // up by its rear tyres' push alone, less what spins up its front wheels (1 %) and what their
  // drag takes: their push over their peak grip under their load reads 0.8 and a little less; 0.82
  // leaves 2.5 % for the load the limit reads, the last step's, a step behind the load as the car
  // squats.
  const rig = await vehicleRig('car', { rollingResistance: 0, airDrag: 0, engineBraking: 0 })
  // The default tyre's peak, 1.2, met on stone, 0.7: the root of their product (`vehicles.cpp`
  // combineFriction).
  const peak = Math.sqrt(1.2 * 0.7)
  const shares: number[] = []
  let speed = rig.vehicle.speed
  for (let s = 0; s < 60; s++) {
    rig.hold({ throttle: 1 }, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = rig.vehicle.wheelStates
    const push = (MACHINES.car.mass * (rig.vehicle.speed - speed)) / PHYSICS_STEP
    speed = rig.vehicle.speed
    // Past the pedal's ramp (0.2 s).
    if (s >= 15) shares.push(push / (peak * (rearLeft.load + rearRight.load)))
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
  const atClutch = () => {
    const [, , rearLeft, rearRight] = car.vehicle.wheelStates
    const spin = (Math.abs(rearLeft.angularVelocity) + Math.abs(rearRight.angularVelocity)) / 2
    return (spin * CAR.reverse * CAR.finalDrive * 60) / TAU
  }
  const slip = Math.abs(car.vehicle.rpm - atClutch())
  assert.ok(slip < 10, `its clutch engaged: ${slip} rpm apart`)
  // The default tyre's peak met on stone, as above.
  const peak = Math.sqrt(1.2 * 0.7)
  const climbing = 9.81 * Math.sin(slope)
  const shares: number[] = []
  let speed = car.vehicle.speed
  for (let s = 0; s < 60; s++) {
    driveOn(rig, car, reverse, PHYSICS_STEP)
    const [, , rearLeft, rearRight] = car.vehicle.wheelStates
    const push = MACHINES.car.mass * ((speed - car.vehicle.speed) / PHYSICS_STEP + climbing)
    speed = car.vehicle.speed
    shares.push(push / (peak * (rearLeft.load + rearRight.load)))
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
