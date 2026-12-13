// The vehicles the tests build: a body and its wheels, placed as a page places them, and a ground
// under them (`ground`).
import { box, cylinder } from '../../world/geometry/basic.ts'
import { Material } from '../../world/material/material.ts'
import { Mesh } from '../../world/object/mesh.ts'
import { Group } from '../../world/object/object3d.ts'
import type { PhysicsMaterialPreset } from '../index.ts'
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
/** A wheel of `radius` and `width` added to `body` at `at` from its centre, its axle across it. */
export function wheelOn(body: Mesh, at: readonly number[], radius: number, width: number) {
  const wheel = new Mesh(cylinder(radius, radius, width), stuff())
  wheel.position.set(at[0], at[1], at[2])
  wheel.rotation.z = HALF_PI
  body.add(wheel)
  return wheel
}
/** `body` — a box 2 wide, 0.5 high and 4 long unless given — with a wheel (`wheelOn`) of radius
 *  0.3 and width 0.2 at each `[x, z]`, 0.3 below its centre. */
export function rig(at: readonly (readonly number[])[], body = new Mesh(box(2, 0.5, 4), stuff())) {
  return { body, wheels: at.map(([x, z]) => wheelOn(body, [x, -0.3, z], 0.3, 0.2)) }
}
/** `rig` at `at` whose wheels stand as bare hubs: a group at each wheel's place, no geometry to
 *  size it. */
export function bareRig(at: readonly (readonly number[])[]) {
  const { body, wheels } = rig(at)
  const hubs = wheels.map((wheel) => {
    const hub = new Group()
    hub.position.copy(wheel.position)
    body.add(hub)
    return hub
  })
  return { body, hubs }
}
/** A ground of `matter` a test's vehicle stands on — a box of side 1 —, its body `type`. */
export function ground(matter: PhysicsMaterialPreset, type: 'static' | 'dynamic' = 'static') {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard', { physics: matter }))
  mesh.physics = { type }
  return mesh
}
/** A car's four wheels' `[x, z]`: `halfTrack` either side of the centre and `halfBase` before and
 *  behind it, front pair first. */
export const fourAt = (halfBase: number, halfTrack = 0.8) =>
  [-halfBase, halfBase].flatMap((z) => [-halfTrack, halfTrack].map((x) => [x, z]))
/** A car's four wheels, front pair first. */
export const FOUR = fourAt(1.25)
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
