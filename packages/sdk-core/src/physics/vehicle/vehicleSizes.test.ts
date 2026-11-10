// The engine's absolute torque and the wheels' sizes a vehicle is given (`maxTorque`,
// `wheelRadius`, `wheelWidth`), as the VEHICLE command carries them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, type Object3D } from '../../world/object/object3d.ts'
import { CommandWriter } from '../commands.ts'
import { vehicle, type VehicleOptions } from './vehicle.ts'
import { writeVehicle } from './vehicleCommands.ts'
import { VEHICLE_WORDS, WHEEL_WORDS } from './vehicleLayout.ts'

/** The absolute peak torque's word: the last but the three shift times. */
const MAX_TORQUE_WORD = VEHICLE_WORDS - 4
import { FOUR, rig } from './vehicle.fixture.ts'

/** The VEHICLE words of a car on the fixture's four wheels made with `options`, as floats. */
function carWords(
  options: Partial<VehicleOptions> = {},
  wheels: { body: Object3D; wheels: readonly Object3D[] } = rig(FOUR),
) {
  const writer = new CommandWriter()
  writeVehicle(writer, 9, 3, vehicle.car(wheels.body, { wheels: wheels.wheels, ...options }))
  const words = writer.take()
  return new Float32Array(words.buffer, words.byteOffset, words.length)
}
/** The radius and width of each wheel the words carry. */
const sizes = (words: Float32Array) =>
  Array.from({ length: (words.length - VEHICLE_WORDS) / WHEEL_WORDS }, (_, i) => {
    const at = VEHICLE_WORDS + i * WHEEL_WORDS
    return [words[at + 3], words[at + 4]].map((n) => Math.round(n * 1e6) / 1e6)
  })

test('maxTorque is the spec’s last word, before the wheels; left out, 0 and the module weighs it', () => {
  assert.equal(carWords({ maxTorque: 475 })[MAX_TORQUE_WORD], 475)
  assert.equal(carWords()[MAX_TORQUE_WORD], 0)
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
  const none = carWords({ maxTorque: 0 })
  assert.deepEqual(none, carWords({ torquePerKg: 0 }))
  assert.equal(none[MAX_TORQUE_WORD], 0)
  assert.notDeepEqual(none, carWords(), 'the car drives otherwise')
  assert.throws(
    () => carWords({ maxTorque: 0, torquePerKg: 0.3 }),
    /torquePerKg or maxTorque, not both/,
  )
})
