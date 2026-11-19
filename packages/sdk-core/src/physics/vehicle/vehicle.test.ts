import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../world/geometry/basic.ts'
import { Material } from '../../world/material/material.ts'
import { Mesh } from '../../world/object/mesh.ts'
import { Group, type Object3D } from '../../world/object/object3d.ts'
import { GRAVITY_PRESETS } from '../options.ts'
import { vehicle, Vehicle, type VehicleKind } from './vehicle.ts'
import { MAX_GEARS, TORQUE_POINTS } from './vehicleLayout.ts'
import { VEHICLE_SPECS, type VehicleSpec } from './vehicleSpec.ts'
import { VEHICLE_UNREAD_OPTIONS } from '../index.ts'
import { BIKE, FOUR, HULL, rig } from './vehicle.fixture.ts'
import { TAU } from '../../../../math/src/constants.ts'

test('each kind refuses what it cannot be made of', () => {
  const { body, wheels } = rig(FOUR)
  const make =
    (kind: VehicleKind, list: readonly Object3D[] = wheels, spec = {}) =>
    () =>
      vehicle[kind](body, { wheels: list, ...spec })
  assert.throws(make('motorcycle'), /two wheels/)
  assert.throws(make('car', wheels.slice(0, 2)), /three wheels or more/)
  assert.throws(make('tracked', wheels.slice(0, 3)), /two wheels or more on each side/)
  assert.throws(
    make('car', [...wheels, new Mesh(box(), new Material('meshStandard'))]),
    /children of its body/,
  )
  const hub = new Group()
  body.add(hub)
  assert.throws(make('car', [...wheels, hub]), /no bounds/)
  const gearCount = new RegExp(`1 to ${MAX_GEARS} gears`)
  const tooMany = Array.from({ length: MAX_GEARS + 1 }, (_, i) => MAX_GEARS + 1 - i)
  assert.throws(make('car', wheels, { gears: tooMany }), gearCount)
  assert.throws(make('car', wheels, { gears: [] }), gearCount)
  assert.throws(make('car', wheels, { torqueCurve: [] }), /torque curve/)
  const tooLong = Array.from({ length: TORQUE_POINTS + 1 }, () => [0, 1] as const)
  assert.throws(make('car', wheels, { torqueCurve: tooLong }), /torque curve/)
  assert.doesNotThrow(make('car'))
  assert.doesNotThrow(make('tracked'))
  // The fewest it takes: three wheels, one gear, one point of torque; as many as the module holds.
  assert.doesNotThrow(make('car', wheels.slice(0, 3), { gears: [1], torqueCurve: [[0, 1]] }))
  assert.doesNotThrow(
    make('car', wheels, {
      gears: Array.from({ length: MAX_GEARS }, (_, i) => MAX_GEARS - i),
      torqueCurve: Array.from({ length: TORQUE_POINTS }, (_, i) => [i / TORQUE_POINTS, 1] as const),
    }),
  )
})

test("a gearbox the module cannot run is refused by name, and the module's own is accepted", () => {
  const { body, wheels } = rig(FOUR)
  const make =
    (kind: VehicleKind, list: readonly Object3D[] = wheels, spec: Partial<VehicleSpec> = {}) =>
    () =>
      vehicle[kind](body, { wheels: list, ...spec })
  const refused = (spec: Partial<VehicleSpec>, name: RegExp) =>
    assert.throws(make('car', wheels, spec), name)
  refused({ gears: [2, 0] }, /gears above 0/)
  refused({ gears: [2, Infinity] }, /gears above 0/)
  refused({ reverse: -2.9 }, /reverse above 0/)
  refused({ finalDrive: 0 }, /finalDrive above 0/)
  refused({ clutch: 0 }, /clutch above 0/)
  refused({ shiftUpRPM: 2000, shiftDownRPM: 2000 }, /shiftDownRPM .* below shiftUpRPM/)
  refused({ shiftDownRPM: -1 }, /shiftDownRPM/)
  // The physics module's own bounds on its engine and gearbox, as its wheeled controller is made.
  refused({ shiftDownRPM: 0 }, /shiftDownRPM above 0/)
  refused({ shiftUpRPM: VEHICLE_SPECS.car.maxRPM }, /shiftUpRPM below maxRPM/)
  refused({ maxRPM: 5000 }, /shiftUpRPM below maxRPM/)
  refused({ maxRPM: Infinity }, /maxRPM above 0 and finite/)
  refused({ idleRPM: -1 }, /idleRPM of 0 or above/)
  refused({ idleRPM: 6500 }, /idleRPM .* up to maxRPM/)
  refused({ switchTime: -0.1 }, /switchTime of 0/)
  refused({ clutchReleaseTime: NaN }, /clutchReleaseTime of 0/)
  refused({ switchLatency: -1 }, /switchLatency of 0/)
  // The physics module's own gearbox: five gears, 0.5 / 0.3 / 0.5 s, 4000 and 2000 rpm; and none
  // at all in a shift.
  const moduleGearbox = { gears: [2.66, 1.78, 1.3, 1, 0.74], shiftUpRPM: 4000, shiftDownRPM: 2000 }
  assert.doesNotThrow(make('car', wheels, moduleGearbox))
  assert.doesNotThrow(
    make('car', wheels, { switchTime: 0, clutchReleaseTime: 0, switchLatency: 0 }),
  )
  assert.doesNotThrow(make('tracked', undefined, { switchTime: 0.2 }))
})

