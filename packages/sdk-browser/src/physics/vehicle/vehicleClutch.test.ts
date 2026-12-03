// A friction clutch's bounds on the committed module (`vehicleDrive.cpp` clutchTorque,
// partClutch, settleClutch): it carries its capacity over a step at most, the tyres' pull on the
// engine through it among it; let go below the engine's idle it hands nothing as it parts; and an
// engine its wheels turn past its redline turns there, its angular momentum kept.
import { TAU } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { VEHICLE_SPECS } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import {
  driveOn,
  flatRig,
  MACHINES,
  placeVehicle,
  UNLIMITED,
  vehicleRig,
} from './vehicles.fixture.ts'

const CAR = VEHICLE_SPECS.car
/** The car's peak torque, N·m, its clutch's capacity 1.3 times it (`CLUTCH_RESERVE`), and its
 *  redline, rad/s. */
const PEAK = 475,
  CAPACITY = 1.3 * PEAK,
  REDLINE = (CAR.maxRPM * TAU) / 60
/** An engine speed in rad/s. */
const omega = (rpm: number) => (rpm * TAU) / 60
/** The car's full-throttle torque at `rpm`, N·m: its curve's (`torqueCurve`), held past its
 *  ends. */
function fullTorque(rpm: number) {
  const at = rpm / CAR.maxRPM,
    points = CAR.torqueCurve
  if (at <= points[0][0]) return PEAK * points[0][1]
  for (let k = 1; k < points.length; k++) {
    const [[x0, y0], [x1, y1]] = [points[k - 1], points[k]]
    if (at <= x1) return PEAK * (y0 + ((at - x0) / (x1 - x0)) * (y1 - y0))
  }
  return PEAK * points[points.length - 1][1]
}

test('through an automatic shift up the clutch carries no more than its capacity as it grips, its engine never behind its wheels', async () => {
  // Half throttle, free of the tyres' grip and of any engine braking: the engine drives by its
  // throttle, cut by the clutch's friction through the shift, and slows by its clutch alone — what
  // the clutch carried over a step is the engine's torque less its inertia by its slowing. Jolt's
  // switch takes 0.5 s, its clutch free, then grips over 0.3 s, its friction a step's share of
  // that each step: read here a step or two ahead, at most. Engaged on the engine still ahead of
  // its wheels, the clutch closed in one step the slip it took the tyres a step to pull back:
  // bound only at the next step, the car's carried several times its capacity, the engine dropped
  // onto its wheels at once, and the clutch let go again.
  const inertia = 0.25
  const rig = await vehicleRig('car', {
    ...UNLIMITED,
    maxTorque: PEAK,
    engineInertia: inertia,
    engineBraking: 0,
    shiftUpRPM: 3000,
    shiftDownRPM: 1000,
  })
  const steps: { rpm: number; gear: number; rear: number }[] = []
  for (let s = 0; s < 8 * 60; s++) {
    rig.hold({ throttle: 0.5 }, PHYSICS_STEP)
    const [, , left, right] = rig.vehicle.wheelStates
    const rear = left.angularVelocity + right.angularVelocity
    steps.push({ rpm: rig.vehicle.rpm, gear: rig.vehicle.gear, rear })
  }
  const shift = steps.findIndex((step) => step.gear === 2)
  assert.ok(shift > 0, 'it shifts up')
  // Each rear wheel's gearing in second, half of the open differential's.
  const second = (CAR.gears[1] * CAR.finalDrive) / 2
  for (let j = 1; j <= 30 + 18 + 30; j++) {
    const [then, now] = [steps[shift + j - 1], steps[shift + j]]
    const friction = Math.min(Math.max((j - 30) / 18, 0), 1)
    const slowing = (inertia * (omega(now.rpm) - omega(then.rpm))) / PHYSICS_STEP
    const carried = 0.5 * friction * fullTorque(then.rpm) - slowing
    const most = friction * CAPACITY
    assert.ok(carried <= most + 1, `step ${j}: ${carried} N·m past ${most}`)
    const behind = second * now.rear - omega(now.rpm)
    assert.ok(behind < 0.05, `step ${j}: the engine ${behind} rad/s behind its wheels`)
  }
})

