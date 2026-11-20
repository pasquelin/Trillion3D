// How a session's made vehicles draw their wheels between two states (`vehicles.ts`).

import { WHEEL_POSE_WORDS } from '../../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { interpolateAll, landAll } from '../drawnPoses.ts'
import { createTwoSteps, drawEach } from '../step/twoSteps.ts'

/** Each wheel's pose as the page placed it, given back when the vehicle leaves the simulation. */
type Rest = { position: Vector3; quaternion: Quaternion }[]

/** A made vehicle: its body's engine id, its wheels at rest, and its wheels' two states
 *  (`../step/twoSteps.ts`, `WHEEL_POSE_WORDS` a wheel) with the arc between their turns
 *  (`slerpArc`, 3 a wheel). */
export type Made = {
  vehicle: Vehicle
  body: number
  rest: Rest
  from: Float32Array
  to: Float32Array
  arcs: Float64Array
}

/** A wheel's turn as the worker sent it: composed with its rest in one write, an unchanged one
 *  notifies nobody. */
const turned = new Quaternion()
/** The wheels drawn, every one listed (`interpolateAll`), grown to the most a vehicle has. */
let wheels = new Int32Array(0),
  position = new Float64Array(0),
  quaternion = new Float64Array(0)

/** Draws the wheels of `made` at `t` of its step. */
function drawWheels({ vehicle, rest, from, to, arcs }: Made, t: number) {
  const count = rest.length,
    s = vehicle.body.scale
  if (wheels.length < count) {
    wheels = Int32Array.from({ length: count }, (_, i) => i)
    ;[position, quaternion] = [new Float64Array(count * 3), new Float64Array(count * 4)]
  }
  if (t === 1) landAll(wheels, count, to, position, quaternion)
  else interpolateAll(wheels, count, from, to, arcs, t, position, quaternion)
  for (let i = 0; i < count; i++) {
    const p = i * 3,
      q = i * 4,
      wheel = vehicle.wheels[i]
    // A wheel the page destroyed is drawn no more; the module's wheel rolls on under the body.
    if (!wheel._alive) continue
    wheel.position.set(position[p] / s.x, position[p + 1] / s.y, position[p + 2] / s.z)
    turned.set(quaternion[q], quaternion[q + 1], quaternion[q + 2], quaternion[q + 3])
    wheel.quaternion.multiplyQuaternions(turned, rest[i].quaternion)
  }
}

/** The vehicles on their way, by their id's slot (fewer than the bodies, each needing one), and
 *  the vehicle drawn under each. */
export function createVehicleDrawing(capacity: number) {
  const steps2 = createTwoSteps(capacity)
  const byKey: (Made | undefined)[] = []
  /** Draws the wheels of the vehicle under `key` at `t` of its step. */
  const draw = (key: number, t: number) => drawWheels(byKey[key]!, t)
  return {
    steps2,
    byKey,
    draw,
    drawAll: drawEach(draw),
    alive: (key: number) => byKey[key] !== undefined,
  }
}

/** The made vehicle on `body`: its wheels at rest as the page placed them, and their states. */
export function madeOf(vehicle: Vehicle, body: number): Made {
  const rest = vehicle.wheels.map((w) => ({
    position: w.position.clone(),
    quaternion: w.quaternion.clone(),
  }))
  const count = rest.length
  const [from, to] = [
    new Float32Array(count * WHEEL_POSE_WORDS),
    new Float32Array(count * WHEEL_POSE_WORDS),
  ]
  return { vehicle, body, rest, from, to, arcs: new Float64Array(count * 3) }
}