test('a tracked vehicle with fewer than two wheels on a side is refused', () => {
  for (const points of [
    [
      [1, -1],
      [1, 1],
      [1, 2],
      [-1, 0],
    ],
    [
      [1, 0],
      [-1, -1],
      [-1, 1],
      [-1, 2],
    ],
  ]) {
    const lopsided = rig(points)
    assert.throws(() => vehicle.tracked(lopsided.body, lopsided), /on each side/)
  }
})

test('the suspension must travel past the sag its ride frequency asks', () => {
  const { body, wheels } = rig(FOUR)
  const make = (spec: Partial<VehicleSpec>) => () => vehicle.car(body, { wheels, ...spec })
  // At 0.8 Hz a spring sags 9.81 / (2π 0.8)² = 0.39 m: 0.2 m of travel would leave the body on
  // its bump stops, 0.45 m holds it.
  assert.throws(make({ suspensionFrequency: 0.8 }), /sag.*0\.388 m/)
  assert.throws(make({ suspensionFrequency: 0 }), /suspensionTravel/)
  assert.doesNotThrow(make({ suspensionFrequency: 0.8, suspensionTravel: 0.45 }))
  // At 1 / 2π Hz the sag is g itself: a travel of exactly g rests on the stops.
  const frequency = 1 / TAU
  const g = GRAVITY_PRESETS.earth
  assert.throws(make({ suspensionFrequency: frequency, suspensionTravel: g }), /sag/)
  assert.doesNotThrow(make({ suspensionFrequency: frequency, suspensionTravel: g * 1.001 }))
})

test('each kind refuses an option it would ignore, saying why, and takes it where it is read', () => {
  const rigs = { car: rig(FOUR), motorcycle: rig(BIKE), tracked: rig(HULL) }
  const make = (kind: VehicleKind, option: Partial<VehicleSpec>) => () =>
    vehicle[kind](rigs[kind].body, { wheels: rigs[kind].wheels, ...option })
  const refused = (kind: VehicleKind, option: Partial<VehicleSpec>) => {
    const [name] = Object.keys(option)
    assert.throws(make(kind, option), (error: unknown) => {
      assert.ok(error instanceof RangeError)
      assert.match(error.message, new RegExp(`^A ${kind}: no ${name}: \\w`), 'and why')
      return true
    })
  }
  refused('car', { trackTurn: 0.5 })
  refused('car', { maxLean: 0.5 })
  refused('motorcycle', { drive: 'all' })
  refused('motorcycle', { trackTurn: 0.5 })
  refused('motorcycle', { antiRoll: 1 })
  refused('tracked', { clutch: 10 })
  refused('tracked', { drive: 'rear' })
  refused('tracked', { turnRadius: 5 })
  refused('tracked', { maxSteerAngle: 0.5 })
  refused('tracked', { steerGrip: 0.5 })
  refused('motorcycle', { steerGrip: 0.5 })
  refused('tracked', { antiRoll: 1 })
  refused('tracked', { maxLean: 0.5 })
  // Each taken by the kind that reads it.
  assert.doesNotThrow(make('car', { clutch: 10, drive: 'all', turnRadius: 5, antiRoll: 1 }))
  assert.doesNotThrow(make('motorcycle', { clutch: 2, turnRadius: 5, maxLean: 0.5 }))
  assert.doesNotThrow(make('car', { maxSteerAngle: 0.5, steerGrip: 0.5 }))
  assert.doesNotThrow(make('tracked', { trackTurn: 0.5 }))
})

