// What no vehicle of its kind can be made of, or an option it would ignore, refused by name before
// a word reaches the module (`vehicle.ts`): the physics module's own bounds, which it only asserts.
import { MAX_ANTI_ROLL_BARS, MAX_DIFFERENTIALS, MAX_GEARS, TORQUE_POINTS } from './vehicleLayout.ts'
import type { VehicleSpec } from './vehicleSpec.ts'
import { VEHICLE_UNREAD_OPTIONS } from './vehicleUnread.ts'
import {
  above,
  atLeast,
  finite,
  index,
  orNull,
  refusePairs,
  refuseWheels,
  whole,
  WHEEL_PAIRS,
  type Fail,
  type Need,
  type Refused,
} from './vehicleWheelRefusals.ts'
import { wheelSpecOf } from './vehicleWheelSpec.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { vehicleMarksFault } from '../../modules/marks/ring/engine.ts'
import { vehicleSoundFault } from '../../modules/vehicleSounds/options/engine.ts'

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
/** A limited slip the module holds: a ratio of speeds above 1, finite (`null` is none, open). */
const slips = (ratio: number) => above(ratio, 1)
/** The engine and gearbox the module cannot run, past its own bounds (as its wheeled controller is
 *  made): a ratio not above 0 (a reverse's is given positive, the module negates it), a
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
  for (const name of ['limitedSlip', 'centreLimitedSlip'] as const)
    need(orNull(spec[name], slips), `a ${name} above 1 and finite, null for none`)
}

/** What slows the vehicle, its pedals' and its wheel's times and its steering's grip
 *  (`VehicleDrivingSpec`). */
const DRIVING = [
  'rollingResistance',
  'airDrag',
  'engineBraking',
  'coastBrake',
  'pedalTime',
  'centreTime',
  'steerGrip',
] as const
/** Each of `DRIVING` 0 or above, and finite; the traction limit above 0, the anti-lock 0 or
 *  above, each finite, or `null` for none. */
function refuseDriving(spec: VehicleSpec, need: Need) {
  for (const name of DRIVING) need(atLeast(spec[name], 0), `a ${name} of 0 or above`)
  need(
    orNull(spec.tractionLimit, (share) => above(share, 0)),
    'a tractionLimit above 0 and finite, null for none',
  )
  need(
    orNull(spec.antiLock, (slip) => atLeast(slip, 0)),
    'an antiLock of 0 or above and finite, null for none',
  )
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

/** The differentials, and the anti-roll bars, as the module asserts them. A differential drives a
 *  wheel, or two others; a wheel is driven by one differential at most: the module reads each
 *  wheel's gearing and split from the one differential it is in, the last read where two held it,
 *  and a differential of one wheel on both its sides braked that wheel by its own limited slip. */
function refuseLists({ wheels, spec }: Refused, need: Need) {
  const count = wheels.length,
    wheel = (at: number) => index(at, count)
  const differentials = spec.differentials ?? []
  need(differentials.length <= MAX_DIFFERENTIALS, `up to ${MAX_DIFFERENTIALS} differentials`)
  const driven = new Set<number>()
  for (const { left, right, ratio, split, limitedSlip, torqueShare } of differentials) {
    const side = (at: number) => at === -1 || wheel(at)
    need(
      side(left) && side(right) && left + right > -2 && left !== right,
      'a differential on a wheel or two, not on one wheel twice',
    )
    for (const at of [left, right].filter((at) => at >= 0)) {
      need(!driven.has(at), `wheel ${at} in one differential, not two`)
      driven.add(at)
    }
    need(
      above(ratio, 0) && split >= 0 && split <= 1,
      "a differential's ratio above 0, its split in [0, 1]",
    )
    need(
      orNull(limitedSlip, slips) && atLeast(torqueShare, 0),
      "a differential's limitedSlip above 1 and finite, null for none, its torqueShare of 0 or above",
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
  // A wheel whose radius or width is read from its bounds has some.
  const unsized = wheels.some((wheel, i) => {
    const { wheelRadius, wheelWidth } = wheelSpecOf(spec, i)
    return (wheelRadius === null || wheelWidth === null) && (wheel.localBounds()?.isEmpty() ?? true)
  })
  need(
    !unsized,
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
  refuseDriving(spec, need)
  refuseLeanAndTracks(made, need)
  refuseLists(made, need)
  refuseWheels(made, need, fail)
  const fault = vehicleMarksFault(spec.marks) ?? vehicleSoundFault(spec.sound)
  if (fault) fail(fault)
}
