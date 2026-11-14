// The engine's absolute torque and the wheels' sizes a vehicle is given (`maxTorque`,
// `wheelRadius`, `wheelWidth`), as the VEHICLE command carries them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, type Object3D } from '../../world/object/object3d.ts'
import { vehicle, type VehicleOptions } from './vehicle.ts'
import { VEHICLE_AT, WHEEL_AT } from './vehicleLayout.ts'
import { FOUR, rig, vehicleWords } from './vehicle.fixture.ts'

/** The absolute peak torque's word. */
const MAX_TORQUE_WORD = VEHICLE_AT.maxTorque

/** The VEHICLE command of a car on the fixture's four wheels made with `options`, read. */
function carWords(
  options: Partial<VehicleOptions> = {},
  wheels: { body: Object3D; wheels: readonly Object3D[] } = rig(FOUR),
) {
  return vehicleWords(vehicle.car(wheels.body, { wheels: wheels.wheels, ...options }))
}
/** The radius and width of each wheel the words carry. */
const sizes = ({ wheels }: ReturnType<typeof carWords>) =>
  wheels.map((wheel) =>
    [wheel[WHEEL_AT.radius], wheel[WHEEL_AT.width]].map((n) => Math.round(n * 1e6) / 1e6),
  )

test('maxTorque has its own word; left out, 0 and the module weighs it', () => {
  assert.equal(carWords({ maxTorque: 475 }).floats[MAX_TORQUE_WORD], 475)
  assert.equal(carWords().floats[MAX_TORQUE_WORD], 0)
})

test('wheelRadius and wheelWidth size every wheel in place of its bounds', () => {
  assert.deepEqual(sizes(carWords()), new Array(4).fill([0.3, 0.2]), 'read from the bounds')
  assert.deepEqual(sizes(carWords({ wheelRadius: 0.45 })), new Array(4).fill([0.45, 0.2]))
  assert.deepEqual(sizes(carWords({ wheelWidth: 0.35 })), new Array(4).fill([0.3, 0.35]))
})

test('a wheel with no geometry is a wheel once both its sizes are given', () => {
  const { body, wheels } = rig(FOUR)
  const hubs = wheels.map((wheel) => {
    const hub = new Group()
    hub.position.copy(wheel.position)
    body.add(hub)
    return hub
  })
  const make = (options: Partial<VehicleOptions>) => () =>
    vehicle.car(body, { wheels: hubs, ...options })
  assert.throws(make({}), /no bounds/)
  assert.throws(make({ wheelRadius: 0.4 }), /no bounds/)
  assert.throws(make({ wheelWidth: 0.2 }), /no bounds/)
  const words = carWords({ wheelRadius: 0.4, wheelWidth: 0.25 }, { body, wheels: hubs })
  assert.deepEqual(sizes(words), new Array(4).fill([0.4, 0.25]))
})

test('a size not above 0, and an absolute torque beside a torque per kilogram, are refused', () => {
  const { body, wheels } = rig(FOUR)
  const make = (options: Partial<VehicleOptions>) => () => vehicle.car(body, { wheels, ...options })
  for (const bad of [-1, NaN, Infinity]) {
    assert.throws(make({ maxTorque: bad }), /maxTorque of 0 or above/)
  }
  for (const bad of [0, -1, NaN, Infinity]) {
    assert.throws(make({ wheelRadius: bad }), /wheelRadius above 0/)
    assert.throws(make({ wheelWidth: bad }), /wheelWidth above 0/)
  }
  assert.throws(make({ maxTorque: 400, torquePerKg: 0.3 }), /torquePerKg or maxTorque, not both/)
  assert.doesNotThrow(make({ maxTorque: 400, wheelRadius: null, wheelWidth: null }))
})

test('maxTorque 0 is no drive: the very words of torquePerKg 0', () => {
  const none = carWords({ maxTorque: 0 }).floats
  assert.deepEqual(none, carWords({ torquePerKg: 0 }).floats)
  assert.equal(none[MAX_TORQUE_WORD], 0)
  assert.notDeepEqual(none, carWords().floats, 'the car drives otherwise')
  assert.throws(
    () => carWords({ maxTorque: 0, torquePerKg: 0.3 }),
    /torquePerKg or maxTorque, not both/,
  )
})
