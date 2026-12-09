// How the kit's car slows and shifts under a player's keys, on the committed module
// (`vehicleSpec.ts` DRIVING, `vehicleDrive.cpp`): let go, it slows to a stop; its clutch holds the
// engine to its wheels as the pedal goes down or comes up; shifting down on the move, the engine
// blips up to its wheels; rolling free, its body has no damping of its own.
// Needs the module built with the vehicle sources (layout 35).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TAU } from '../../../../math/src/constants.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type {
  VehicleInput,
  VehicleOptions,
} from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { VEHICLE_SPECS } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import {
  clutchSlip,
  kmh,
  MACHINES,
  reach,
  UNLIMITED,
  vehicleRig,
  type VehicleRig,
} from './vehicles.fixture.ts'

const CAR = VEHICLE_SPECS.car
/** The steps the car's gearbox takes through a shift and its clutch to grip after it
 *  (`switchTime`, `clutchReleaseTime`). */
const SHIFT = Math.ceil((CAR.switchTime + CAR.clutchReleaseTime) / PHYSICS_STEP)

/** How far apart `rig`'s engine and wheels turned at the clutch at each of `steps` fixed steps
 *  driven with `input`, rpm, and the most. */
function slipsOver(rig: VehicleRig, input: Partial<VehicleInput>, steps: number) {
  const slips: number[] = []
  for (let s = 0; s < steps; s++) {
    rig.hold(input, PHYSICS_STEP)
    slips.push(Math.abs(clutchSlip(rig)))
  }
  return { slips, slip: maxOf(slips) }
}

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
  // its capacity (`vehicleSpec.ts` CLUTCH). The module's viscous clutch at its own strength,
  // 10 N·m·s, slipped by the engine's torque over it, and the traction limit, spinning the engine
  // up at its wheels' pace, kept open the gap each shift left: at 90 km/h in third at full
  // throttle the engine ran some 540 rpm past the wheels at the clutch, and let go it pushed the
  // car on, from 25.03 to 25.27 m/s in 83 ms. Engaged, it slips the torque over its strength, some
  // 2 rpm. Let go, the car speeds up only while the pedal lifts, in half of `pedalTime`.
  const rig = await vehicleRig('car')
  reachInGear(rig, kmh(90), 20)
  const { slip } = slipsOver(rig, { throttle: 1 }, 15)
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

/** Asserts `rig`, driven with `input` for `steps` fixed steps, stays in first, its engine turning
 *  with its wheels: under 10 rpm apart at every step. */
function heldInFirst(rig: VehicleRig, input: Partial<VehicleInput>, steps: number) {
  const { slip, slips } = slipsOver(rig, input, steps)
  assert.equal(rig.vehicle.gear, 1)
  assert.ok(slip < 10, `the engine turns with its wheels: ${slip} rpm apart at most (${slips})`)
}

for (const [limit, options] of [
  ['held to its tyres', {}],
  ['free of its tyres', UNLIMITED],
] as const)
  test(`floored in first, its throttle ${limit}, the clutch holds the engine to its wheels as the pedal goes down`, async () => {
    // A friction clutch engaged hands the wheels the engine's torque at once: the engine speeds up
    // with them (`vehicleSpec.ts` CLUTCH). The module's viscous clutch, reckoning the ground's
    // last impulse a torque outside a wheel free of the body, passed 0.082 of the engine's torque
    // in first and 0.917 of its own last a step: as the pedal went down in 0.2 s, the engine ran
    // some 250 rpm ahead of its wheels and the traction limit cut its throttle, a jolt; free of
    // the limit it ran away for some 12 steps. Engaged, it slips the torque over its stiffness,
    // some 2 rpm, and a step's rolling and air the clutch reads at the next.
    heldInFirst(await inFirst(options, 0.3), { throttle: 1 }, 30)
  })

test('let go in first, the clutch holds the engine to its wheels as the pedal comes up', async () => {
  // Let go in 0.1 s, the engine's torque falls to its braking and the clutch follows it at once.
  // The module's clutch, its strength lowered to the torque meant, read the gap with the wrong sign
  // and opened for a step: the engine fell some 100 rpm below its wheels, then was pulled back at
  // the car's cost.
  heldInFirst(await inFirst({}, 0), {}, 20)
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
