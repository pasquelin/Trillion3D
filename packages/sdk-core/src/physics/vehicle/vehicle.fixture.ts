// The vehicles the tests build: a body and its wheels, placed as a page places them.
import { box, cylinder } from '../../world/geometry/basic.ts'
import { Material } from '../../world/material/material.ts'
import { Mesh } from '../../world/object/mesh.ts'
import { CommandWriter } from '../commands.ts'
import type { Vehicle } from './vehicle.ts'
import { writeVehicle } from './vehicleCommands.ts'
import {
  ANTI_ROLL_BAR_WORDS,
  DIFFERENTIAL_WORDS,
  VEHICLE_AT,
  VEHICLE_WORDS,
  WHEEL_AT,
  WHEEL_WORDS,
} from './vehicleLayout.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'

const stuff = () => new Material('meshStandard')
/** A body with a wheel of radius 0.3 and width 0.2 at each `[x, z]`, 0.3 below its centre. */
export function rig(at: readonly (readonly number[])[]) {
  const body = new Mesh(box(2, 0.5, 4), stuff())
  const wheels = at.map(([x, z]) => {
    const wheel = new Mesh(cylinder(0.3, 0.3, 0.2), stuff())
    wheel.position.set(x, -0.3, z)
    wheel.rotation.z = HALF_PI
    body.add(wheel)
    return wheel
  })
  return { body, wheels }
}
/** A car's four wheels, front pair first. */
export const FOUR = [-1.25, 1.25].flatMap((z) => [-0.8, 0.8].map((x) => [x, z]))
/** A motorcycle's two wheels in line, and a hull's three a side. */
export const BIKE = [
  [0, -0.7],
  [0, 0.7],
]
export const HULL = [-1, 0, 1].flatMap((z) => [-1, 1].map((x) => [x, z]))
/** Each wheel's role, from its words (`wheelsOf`). */
export const roles = (wheels: readonly (readonly number[])[]) =>
  wheels.map((words) => words[WHEEL_AT.role])

/** A VEHICLE's words as floats, its lists and its wheels found: each list's items after its
 *  count (`null` for the module's own), each wheel's words with its grip points. */
export function readVehicle(words: Uint32Array) {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  let at = VEHICLE_WORDS
  const list = (size: number) => {
    const count = floats[at++]
    if (count < 0) return null
    const items = Array.from({ length: count }, (_, i) => [
      ...floats.subarray(at + i * size, at + (i + 1) * size),
    ])
    at += count * size
    return items
  }
  const [torqueCurve, gears, reverseGears] = [list(2), list(1), list(1)]
  const [differentials, antiRollBars] = [list(DIFFERENTIAL_WORDS), list(ANTI_ROLL_BAR_WORDS)]
  const wheels = Array.from({ length: words[VEHICLE_AT.wheels] }, () => {
    const points = floats[at + WHEEL_AT.longitudinalGrip] + floats[at + WHEEL_AT.lateralGrip]
    const wheel = [...floats.subarray(at, at + WHEEL_WORDS + 2 * points)]
    at += wheel.length
    return wheel
  })
  const lists = { torqueCurve, gears, reverseGears, differentials, antiRollBars }
  return { floats, lists, wheels, end: at }
}

/** The VEHICLE command of `made`, under id 9 on the body of engine id 3, read (`readVehicle`). */
export function vehicleWords(made: Vehicle) {
  const writer = new CommandWriter()
  writeVehicle(writer, 9, 3, made)
  const words = writer.take()
  return { words, ...readVehicle(words) }
}