test('the options each kind never reads are published, frozen, and each refused with its why', () => {
  const rigs = { car: rig(FOUR), motorcycle: rig(BIKE), tracked: rig(HULL) }
  // A value each option takes on a kind that reads it.
  const taken: Partial<VehicleSpec> = {
    ...{ trackTurn: 0.5, maxLean: 0.5, drive: 'all', antiRoll: 1 },
    ...{ clutch: 10, turnRadius: 5, maxSteerAngle: 0.5, steerGrip: 0.6, tractionLimit: 0.8 },
    antiLock: 0.1,
    ...{ leanFrequency: 2, leanDamping: 1, leanStiffness: 4000, leanDampingRate: 900 },
    ...{ leanIntegral: 1, leanIntegralDecay: 2, leanSmoothing: 0.5 },
    ...{ leanControl: false, leanSteerLimit: false },
    ...{ trackGrip: 2, trackSlide: 1, trackInertia: 50, trackDamping: 0.3 },
    ...{ trackBrakeTorque: 9000, limitedSlip: 2, centreLimitedSlip: 2 },
    ...{ brakeTorque: 1000, handbrakeTorque: 2000, wheelInertia: 1, wheelDamping: 0.1 },
    sprockets: [4, 5],
    antiRollBars: [{ left: 0, right: 1, stiffness: 1000 }],
    differentials: [{ left: 0, right: 1, ratio: 3, split: 0.5, limitedSlip: 2, torqueShare: 1 }],
    longitudinalGrip: [[0, 1]],
    lateralGrip: [[0, 1]],
  }
  assert.deepEqual(Object.keys(VEHICLE_UNREAD_OPTIONS), Object.keys(VEHICLE_SPECS))
  assert.ok(Object.isFrozen(VEHICLE_UNREAD_OPTIONS))
  for (const [kind, unread] of Object.entries(VEHICLE_UNREAD_OPTIONS)) {
    const { body, wheels } = rigs[kind as VehicleKind]
    assert.ok(Object.isFrozen(unread), kind)
    for (const [option, why] of Object.entries(unread)) {
      const value = taken[option as keyof VehicleSpec]
      assert.notEqual(value, undefined, `a value ${option} takes`)
      assert.throws(() => vehicle[kind as VehicleKind](body, { wheels, [option]: value }), {
        name: 'RangeError',
        message: `A ${kind}: no ${option}: ${why}.`,
      })
    }
  }
})

test('the options go over the kind’s machine; the input is clamped and handed on', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels, drive: 'all', turnRadius: 7 })
  assert.ok(car instanceof Vehicle)
  assert.deepEqual([car.kind, car.body, car.wheels], ['car', body, wheels])
  assert.notEqual(car.wheels, wheels, 'a list of its own')
  assert.deepEqual(car.spec, { ...VEHICLE_SPECS.car, drive: 'all', turnRadius: 7 })
  assert.ok(Object.isFrozen(car.spec))
  let heard = 0
  car._host = {
    drive: () => heard++,
    tune: () => {},
    meshOf: () => null,
    moves: () => false,
    readTyres: () => {},
  }
  const geared = { gear: 1, clutch: 1 }
  car.drive({ throttle: 2, brake: -1, steer: -3, handbrake: 1 as unknown as boolean })
  assert.deepEqual(car.input, { throttle: 1, brake: 0, steer: -1, handbrake: true, ...geared })
  car.drive({ throttle: Number.NaN, brake: 0.5, steer: 3, handbrake: false })
  assert.deepEqual(car.input, { throttle: 0, brake: 0.5, steer: 1, handbrake: false, ...geared })
  const last = { throttle: 0.25, brake: 1, steer: 0.75, handbrake: false }
  car.drive(last)
  assert.deepEqual(car.input, { ...last, ...geared })
  assert.equal(heard, 3)
})

test('a vehicle starts at rest, outside a simulation, and reads what the last step left', () => {
  const bike = rig(BIKE)
  const made = vehicle.motorcycle(bike.body, bike)
  assert.equal(made._id, -1)
  assert.deepEqual(made.input, {
    ...{ throttle: 0, brake: 0, steer: 0, handbrake: false },
    ...{ gear: 1, clutch: 1 },
  })
  assert.deepEqual([made.speed, made.rpm, made.gear, made.throttle, made.mass], [0, 0, 0, 0, 0])
  made.drive({ throttle: 1, brake: 0, steer: 0, handbrake: false })
  made._state(-4, 2500, -1, 0.75, 240, 1)
  assert.deepEqual(
    [made.speed, made.rpm, made.gear, made.throttle, made.mass],
    [-4, 2500, -1, 0.75, 240],
  )
  assert.equal(made.input.throttle, 1, 'the throttle applied is not the one asked')
  assert.equal(made._limiting, true, "the limiter's word")
  made._rest()
  assert.equal(made._limiting, false, 'none at rest')
})

test('a manual gear is held to the gearbox, a whole one; the clutch to [0, 1]; left out, kept', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels, gearbox: 'manual', reverseGears: [3, 2] })
  const released = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  const asked = (gear: number, clutch?: number) => {
    car.drive({ ...released, gear, clutch })
    return [car.input.gear, car.input.clutch]
  }
  assert.deepEqual(asked(3.7, 0.4), [3, 0.4])
  assert.deepEqual(asked(9, 2), [6, 1], 'its six gears, the clutch released')
  assert.deepEqual(asked(-5, -1), [-2, 0], 'its two reverse gears')
  assert.deepEqual(asked(Number.NaN), [0, 0], 'neutral, the clutch kept')
  car.drive(released)
  assert.deepEqual([car.input.gear, car.input.clutch], [0, 0], 'kept when left out')
})
