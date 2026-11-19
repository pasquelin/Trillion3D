// A made vehicle's spec set again (`vehicle.set`, `vehicle.grip`): refused as `vehicle.*` refuses,
// told to its world in place or as a vehicle made again; and its wheels' states before any step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { vehicle, type Vehicle } from './vehicle.ts'
import { VEHICLE_SPECS } from './vehicleSpec.ts'
import type { VehicleAntiRollBar, VehicleDifferential } from './vehicleSpecParts.ts'
import { FOUR, HULL, rig } from './vehicle.fixture.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from './vehicleLayout.ts'
import { readTyres, rebuilds } from './vehicleHosted.ts'

/** The tunes `made` tells its world, each whether it makes the vehicle again, as the physics
 *  family reads it (`rebuilds`). */
function heard(made: Vehicle) {
  const told: boolean[] = []
  made._host = {
    drive: () => {},
    tune: (tuned, before) => told.push(rebuilds(before, tuned.spec, tuned.wheels.length)),
    meshOf: () => null,
    moves: () => false,
    readTyres: () => {},
  }
  return told
}

test('set goes over the spec and is told in place; a refused one leaves the vehicle as it was', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels, camber: 0.01 })
  const told = heard(car)
  car.set({ grip: 0.7, gearbox: 'manual', antiRoll: 0.5, toe: 0.02 })
  assert.deepEqual(car.spec, {
    ...VEHICLE_SPECS.car,
    ...{ camber: 0.01, grip: 0.7, gearbox: 'manual', antiRoll: 0.5, toe: 0.02 },
  })
  assert.ok(Object.isFrozen(car.spec))
  const before = car.spec
  assert.throws(() => car.set({ grip: -1 }), /A car: a grip of 0 or above/)
  assert.throws(() => car.set({ maxLean: 0.3 }), /A car: no maxLean/)
  assert.throws(() => car.set({ suspensionStiffness: 1e4 }), /and suspensionDampingRate together/)
  assert.throws(() => car.set({ reverse: 3, reverseGears: [2] }), /reverse or reverseGears/)
  assert.equal(car.spec, before, 'unchanged')
  assert.deepEqual(told, [false], 'one tune, in place')
})

test('its marks alone are the page’s: set alone they tell the physics nothing, set beside another field they are told with it', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels })
  const told = heard(car)
  const marks = { slideStart: 2, contactWidth: 0.9 }
  car.set({ marks })
  assert.deepEqual(car.spec.marks, marks, 'held in the spec')
  assert.deepEqual(told, [], 'no tune')
  assert.throws(() => car.set({ marks: { slideStart: -1 } }), RangeError)
  assert.deepEqual([car.spec.marks, told], [marks, []], 'a refused one changes nothing')
  car.set({ marks: { enabled: false }, tractionLimit: 0.6 })
  const off = { ...marks, enabled: false }
  assert.deepEqual([car.spec.marks, car.spec.tractionLimit], [off, 0.6], 'set over the held ones')
  assert.deepEqual(told, [false], 'one tune, in place')
})

test('its sound is set over the one it holds: turned off then on, it keeps its engine', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels, sound: { cylinders: 6, timbre: 0.8 } })
  car.set({ sound: { enabled: false } })
  assert.deepEqual(car.spec.sound, { cylinders: 6, timbre: 0.8, enabled: false }, 'off')
  car.set({ sound: { enabled: true } })
  assert.deepEqual(car.spec.sound, { cylinders: 6, timbre: 0.8, enabled: true }, 'on again')
  assert.ok(Object.isFrozen(car.spec.sound), 'and frozen')
})

test('its marks are held as they were checked: the page changing its own object after changes nothing', () => {
  // Held by reference, a page's object changed after `set` handed the marks a contact width of 0
  // and a full slide at its start, never checked: the marks divide by both.
  const { body, wheels } = rig(FOUR)
  const given = { slideStart: 2, contactWidth: 0.9 }
  const car = vehicle.car(body, { wheels, marks: given })
  Object.assign(given, { contactWidth: 0 })
  assert.deepEqual(car.spec.marks, { slideStart: 2, contactWidth: 0.9 }, 'as made')
  const marks = { slideStart: 2, slideFull: 4 }
  car.set({ marks })
  Object.assign(marks, { slideFull: 2, contactWidth: 0 })
  assert.deepEqual(car.spec.marks, { slideStart: 2, contactWidth: 0.9, slideFull: 4 }, 'as set')
  assert.ok(Object.isFrozen(car.spec.marks), 'and frozen')
  assert.throws(() => car.set({ marks: 'none' as never }), /marks is an object/)
})

