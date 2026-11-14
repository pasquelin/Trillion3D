import test from 'node:test'
import assert from 'node:assert/strict'
import { vehicle } from './vehicle.ts'
import { WHEEL_AT, WHEEL_ROLE } from './vehicleLayout.ts'
import { VEHICLE_SPECS } from './vehicleSpec.ts'
import { wheelsOf } from './vehicleWheels.ts'
import { BIKE, FOUR, HULL, rig, roles } from './vehicle.fixture.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'

const { steers, driven, handbrake, sprocket } = WHEEL_ROLE

test('a car’s forward wheels steer, its `drive` wheels drive, the handbrake holds the rear', () => {
  const { body, wheels } = rig(FOUR)
  const rear = wheelsOf(vehicle.car(body, { wheels }))
  assert.deepEqual(roles(rear.words), [steers, steers, handbrake | driven, handbrake | driven])
  const all = wheelsOf(vehicle.car(body, { wheels, drive: 'all' }))
  assert.deepEqual(roles(all.words), [
    steers | driven,
    steers | driven,
    handbrake | driven,
    handbrake | driven,
  ])
  const front = wheelsOf(vehicle.car(body, { wheels, drive: 'front' }))
  assert.deepEqual(roles(front.words), [steers | driven, steers | driven, handbrake, handbrake])
  // Centre, radius and width in the body's frame, its scale applied.
  body.scale.set(2, 2, 2)
  const first = wheelsOf(vehicle.car(body, { wheels })).words[0].slice(0, 5)
  assert.deepEqual(
    first.map((n) => +n.toFixed(6)),
    [-1.6, -0.6, -2.5, 0.6, 0.4],
  )
})

test('the middle of the wheelbase splits front from rear, wherever the axles stand', () => {
  // Axles at z 1 and 3, and a fifth wheel in the middle: it is a rear one.
  const { body, wheels } = rig([
    [-1, 1],
    [1, 1],
    [-1, 3],
    [1, 3],
    [0, 2],
  ])
  const car = wheelsOf(vehicle.car(body, { wheels }))
  const back = handbrake | driven
  assert.deepEqual(roles(car.words), [steers, steers, back, back, back])
  // A three-wheeler driven at the front: the middle wheel is a rear one, undriven.
  const trike = rig([
    [0, 1],
    [-1, 2],
    [1, 3],
  ])
  const front = wheelsOf(vehicle.car(trike.body, { wheels: trike.wheels, drive: 'front' }))
  assert.deepEqual(roles(front.words), [steers | driven, handbrake, handbrake])
})

test('the steered wheels’ lock is the angle the turning radius asks of the wheelbase', () => {
  const { turnRadius } = VEHICLE_SPECS.car
  for (const wheelbase of [2, 2.5]) {
    const { body, wheels } = rig(FOUR.map(([x, z]) => [x, (Math.sign(z) * wheelbase) / 2]))
    const { maxSteer } = wheelsOf(vehicle.car(body, { wheels }))
    assert.ok(Math.abs(Math.sin(maxSteer) * turnRadius - wheelbase) < 1e-9, `${wheelbase} m`)
  }
  // A wheelbase longer than the radius locks at a right angle.
  const { body, wheels } = rig(FOUR.map(([x, z]) => [x, z * 4]))
  assert.equal(wheelsOf(vehicle.car(body, { wheels, turnRadius: 2 })).maxSteer, HALF_PI)
})

test('maxSteerAngle is the lock itself, in place of the turning radius; out of (0, π/2) or beside it, refused', () => {
  const { body, wheels } = rig(FOUR)
  for (const angle of [0.1, 0.5, 1.2]) {
    const car = vehicle.car(body, { wheels, maxSteerAngle: angle })
    assert.equal(wheelsOf(car).maxSteer, angle)
  }
  const make = (options: object) => () => vehicle.car(body, { wheels, ...options })
  for (const bad of [0, -0.1, HALF_PI, 2, NaN, Infinity])
    assert.throws(make({ maxSteerAngle: bad }), /maxSteerAngle in \(0, π\/2\)/)
  assert.throws(
    make({ maxSteerAngle: 0.5, turnRadius: 5 }),
    /turnRadius or maxSteerAngle, not both/,
  )
  const bike = rig(BIKE)
  assert.equal(
    wheelsOf(vehicle.motorcycle(bike.body, { ...bike, maxSteerAngle: 0.4 })).maxSteer,
    0.4,
  )
})

test('a motorcycle drives its rear wheel; a tracked vehicle its rearmost wheel on each side', () => {
  const bike = rig(BIKE)
  assert.deepEqual(roles(wheelsOf(vehicle.motorcycle(bike.body, bike)).words), [
    steers,
    driven | handbrake,
  ])
  const hull = rig(HULL)
  assert.deepEqual(roles(wheelsOf(vehicle.tracked(hull.body, hull)).words), [
    0,
    0,
    0,
    0,
    sprocket,
    sprocket,
  ])
  // Tracks of their own lengths: each side's rearmost, the middle wheel on the right.
  const uneven = rig([
    [-1, -2],
    [-1, 1],
    [0, -1],
    [0, 3],
  ])
  assert.deepEqual(roles(wheelsOf(vehicle.tracked(uneven.body, uneven)).words), [
    0,
    sprocket,
    0,
    sprocket,
  ])
  // Two wheels at one place: both the front, both the rear; the lock of no wheelbase is none.
  const stacked = rig([
    [0, 2],
    [0, 2],
  ])
  const both = wheelsOf(vehicle.motorcycle(stacked.body, stacked))
  assert.deepEqual(roles(both.words), [handbrake | driven, handbrake | driven])
  assert.equal(both.maxSteer, 0)
})

test("a wheel's own fields are its own; the vehicle's lock steers its steered wheels alone", () => {
  const { body, wheels } = rig(FOUR)
  const made = vehicle.car(body, {
    ...{ wheels, maxSteerAngle: 0.5, toe: 0.01, wheelInertia: 1.5 },
    wheelSpecs: [{ toe: -0.02 }, {}, { maxSteerAngle: -0.15 }, { wheelInertia: 2 }],
  })
  const { words } = wheelsOf(made)
  const read = (at: number) => words.map((wheel) => +wheel[at].toFixed(6))
  assert.deepEqual(read(WHEEL_AT.maxSteerAngle), [0.5, 0.5, -0.15, 0], 'a rear counter-steers')
  assert.deepEqual(read(WHEEL_AT.toe), [-0.02, 0.01, 0.01, 0.01])
  assert.deepEqual(read(WHEEL_AT.wheelInertia), [1.5, 1.5, 1.5, 2])
  // A tracked vehicle steers by its tracks: no wheel has a lock.
  const hull = rig(HULL)
  const tracked = wheelsOf(vehicle.tracked(hull.body, hull))
  assert.equal(tracked.maxSteer, 0)
  assert.ok(tracked.words.every((wheel) => wheel[WHEEL_AT.maxSteerAngle] === 0))
})
