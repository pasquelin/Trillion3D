// What the world simulating a vehicle reads of it (`Vehicle._host`, `sdk-browser/src/physics/vehicle/
// vehicles.ts`): its tyres' words of a step, and whether a spec set makes it again. The physics
// family reads them, fetched with it; the core, which makes and checks a vehicle, holds neither.
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { Object3D } from '../../world/object/object3d.ts'
import type { Vehicle } from './vehicle.ts'
import { WHEEL_TYRE_AT, WHEEL_TYRE_WORDS } from './vehicleLayout.ts'
import type { VehicleSpec } from './vehicleSpec.ts'
import { wheelSpecOf, type VehicleWheelsSpec } from './vehicleWheelSpec.ts'

/** A wheel's state as the simulation writes it: as `Vehicle._host.readTyres` takes it. */
export type WheelState = Parameters<NonNullable<Vehicle['_host']>['readTyres']>[0][number]

/** Each of `tyres` read from its words of a step (`WHEEL_TYRE_AT`, `WHEEL_TYRE_WORDS` a wheel;
 *  `floats` the same words): the body a wheel touches the mesh `meshOf` names. */
export function readTyres(
  tyres: WheelState[],
  words: Uint32Array,
  floats: Float32Array,
  meshOf: (id: number) => Object3D | null,
) {
  for (let i = 0; i < tyres.length; i++) {
    const tyre = tyres[i],
      t = i * WHEEL_TYRE_WORDS
    tyre.onGround = floats[t + WHEEL_TYRE_AT.onGround] === 1
    tyre.compression = floats[t + WHEEL_TYRE_AT.compression]
    tyre.longitudinalSlip = floats[t + WHEEL_TYRE_AT.longitudinalSlip]
    tyre.lateralSlip = floats[t + WHEEL_TYRE_AT.lateralSlip]
    tyre.angularVelocity = floats[t + WHEEL_TYRE_AT.angularVelocity]
    const p = t + WHEEL_TYRE_AT.contactPoint
    tyre.contactPoint.set(floats[p], floats[p + 1], floats[p + 2])
    // An engine id is a whole word, never read as a float.
    const body = words[t + WHEEL_TYRE_AT.contactBody]
    tyre.contactBody = body === NO_INDEX ? null : meshOf(body)
    const n = t + WHEEL_TYRE_AT.normalX
    tyre.contactNormal.set(floats[n], floats[n + 1], floats[n + 2])
    tyre.load = floats[t + WHEEL_TYRE_AT.load]
    tyre.slideAlong = floats[t + WHEEL_TYRE_AT.slideAlong]
    tyre.slideAcross = floats[t + WHEEL_TYRE_AT.slideAcross]
    tyre.groundMaterial = floats[t + WHEEL_TYRE_AT.groundMaterial]
  }
}

/** The wheel fields whose change makes the vehicle again (`VehicleSpec`): its wheels' sizes, travel
 *  and axis of travel, which shape its body's running gear. */
const REBUILT = ['suspensionTravel', 'suspensionDirection', 'wheelRadius', 'wheelWidth'] as const
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Whether the vehicle of `count` wheels whose spec goes from `before` to `after` is made again:
 *  a wheel's `REBUILT` field, or a track's sprocket, changed. */
export function rebuilds(before: VehicleSpec, after: VehicleSpec, count: number) {
  if (!same(before.sprockets, after.sprockets)) return true
  const wheel = (spec: VehicleSpec, i: number, name: keyof VehicleWheelsSpec) =>
    wheelSpecOf(spec, i)[name]
  for (let i = 0; i < count; i++)
    if (REBUILT.some((name) => !same(wheel(before, i, name), wheel(after, i, name)))) return true
  return false
}