test('its lists and objects are held as they were checked: the page changing its own after changes nothing', () => {
  // Held by reference, a page's `gears` lengthened after `set` handed the gearbox more gears than
  // it holds, never checked; a curve, a differential, a wheel's own spec the same.
  const { body, wheels } = rig(FOUR)
  const torqueCurve: [number, number][] = [
    [0, 1],
    [1, 0.8],
  ]
  const car = vehicle.car(body, { wheels, torqueCurve })
  torqueCurve[1][1] = -5
  assert.deepEqual(car.spec.torqueCurve, [
    [0, 1],
    [1, 0.8],
  ])
  const gears = [3, 2, 1]
  const differentials = [
    { left: 0, right: 1, ratio: 3.42, split: 0.5, limitedSlip: 1.4, torqueShare: 1 },
  ]
  const wheelSpecs = [{ grip: 0.9 }]
  car.set({ gears, differentials, wheelSpecs })
  for (let k = 0; k < 20; k++) gears.push(1)
  differentials[0].right = 9
  wheelSpecs[0].grip = -1
  assert.deepEqual(car.spec.gears, [3, 2, 1], 'as set')
  assert.equal(car.spec.differentials?.[0].right, 1)
  assert.equal(car.spec.wheelSpecs[0].grip, 0.9)
  for (const held of [car.spec.gears, car.spec.torqueCurve[1], car.spec.differentials?.[0]])
    assert.ok(Object.isFrozen(held), 'and frozen')
  // The machines every vehicle starts from are frozen whole: a page's change to one vehicle's
  // `spec.gears` would have reached every other.
  assert.ok(
    Object.isFrozen(VEHICLE_SPECS.car.gears) && Object.isFrozen(VEHICLE_SPECS.car.torqueCurve[0]),
  )
  assert.ok(Object.isFrozen(vehicle.car(body, { wheels }).spec.gears))
})

test('a differential or a bar given only its wheels takes its declared defaults; without its wheels it is refused', () => {
  // A scene's or a tool's JSON gives an item by its wheels alone: refused field by field, it was
  // never made, every default its declaration names (`VehicleDifferential`, `VehicleAntiRollBar`).
  const { body, wheels } = rig(FOUR)
  const differentials = [{ left: 2, right: 3 } as VehicleDifferential]
  const antiRollBars = [{ left: 0, right: 1 } as VehicleAntiRollBar]
  const car = vehicle.car(body, { wheels, differentials, antiRollBars })
  const ratio = VEHICLE_SPECS.car.finalDrive
  const own = { left: 2, right: 3, ratio, split: 0.5, limitedSlip: 1.4, torqueShare: 1 }
  assert.deepEqual(car.spec.differentials, [own])
  assert.deepEqual(car.spec.antiRollBars, [{ left: 0, right: 1, stiffness: 32600 }])
  car.set({ differentials: [{ left: 2, right: 3, split: 0.3 } as VehicleDifferential] })
  assert.deepEqual(car.spec.differentials, [{ ...own, split: 0.3 }], 'set, its own over them')
  const wheelless = [{ ratio: 3 } as VehicleDifferential]
  assert.throws(() => car.set({ differentials: wheelless }), /a differential on a wheel or two/)
  const barless = [{ stiffness: 1e4 } as VehicleAntiRollBar]
  assert.throws(() => car.set({ antiRollBars: barless }), /antiRollBars on two wheels/)
})

test("a wheel's size, travel or axis, or a track's sprocket, makes the vehicle again", () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels })
  const told = heard(car)
  car.set({ suspensionTravel: 0.25 })
  car.set({ wheelRadius: 0.35 })
  car.set({ wheelSpecs: [{}, {}, { wheelWidth: 0.3 }] })
  car.set({ wheelSpecs: [{}, {}, { wheelWidth: 0.3, grip: 0.5 }] })
  car.set({ suspensionDirection: [0.1, -1, 0] })
  car.set({ suspensionDirection: [0.1, -1, 0], steeringAxis: [0, 1, 0.1] })
  assert.deepEqual(told, [true, true, true, false, true, false])
  const hull = rig(HULL)
  const tank = vehicle.tracked(hull.body, hull)
  const tracks = heard(tank)
  tank.set({ sprockets: [0, 1] })
  tank.set({ sprockets: [0, 1], trackGrip: 2 })
  assert.deepEqual(tracks, [true, false])
})

