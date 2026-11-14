// What no vehicle of its kind can be made of, or an option it would ignore, refused by name before
// a word reaches the module (`vehicle.ts`): the physics module's own bounds, which it only asserts.
import type { Object3D } from '../../world/object/object3d.ts'
import { GRAVITY_PRESETS } from '../options.ts'
import {
  GRIP_POINTS,
  MAX_ANTI_ROLL_BARS,
  MAX_DIFFERENTIALS,
  MAX_GEARS,
  TORQUE_POINTS,
} from './vehicleLayout.ts'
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
type Fail = (why: string) => never
type Need = (ok: boolean, why: string) => void

const finite = (value: number) => Number.isFinite(value)
const atLeast = (value: number, min: number) => value >= min && value < Infinity
const above = (value: number, min: number) => value > min && value < Infinity
/** A whole number from 0 to `max`; an index of a list of `count`. */
const whole = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max
const index = (value: number, count: number) => whole(value, count - 1)
/** `null`, or a value `ok` takes. */
const orNull = (value: number | null, ok: (value: number) => boolean) => value === null || ok(value)

/** The pairs of which a spec holds one: the first set (not `null`), the second given beside it. */
const VEHICLE_PAIRS = [
  ['maxTorque', 'torquePerKg'],
  ['maxSteerAngle', 'turnRadius'],
  ['reverseGears', 'reverse'],
  ['antiRollBars', 'antiRoll'],
  ['differentials', 'drive'],
  ['differentials', 'limitedSlip'],
  ['differentials', 'finalDrive'],
  ['leanStiffness', 'leanFrequency'],
  ['leanStiffness', 'leanDamping'],
] as const
const WHEEL_PAIRS = [
  ['suspensionStiffness', 'suspensionFrequency'],
  ['suspensionStiffness', 'suspensionDamping'],
] as const

/** Refuses the second of each pair given beside the first, set. */
function refusePairs<T>(
  pairs: readonly (readonly [keyof T, keyof T])[],
  set: T,
  given: Partial<T>,
  fail: Fail,
) {
  for (const [held, beside] of pairs)
    if (set[held] !== null && given[beside] !== undefined)
      fail(`${String(beside)} or ${String(held)}, not both`)
}

/** The engine and gearbox the module cannot run, past its own bounds (`WheeledVehicleController`'s
 *  constructor): a ratio not above 0 (a reverse's is given positive, the module negates it), a
 *  redline not above 0, an idle below 0 or past the redline, a shift down not above 0 nor below
 *  the shift up, a shift up not below the redline, a shift time below 0, a clutch not above 0. */
function refuseGearbox(spec: VehicleSpec, need: Need) {
  const positive = (value: number) => above(value, 0)
  need(spec.gears.length >= 1 && spec.gears.length <= MAX_GEARS, `1 to ${MAX_GEARS} gears`)
  need(spec.gears.every(positive), 'gears above 0 and finite')
  need(positive(spec.reverse), "a reverse above 0 and finite (its sign is the module's)")
  const reverse = spec.reverseGears ?? [spec.reverse]
  need(reverse.length >= 1 && reverse.length <= MAX_GEARS, `1 to ${MAX_GEARS} reverseGears`)
  need(reverse.every(positive), 'reverseGears above 0 and finite')
  need(positive(spec.finalDrive), 'a finalDrive above 0 and finite')
  need(positive(spec.clutch), 'a clutch above 0 and finite')
  need(positive(spec.maxRPM), 'a maxRPM above 0 and finite')
  need(spec.idleRPM >= 0 && spec.idleRPM <= spec.maxRPM, 'an idleRPM of 0 or above, up to maxRPM')
  need(
    spec.shiftDownRPM > 0 && spec.shiftDownRPM < spec.shiftUpRPM,
    'a shiftDownRPM above 0, below shiftUpRPM',
  )
  need(spec.shiftUpRPM < spec.maxRPM, 'a shiftUpRPM below maxRPM')
  for (const name of ['switchTime', 'clutchReleaseTime', 'switchLatency'] as const)
    need(atLeast(spec[name], 0), `a ${name} of 0 or above`)
  const points = spec.torqueCurve.length
  need(points >= 1 && points <= TORQUE_POINTS, `1 to ${TORQUE_POINTS} torque curve points`)
  need(orNull(spec.engineInertia, positive), 'an engineInertia above 0, or null')
  need(atLeast(spec.engineDamping, 0), 'an engineDamping of 0 or above')
  need(spec.maxTorque === null || atLeast(spec.maxTorque, 0), 'a maxTorque of 0 or above, or null')
}

