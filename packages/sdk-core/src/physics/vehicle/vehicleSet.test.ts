// A made vehicle's spec set again (`vehicle.set`, `vehicle.grip`): refused as `vehicle.*` refuses,
// told to its world in place or as a vehicle made again; and its wheels' states before any step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { vehicle, type Vehicle } from './vehicle.ts'
import { VEHICLE_SPECS } from './vehicleSpec.ts'
import { FOUR, HULL, rig } from './vehicle.fixture.ts'

/** The tunes `made` tells its world, each whether it makes the vehicle again. */
function heard(made: Vehicle) {
  const told: boolean[] = []
  made._host = { drive: () => {}, tune: (_, rebuild) => told.push(rebuild) }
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

test("each wheel's state is at rest outside a simulation, and again once it leaves one", () => {
  const { body, wheels } = rig(FOUR)
  const car = vehicle.car(body, { wheels })
  const rest = {
    ...{ onGround: false, compression: 0, longitudinalSlip: 0, lateralSlip: 0 },
    ...{ angularVelocity: 0, contactBody: null },
  }
  assert.equal(car.wheelStates.length, 4)
  for (const state of car.wheelStates) {
    const { contactPoint, ...others } = state
    assert.deepEqual(others, rest)
    assert.deepEqual(contactPoint.toArray(), [0, 0, 0])
  }
  const [first] = car._tyres
  first.onGround = true
  first.compression = 0.5
  first.contactPoint.set(1, 2, 3)
  first.contactBody = body
  car._state(10, 3000, 2)
  car._rest()
  assert.deepEqual([car.speed, car.rpm, car.gear], [0, 0, 0])
  const { contactPoint, ...left } = car.wheelStates[0]
  assert.deepEqual([left, contactPoint.toArray()], [rest, [0, 0, 0]])
  assert.equal(car.wheelStates[0].contactPoint, contactPoint, 'the same point, set in place')
})