test('grip reads and sets the spec’s live scale', () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels })
  const told = heard(car)
  assert.equal(car.grip, 1)
  car.grip = 0.7
  assert.deepEqual([car.grip, car.spec.grip, told], [0.7, 0.7, [false]])
  assert.throws(() => (car.grip = -0.5), RangeError)
  assert.equal(car.grip, 0.7)
})

test("each wheel's state is at rest outside a simulation, read from a step's words when the page reads it, and at rest again once it leaves one", () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels })
  const rest = {
    ...{ onGround: false, compression: 0, longitudinalSlip: 0, lateralSlip: 0 },
    ...{ angularVelocity: 0, contactBody: null, load: 0, slideAlong: 0, slideAcross: 0 },
    groundMaterial: -1,
  }
  assert.equal(car.wheelStates.length, 4)
  for (const state of car.wheelStates) {
    const { contactPoint, contactNormal, ...others } = state
    assert.deepEqual(others, rest)
    assert.deepEqual(
      [contactPoint.toArray(), contactNormal.toArray()],
      [
        [0, 0, 0],
        [0, 0, 0],
      ],
    )
  }
  // A step's tyres, its first wheel on the ground at (1, 2, 3), on the body of engine id 7.
  const named: number[] = []
  const meshOf = (id: number) => (named.push(id), body)
  car._host = {
    drive() {},
    tune() {},
    meshOf,
    moves: () => false,
    // As the physics family reads them (`vehicleHosted.ts`).
    readTyres: (tyres, words, floats) => readTyres(tyres, words, floats, meshOf),
  }
  const words = new Uint32Array(2 + 4 * WHEEL_TYRE_WORDS),
    floats = new Float32Array(words.buffer)
  floats.set([1, 0.5], 2 + WHEEL_TYRE_AT.onGround)
  floats.set([1, 2, 3], 2 + WHEEL_TYRE_AT.contactPoint)
  words[2 + WHEEL_TYRE_AT.contactBody] = 7
  // Its ground: a normal, a load, its slides along and across, a terrain's second material.
  floats.set([0, 1, 0, 3600, 2.5, -0.75, 1], 2 + WHEEL_TYRE_AT.normalX)
  for (let i = 1; i < 4; i++) words[2 + i * WHEEL_TYRE_WORDS + WHEEL_TYRE_AT.contactBody] = ~0
  car._noteTyres(words, 2)
  words.fill(0)
  assert.deepEqual(named, [], 'a step read no tyre the page did not read')
  const [first] = car.wheelStates
  assert.deepEqual(
    [first.onGround, first.compression, first.contactPoint.toArray(), first.contactBody],
    [true, 0.5, [1, 2, 3], body],
    'its words as the step wrote them',
  )
  assert.deepEqual(
    [first.contactNormal.toArray(), first.load, first.slideAlong, first.slideAcross],
    [[0, 1, 0], 3600, 2.5, -0.75],
    'its ground as the step wrote it',
  )
  assert.equal(first.groundMaterial, 1)
  assert.deepEqual([car.wheelStates[1].contactBody, named], [null, [7]], 'read once')
  car._state(10, 3000, 2, 1, 1500, 1)
  car._rest()
  assert.deepEqual([car.speed, car.rpm, car.gear, car.throttle, car.mass], [0, 0, 0, 0, 0])
  const { contactPoint, contactNormal, ...left } = car.wheelStates[0]
  assert.deepEqual(
    [left, contactPoint.toArray(), contactNormal.toArray()],
    [rest, [0, 0, 0], [0, 0, 0]],
  )
  assert.equal(car.wheelStates[0].contactPoint, contactPoint, 'the same point, set in place')
  assert.equal(car.wheelStates[0].contactNormal, contactNormal, 'the same normal, set in place')
})