/** How the module holds and solves the vehicle, and casts its wheels. */
function refuseChassis(spec: VehicleSpec, need: Need) {
  need(
    spec.maxPitchRollAngle > 0 && spec.maxPitchRollAngle <= Math.PI,
    'a maxPitchRollAngle in (0, π] radians',
  )
  need(whole(spec.solverPriority, 2 ** 24), 'a solverPriority, a whole number from 0 to 2²⁴')
  for (const name of ['velocitySteps', 'positionSteps', 'wheelTestInterval'] as const)
    need(whole(spec[name], 255), `a ${name}, a whole number from 0 to 255`)
  need(spec.wheelCastRounding >= 0 && spec.wheelCastRounding <= 1, 'a wheelCastRounding in [0, 1]')
  need(
    spec.maxWheelSlope > 0 && spec.maxWheelSlope <= HALF_PI,
    'a maxWheelSlope in (0, π/2] radians',
  )
  need(spec.gravity?.every(finite) ?? true, 'a finite gravity, or null')
  need(spec.limitedSlip > 1, 'a limitedSlip above 1')
  need(spec.centreLimitedSlip > 1, 'a centreLimitedSlip above 1')
}

/** A motorcycle's lean controller, and a tracked vehicle's tracks. */
function refuseLeanAndTracks({ wheels, spec }: Refused, need: Need) {
  need(spec.maxLean > 0 && spec.maxLean < HALF_PI, 'a maxLean in (0, π/2) radians')
  need(above(spec.leanFrequency, 0), 'a leanFrequency above 0')
  need(atLeast(spec.leanDamping, 0), 'a leanDamping of 0 or above')
  need(
    (spec.leanStiffness === null) === (spec.leanDampingRate === null),
    'leanStiffness and leanDampingRate together',
  )
  need(
    orNull(spec.leanStiffness, (k) => above(k, 0)),
    'a leanStiffness above 0, or null',
  )
  need(
    orNull(spec.leanDampingRate, (c) => atLeast(c, 0)),
    'a leanDampingRate of 0 or above',
  )
  for (const name of ['leanIntegral', 'leanIntegralDecay', 'trackDamping'] as const)
    need(atLeast(spec[name], 0), `a ${name} of 0 or above`)
  need(spec.leanSmoothing >= 0 && spec.leanSmoothing < 1, 'a leanSmoothing in [0, 1)')
  need(
    orNull(spec.trackInertia, (i) => above(i, 0)),
    'a trackInertia above 0, or null',
  )
  need(
    orNull(spec.trackBrakeTorque, (t) => atLeast(t, 0)),
    'a trackBrakeTorque of 0 or above',
  )
  const sides = spec.sprockets ?? []
  need(
    sides.every((at, side) => index(at, wheels.length) && wheels[at].position.x < 0 === !side),
    'sprockets, a left wheel then a right one, or null',
  )
}

