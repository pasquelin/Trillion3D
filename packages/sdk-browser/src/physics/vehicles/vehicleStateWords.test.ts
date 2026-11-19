// What a vehicle's state tells of its engine and its body after a step, on the committed module
// (`vehicleLayout.ts` VEHICLE_STATE_WORDS, `vehicles.cpp` writeVehicles): the throttle its engine
// applied — the pedal as the foot pressed it, less what the traction limit cut —, and its body's
// mass as the simulation weighs it, the page's or its shape's by its density, and whether its
// limiter cut it. What the vehicle sounds hear an engine's load, weigh a knock and bounce the fuel
// cut by, a tracked vehicle's limiter read once its step turned the engine. Needs the module built
// with layout 39.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { SHAPE_DENSITY } from '../../../../sdk-core/src/physics/options.ts'
import { vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import {
  driveCar,
  flatRig,
  machineOf,
  MACHINES,
  UNLIMITED,
  vehicleRig,
} from './vehicles.fixture.ts'

test("the throttle applied follows the foot's press, and floored free of its grip, drives whole", async () => {
  const applied: number[] = []
  await driveCar(UNLIMITED, { throttle: 1 }, 0.5, (rig) => applied.push(rig.vehicle.throttle))
  assert.ok(applied[0] > 0 && applied[0] < 0.2, `pressed a step's worth first: ${applied[0]}`)
  assert.ok(applied.at(-1)! > 0.99, `floored once pressed: ${applied.at(-1)}`)
  assert.ok(maxOf(applied) <= 1, 'never past the full throttle')
})

test('floored from a standstill, the traction limit applies less throttle than the pedal asks', async () => {
  const applied: number[] = []
  await driveCar({}, { throttle: 1 }, 1, (rig) => {
    if (rig.vehicle.input.throttle === 1) applied.push(rig.vehicle.throttle)
  })
  const held = applied.slice(15)
  assert.ok(minOf(held) < 0.9, `held to the tyres' grip: ${minOf(held)}`)
  assert.ok(minOf(held) > 0, 'yet driving')
})

test('let go, the throttle applied falls to none; a tracked vehicle applies its pedal', async () => {
  const rig = await vehicleRig('car', UNLIMITED)
  rig.hold({ throttle: 1 }, 0.5)
  const released: number[] = []
  for (let s = 0; s < 60; s++) {
    rig.hold({}, 1 / 60)
    released.push(rig.vehicle.throttle)
  }
  assert.equal(minOf(released), 0, `released: ${minOf(released)}`)
  const tank = await vehicleRig('tracked')
  tank.hold({ throttle: 1 }, 0.5)
  assert.equal(tank.vehicle.throttle, 1)
})

test("the state weighs the body at the page's mass, or at its shape's by its density", async () => {
  const rig = await vehicleRig('car')
  const declared = MACHINES.car.mass
  assert.ok(Math.abs(rig.vehicle.mass / declared - 1) < 1e-4, `${rig.vehicle.mass} of ${declared}`)
  // A body of no mass given: its box, 1.8 × 0.5 × 4.4 m, weighed at its density.
  const flat = await flatRig()
  const { body, wheels, height } = machineOf('car')
  body.physics = {}
  body.position.set(0, height, 0)
  flat.scene.add(body)
  const car = vehicle.car(body, { wheels })
  flat.driven.add(car)
  flat.run(30)
  const boxMass = 1.8 * 0.5 * 4.4 * SHAPE_DENSITY
  assert.ok(car.mass > 0.99 * boxMass, `weighed by its density: ${car.mass} kg`)
})

test('floored in first to its redline, the state tells the limiter cuts; let go, it cuts none', async () => {
  const rig = await vehicleRig('car', { ...UNLIMITED, gearbox: 'manual' })
  const limiting: boolean[] = []
  for (let s = 0; s < 8 * 60; s++) {
    rig.hold({ throttle: 1, gear: 1, clutch: 1 }, 1 / 60)
    limiting.push(rig.vehicle._limiting)
  }
  assert.equal(limiting[0], false, 'below its redline, uncut')
  assert.ok(limiting.slice(-60).every(Boolean), 'held at its redline, cut')
  rig.hold({ gear: 1, clutch: 1 }, 0.5)
  assert.equal(rig.vehicle._limiting, false, 'let go')
})

test("a tracked vehicle's limiter is told at the revolutions its state tells, its step's own", async () => {
  // Jolt turns a tracked vehicle's engine within its step: read before, the limiter answered for
  // the step before, a step late reaching the redline and leaving it.
  const rig = await vehicleRig('tracked', { gearbox: 'manual' })
  const redline = Math.fround(rig.vehicle.spec.maxRPM)
  let limited = 0
  for (let s = 0; s < 8 * 60; s++) {
    rig.hold({ throttle: 1, gear: 1 }, 1 / 60)
    const atRedline = rig.vehicle.throttle > 0 && rig.vehicle.rpm >= redline
    assert.equal(rig.vehicle._limiting, atRedline, `step ${s}, at ${rig.vehicle.rpm} rpm`)
    if (atRedline) limited++
  }
  assert.ok(limited > 0, 'driven to its redline')
})