test('a manual car braked gently in gear onto its idle lets its clutch go without a jolt, no wheel turning back nor locking', async () => {
  // Throttle let go, a light brake: the engine brakes the car through its gear down to its idle,
  // where its wheels would turn it slower — the clutch, engaged, lets go there, slipping by its
  // slip, none as it parts. Handed its capacity the way it carried, the car's clutch handed what
  // its tyres take the wrong way: in first at 2.6 m/s its engine thrown up 139 rpm, its driven
  // wheels −951 N·m, one turned back and locked, the car jolted by 0.13 m/s.
  for (const [gear, from] of [
    [1, 5],
    [2, 6],
  ]) {
    const rig = await vehicleRig('car', { gearbox: 'manual' })
    for (let s = 0; s < 10 * 60 && rig.vehicle.speed < from; s++)
      rig.hold({ throttle: 0.5, gear, clutch: 1 }, PHYSICS_STEP)
    assert.ok(rig.vehicle.speed >= from, `in gear ${gear} at ${rig.vehicle.speed} m/s`)
    const speeds: number[] = []
    let rolling = Infinity
    for (let s = 0; s < 6 * 60 && rig.vehicle.speed > 1; s++) {
      rig.hold({ brake: 0.15, gear, clutch: 1 }, PHYSICS_STEP)
      const speed = rig.vehicle.speed
      speeds.push(speed)
      // Its rear rims against the ground past a walk: braked gently, they roll.
      if (speed <= 1.5) continue
      for (const i of [2, 3]) {
        const rim = rig.vehicle.wheelStates[i].angularVelocity * MACHINES.car.radius
        rolling = Math.min(rolling, rim / speed)
      }
    }
    // Past the pedals' own travel, the change of the car's slowing from one step to the next.
    let jolt = 0
    for (let k = 20; k < speeds.length; k++)
      jolt = Math.max(jolt, Math.abs(speeds[k] - 2 * speeds[k - 1] + speeds[k - 2]))
    assert.ok(jolt < 0.03, `gear ${gear}: jolted by ${jolt} m/s in a step`)
    assert.ok(rolling > 0.8, `gear ${gear}: a rear rim rolled at ${rolling} of the car's speed`)
  }
})

test('a manual gearbox shifted down with its wheels past the redline keeps its drivetrain’s angular momentum as its clutch grips', async () => {
  // Off the ground, nothing slowing the wheels nor the engine but the clutch: at its redline in
  // second, shifted into first with the clutch let up, the wheels turn the engine past its redline
  // at the clutch, its fuel cut. Its clutch slips, then engages: the engine and the rear wheels
  // meet, `Ie·ωe + Σ Iwᵢ·ωᵢ / G₁` kept (`G₁` first gear's ratio to the wheels, each wheel taking
  // half of what the clutch hands). Held at its redline, the engine lost what the clutch handed it
  // past it, the wheels left some 6 % slower.
  const inertia = 0.25,
    wheel = 0.9
  const free = { engineInertia: inertia, wheelInertia: wheel, wheelDamping: 0, engineBraking: 0 }
  const rig = await flatRig()
  const car = placeVehicle(rig, 'car', { gearbox: 'manual', ...free }, [0, 40, 0])
  const rear = () => {
    const [, , left, right] = car.vehicle.wheelStates
    return (left.angularVelocity + right.angularVelocity) / 2
  }
  const [first, second] = [CAR.gears[0], CAR.gears[1]].map((ratio) => ratio * CAR.finalDrive)
  driveOn(rig, car, { throttle: 1, gear: 2, clutch: 1 }, 1.2)
  const before = rear()
  assert.ok(Math.abs(before * second - REDLINE) < 0.01 * REDLINE, `${before * second} rad/s`)
  driveOn(rig, car, { throttle: 1, gear: 1, clutch: 1 }, 0.5)
  const after = rear()
  // The drivetrain's angular momentum by the rear wheels' spin, before and after.
  const [was, is] = [second, first].map((engine) => inertia * engine + (2 * wheel) / first)
  const kept = (before * was) / is
  assert.ok(Math.abs(after / kept - 1) < 0.005, `the rear wheels at ${after} rad/s, ${kept} kept`)
  assert.ok(after * first > 1.02 * REDLINE, `the engine past its redline: ${after * first} rad/s`)
})
