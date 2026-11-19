// The driven axles of heavier machines than the kit's car, on the committed module: a truck's
// driven tyres solved together with its engine, its clutch engaged (`vehicleDrive.cpp`
// solveDriven), and the centre limited slip of a 6×6 sharing what it moves between three
// differentials as the physics module's own law does (`readSplit`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VehicleOptions } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { flatRig, placeMachine, RELEASED, type Machine } from './vehicles.fixture.ts'

/** An axle of a truck's at `z`, its tyres 0.52 m in radius and `width` wide. */
const truckAxle = (z: number, width: number) =>
  [-1, 1].map((x) => [x, -0.9, z, 0.52, width] as const)
/** A 4×2 rigid truck of 18 t laden, on 315/80 R22.5 tyres, 0.52 m rolling (the size's standard
 *  dimensions), its wheelbase 4.8 m, singles in front and twin tyres at the driven rear. */
const TRUCK: Machine = {
  size: [2.5, 1.2, 7],
  mass: 18000,
  wheels: [...truckAxle(-2.4, 0.32), ...truckAxle(2.4, 0.62)],
}
/** A wheel turning with `wheelInertia`, kg·m². */
const turning = (wheelInertia: number) => ({ wheelInertia })
/** Its engine and driveline. A 13-litre diesel of 2,500 N·m from 1,000 to 1,400 rpm, idling at 600
 *  and governed at 2,100. Its crank, flywheel and clutch turn with 3.5 kg·m²: through the truck's
 *  first gear that is 27 t at its tyres' radius, a mass factor of 2.5, a heavy truck's in first.
 *  A 12-speed automated gearbox, 14.93 to a direct twelfth, on a 3.08 axle: first gear 46 to its
 *  wheels. A tyre of 58 kg on its steel rim of 33 kg turns with 15 kg·m² at the axle, the hub's
 *  and the drum's with it; a twin pair, 30. Its engine `a = Ie·g²/Iw` in first is 62: solved one
 *  after the other, its driven tyres left 72 % of its pull on the first after the module's 10
 *  velocity steps. A truck tyre rolls at 0.006 of its load; its frontal area 8.5 m² at a drag
 *  coefficient of 0.6. */
const TRUCK_SPEC: Partial<VehicleOptions> = {
  maxTorque: 2500,
  engineInertia: 3.5,
  idleRPM: 600,
  maxRPM: 2100,
  torqueCurve: [
    [600 / 2100, 0.7],
    [1000 / 2100, 1],
    [1400 / 2100, 1],
    [1, 0.75],
  ],
  gears: [14.93, 11.64, 9.02, 7.04, 5.64, 4.4, 3.39, 2.64, 2.05, 1.6, 1.28, 1],
  reverse: 13.1,
  finalDrive: 3.08,
  shiftUpRPM: 1600,
  shiftDownRPM: 1000,
  turnRadius: 9,
  rollingResistance: 0.006,
  airDrag: (0.5 * 1.2 * 0.6 * 8.5) / 18000,
  wheelSpecs: [turning(15), turning(15), turning(30), turning(30)],
}

test('a 4×2 truck at full throttle grips on both driven tyres alike, and its gearbox shifts up', async () => {
  const rig = await flatRig()
  const truck = placeMachine(rig, TRUCK, TRUCK_SPEC)
  rig.run(90)
  truck.vehicle.drive({ ...RELEASED, throttle: 1 })
  // Past a walk, where a slip is read against the ground's speed: launched as a torque converter
  // does below 1 m/s in first, its clutch then engaged, its engine turning with its wheels.
  let most = 0,
    apart = 0
  for (let s = 0; s < 240; s++) {
    rig.run(1)
    if (truck.vehicle.speed < 1) continue
    const [left, right] = [2, 3].map((i) => truck.vehicle.wheelStates[i].longitudinalSlip)
    most = Math.max(most, left, right)
    apart = Math.max(apart, Math.abs(left - right))
  }
  assert.ok(most < 0.05, `its driven tyres slip up to ${most}`)
  assert.ok(apart < 0.02, `one slips ${apart} past the other`)
  // A tyre past a slip of 0.1 spins, and the gearbox shifts up no more.
  const { gear, speed } = truck.vehicle
  assert.ok(gear >= 3, `in gear ${gear} at ${speed} m/s`)
})

/** An axle of a 6×6's at `z`. */
const sixAxle = (z: number) => [-1, 1].map((x) => [x, -0.7, z, 0.45, 0.4] as const)
/** A 6×6 of 3 t on three axles 2.5 m apart. */
const SIX: Machine = {
  size: [2.5, 1, 7.5],
  mass: 3000,
  wheels: [...sixAxle(-2.5), ...sixAxle(0), ...sixAxle(2.5)],
}
/** Each axle's ratio: the front one's 1.2 times the others', so that it turns its input faster. */
const AXLES = [4.8, 4, 4]
/** Each axle's own differential, open, a third of the engine's torque each. */
const OPEN = { split: 0.5, limitedSlip: Infinity, torqueShare: 1 / 3 }

test('a 6×6’s centre limited slip hands what it takes from its fastest axle to the two others alike', async () => {
  // Off the ground, its clutch slipping at 0.03 of its grip: each differential's input turns
  // apart, the front one's fastest, its shaft held to the others' by the centre's frictions
  // (`centreLimitedSlip` 1.4). The physics module's law hands what it takes from the faster to
  // the slower by how much slower each turns: the two rear axles, alike, alike. Handed all to the
  // slowest alone, the two took it in turn, a step each, their shafts apart by what it moved.
  const rig = await flatRig()
  const differentials = AXLES.map((ratio, k) => ({ left: 2 * k, right: 2 * k + 1, ratio, ...OPEN }))
  const options = { gearbox: 'manual', differentials, wheelInertia: 2 } as const
  const six = placeMachine(rig, SIX, options, [0, 30, 0])
  six.vehicle.drive({ ...RELEASED, throttle: 1, gear: 1, clutch: 0.03 })
  let apart = 0,
    held = 0
  for (let s = 0; s < 60; s++) {
    rig.run(1)
    if (s < 15) continue
    const spins = six.vehicle.wheelStates.map((wheel) => wheel.angularVelocity)
    const input = (k: number) => (AXLES[k] * (spins[2 * k] + spins[2 * k + 1])) / 2
    const [front, middle, rear] = [input(0), input(1), input(2)]
    apart = Math.max(apart, Math.abs(middle - rear) / middle)
    held = Math.max(held, front / middle)
  }
  assert.ok(apart < 1e-3, `the rear axles' inputs ${apart} of their speed apart`)
  // Open, the front input would turn 1.44 times the others: its ratio, and its share's gearing.
  assert.ok(held > 1 && held < 1.3, `the front input at ${held} times the middle one's`)
})
