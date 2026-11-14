// What no wheel of a vehicle can be made of, the vehicle's or its own (`wheelSpecs`), refused by
// name (`vehicleRefusals.ts`), and the checks the refusals share.
import type { Object3D } from '../../world/object/object3d.ts'
import { GRAVITY_PRESETS } from '../options.ts'
import { GRIP_POINTS } from './vehicleLayout.ts'
import type { VehicleSpec } from './vehicleSpec.ts'
import { VEHICLE_UNREAD_OPTIONS } from './vehicleUnread.ts'
import {
  wheelSpecOf,
  type VehicleCurve,
  type VehicleWheelsSpec,
  type WheelSpec,
} from './vehicleWheelSpec.ts'
import { HALF_PI, TAU } from '../../../../math/src/constants.ts'

/** What a vehicle's refusals read. */
export interface Refused {
  readonly kind: 'car' | 'motorcycle' | 'tracked'
  readonly body: Object3D
  readonly wheels: readonly Object3D[]
  readonly spec: Readonly<VehicleSpec>
}
/** Throws its reason; `need(ok, why)` throws when `ok` is false. */
export type Fail = (why: string) => never
export type Need = (ok: boolean, why: string) => void

export const finite = (value: number) => Number.isFinite(value)
export const atLeast = (value: number, min: number) => value >= min && value < Infinity
export const above = (value: number, min: number) => value > min && value < Infinity
/** A whole number from 0 to `max`; an index of a list of `count`. */
export const whole = (value: number, max: number) =>
  Number.isInteger(value) && value >= 0 && value <= max
export const index = (value: number, count: number) => whole(value, count - 1)
/** `null`, or a value `ok` takes. */
export const orNull = (value: number | null, ok: (value: number) => boolean) =>
  value === null || ok(value)

/** Refuses the second of each pair given beside the first, set. */
export function refusePairs<T>(
  pairs: readonly (readonly [keyof T, keyof T])[],
  set: T,
  given: Partial<T>,
  fail: Fail,
) {
  for (const [held, beside] of pairs)
    if (set[held] !== null && given[beside] !== undefined)
      fail(`${String(beside)} or ${String(held)}, not both`)
}

/** A wheel's pairs of fields of which it holds one: the first set, the second given beside it. */
export const WHEEL_PAIRS = [
  ['suspensionStiffness', 'suspensionFrequency'],
  ['suspensionStiffness', 'suspensionDamping'],
] as const

/** A grip curve of 1 to `GRIP_POINTS` points, slips from 0 rising, frictions 0 and up. */
const gripCurve = (curve: VehicleCurve) =>
  curve.length >= 1 &&
  curve.length <= GRIP_POINTS &&
  curve.every(([x, y], i) => atLeast(x, 0) && (i === 0 || x > curve[i - 1][0]) && atLeast(y, 0))

/** A wheel's spring: by its frequency, travelling past its sag, or by its stiffness. */
function refuseSpring(wheel: VehicleWheelsSpec, need: Need) {
  const { suspensionStiffness: k, suspensionDampingRate: c, suspensionTravel: travel } = wheel
  need(above(travel, 0), 'a suspensionTravel above 0')
  need(atLeast(wheel.suspensionPreload, 0), 'a suspensionPreload of 0 or above')
  need((k === null) === (c === null), 'suspensionStiffness and suspensionDampingRate together')
  if (k !== null)
    return need(
      above(k, 0) && atLeast(c ?? -1, 0),
      'a suspensionStiffness above 0, a suspensionDampingRate of 0 or above',
    )
  need(atLeast(wheel.suspensionDamping, 0), 'a suspensionDamping of 0 or above')
  // A spring sags `g / (2π f)²` under its share of the weight (the static deflection of a ride
  // frequency, on Earth), less its preload; past its travel the body would rest on its bump stops.
  const sag = GRAVITY_PRESETS.earth / (TAU * wheel.suspensionFrequency) ** 2
  need(
    sag - wheel.suspensionPreload < travel,
    `a suspensionTravel longer than its sag, g / (2π suspensionFrequency)² = ${sag.toFixed(3)} m`,
  )
}

/** A wheel's axes, size, brakes, spin and tyre. */
function refuseWheel(wheel: VehicleWheelsSpec, need: Need) {
  refuseSpring(wheel, need)
  const vector = (v: readonly number[]) => v.every(finite)
  const [, down] = wheel.suspensionDirection,
    [, up] = wheel.steeringAxis
  need(vector(wheel.suspensionDirection) && down < 0, 'a suspensionDirection pointing down')
  need(vector(wheel.steeringAxis) && up > 0, 'a steeringAxis pointing up')
  need(wheel.suspensionForcePoint?.every(finite) ?? true, 'a finite suspensionForcePoint, or null')
  for (const name of ['camber', 'toe'] as const)
    need(Math.abs(wheel[name]) < HALF_PI, `a ${name} in (−π/2, π/2) radians`)
  for (const name of ['wheelRadius', 'wheelWidth'] as const)
    need(
      orNull(wheel[name], (size) => above(size, 0)),
      `a ${name} above 0, or null`,
    )
  for (const name of ['brakeTorque', 'handbrakeTorque'] as const)
    need(
      orNull(wheel[name], (torque) => atLeast(torque, 0)),
      `a ${name} of 0 or above, or null`,
    )
  need(above(wheel.wheelInertia, 0), 'a wheelInertia above 0')
  for (const name of ['wheelDamping', 'grip', 'trackGrip', 'trackSlide'] as const)
    need(atLeast(wheel[name], 0), `a ${name} of 0 or above`)
  for (const name of ['longitudinalGrip', 'lateralGrip'] as const)
    need(
      gripCurve(wheel[name]),
      `a ${name} of 1 to ${GRIP_POINTS} points, slips from 0 rising, frictions of 0 or above`,
    )
}

/** Each wheel's fields, the vehicle's then each wheel's own (`wheelSpecs`), named by its wheel;
 *  an option its kind never reads, refused in a wheel's own as in the vehicle's. */
export function refuseWheels({ kind, wheels, spec }: Refused, need: Need, fail: Fail) {
  need(spec.wheelSpecs.length <= wheels.length, 'no more wheelSpecs than wheels')
  refuseWheel(spec, need)
  spec.wheelSpecs.forEach((own, i) => {
    const failWheel: Fail = (why) => fail(`wheel ${i}: ${why}`)
    const needWheel: Need = (ok, why) => ok || failWheel(why)
    for (const [option, why] of Object.entries(VEHICLE_UNREAD_OPTIONS[kind]))
      needWheel(own[option as keyof WheelSpec] === undefined, `no ${option}: ${why}`)
    const steer = own.maxSteerAngle ?? 0
    needWheel(Math.abs(steer) <= HALF_PI, 'a maxSteerAngle in [−π/2, π/2] radians')
    const resolved = wheelSpecOf(spec, i)
    refusePairs(WHEEL_PAIRS, resolved, own, failWheel)
    refuseWheel(resolved, needWheel)
  })
}