/** The differentials, and the anti-roll bars, as the module asserts them. */
function refuseLists({ wheels, spec }: Refused, need: Need) {
  const count = wheels.length,
    wheel = (at: number) => index(at, count)
  const differentials = spec.differentials ?? []
  need(differentials.length <= MAX_DIFFERENTIALS, `up to ${MAX_DIFFERENTIALS} differentials`)
  for (const { left, right, ratio, split, limitedSlip, torqueShare } of differentials) {
    const side = (at: number) => at === -1 || wheel(at)
    need(side(left) && side(right) && left + right > -2, 'a differential on a wheel or two')
    need(
      above(ratio, 0) && split >= 0 && split <= 1,
      "a differential's ratio above 0, its split in [0, 1]",
    )
    need(
      limitedSlip > 1 && atLeast(torqueShare, 0),
      "a differential's limitedSlip above 1, its torqueShare of 0 or above",
    )
  }
  const shares = differentials.reduce((sum, { torqueShare }) => sum + torqueShare, 0)
  need(
    !differentials.length || Math.abs(shares - 1) < 1e-6,
    "differentials' torqueShare summing to 1",
  )
  const bars = spec.antiRollBars ?? []
  need(bars.length <= MAX_ANTI_ROLL_BARS, `up to ${MAX_ANTI_ROLL_BARS} antiRollBars`)
  for (const { left, right, stiffness } of bars)
    need(
      wheel(left) && wheel(right) && left !== right && atLeast(stiffness, 0),
      'antiRollBars on two wheels, a stiffness of 0 or above',
    )
}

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
function refuseWheels({ kind, wheels, spec }: Refused, need: Need, fail: Fail) {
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

/** Throws `RangeError` on what no vehicle of its kind can be made of, or an option it would ignore
 *  (`options`, as given; `VEHICLE_UNREAD_OPTIONS`). */
export function refuse(made: Refused, options: Partial<VehicleSpec>) {
  const { kind, body, wheels, spec } = made
  const fail: Fail = (why) => {
    throw new RangeError(`A ${kind}: ${why}.`)
  }
  const need: Need = (ok, why) => ok || fail(why)
  need(
    wheels.every((wheel) => wheel.parent === body),
    'its wheels are children of its body',
  )
  const { maxSteerAngle } = spec
  need(
    maxSteerAngle === null || (maxSteerAngle > 0 && maxSteerAngle < HALF_PI),
    'a maxSteerAngle in (0, π/2) radians, or null',
  )
  refusePairs(VEHICLE_PAIRS, spec, options, fail)
  refusePairs(WHEEL_PAIRS, spec, options, fail)
  const unread = spec.wheelSpecs.map((_, i) => wheelSpecOf(spec, i)).concat(spec)
  const fromBounds = unread.some((one) => one.wheelRadius === null || one.wheelWidth === null)
  need(
    !fromBounds || wheels.every((wheel) => !(wheel.localBounds()?.isEmpty() ?? true)),
    'a wheel has no bounds: give wheelRadius and wheelWidth, or a wheel with a geometry',
  )
  const side = (left: boolean) => wheels.filter((wheel) => wheel.position.x < 0 === left).length
  if (kind === 'tracked')
    need(side(true) >= 2 && side(false) >= 2, 'two wheels or more on each side')
  if (kind === 'car') need(wheels.length >= 3, 'three wheels or more')
  if (kind === 'motorcycle') need(wheels.length === 2, 'two wheels')
  for (const [option, why] of Object.entries(VEHICLE_UNREAD_OPTIONS[kind]))
    need(options[option as keyof VehicleSpec] === undefined, `no ${option}: ${why}`)
  const cylinder = spec.wheelCast === 'cylinder'
  need(
    cylinder || options.wheelCastRounding === undefined,
    'no wheelCastRounding: its wheels are not cast as cylinders',
  )
  need(
    !cylinder || options.maxWheelSlope === undefined,
    'no maxWheelSlope: a cylinder cast stands on any slope',
  )
  refuseGearbox(spec, need)
  refuseChassis(spec, need)
  refuseLeanAndTracks(made, need)
  refuseLists(made, need)
  refuseWheels(made, need, fail)
}
