import {
  axisAngleQuaternion,
  multiplyQuaternion,
  normalizeQuaternion,
  yawPitchQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { HALF_PI, PI, TAU } from '../../../../math/src/constants.ts'

/**
 * UNREAL'S ROTATOR ON OUR AXES: a turn as three angles, radians, `[pitch, yaw, roll]` (`FRotator`'s
 * order): the yaw about world +Y from −Z towards −X, then the pitch about the turned X, positive
 * looking up, then the roll about the view axis — the quaternion `Ry · Rx · Rz`, Unreal's `Z · Y · X`
 * on a y-up frame. Unreal's own (its X forward, Y right, Z up) is `(pitch, −yaw, −roll)`, and its
 * quaternion of ours `(x, y, z, w)` is `(z, −x, −y, w)`. A spring arm turns in rotators
 * (`SpringArmComponent.cpp`): its inherited axes are picked one by one, its rotation lag steps the
 * difference of two of them.
 */

/** Unreal's `UE_KINDA_SMALL_NUMBER`: the tolerance of `FQuat::Equals`, and the time under which a
 *  lag's sub-steps stop. */
export const KINDA_SMALL = 1e-4

/** Under this cosine `FQuat::Slerp` follows the arc, above it the chord (`Slerp_NotNormalized`). */
const ARC_COSINE = 0.9999

/** `FQuat::Rotator`'s `SINGULARITY_THRESHOLD`: past this half sine of the pitch the yaw and the
 *  roll share one turn, the pitch taken at the pole and the roll 0. */
const SINGULARITY = 0.4999995

const roll = new Float64Array(4),
  Z = [0, 0, 1] as const

/** `out` = the quaternion of the rotator `[pitch, yaw, roll]` (`FQuat(FRotator)`); with no roll it
 *  is the head's own (`yawPitchQuaternion`), to the bit. */
export function rotatorQuaternion(out: Float64Array, rotator: ArrayLike<number>) {
  yawPitchQuaternion(out, rotator[1], rotator[0])
  if (rotator[2] !== 0) multiplyQuaternion(out, out, axisAngleQuaternion(roll, Z, rotator[2]))
  return out
}

/**
 * `out` = the rotator of the unit quaternion `q`, as `FQuat::Rotator` reads one (`UnrealMath.cpp`,
 * double): its singularity test half the sine of the pitch; past `SINGULARITY` the pitch at the
 * pole, the yaw twice the angle of `(W, X)` — the whole turn about the vertical —, the roll 0.
 */
export function quaternionRotator(out: Float64Array, q: ArrayLike<number>) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3]
  // Unreal's `Z * X - W * Y`, its `X` our `z`, its `Y` our `−x`, its `Z` our `−y`.
  const test = w * x - y * z
  if (test < -SINGULARITY) {
    out[0] = -HALF_PI
    out[1] = normalizeAngle(2 * Math.atan2(z, w))
    out[2] = 0
  } else if (test > SINGULARITY) {
    out[0] = HALF_PI
    out[1] = normalizeAngle(-2 * Math.atan2(z, w))
    out[2] = 0
  } else {
    out[0] = Math.asin(2 * test)
    out[1] = Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y))
    out[2] = Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z))
  }
  return out
}

/** `angle` brought into (−π, π] (`FRotator::NormalizeAxis`). */
function normalizeAngle(angle: number) {
  const turned = angle - TAU * Math.floor(angle / TAU)
  return turned > PI ? turned - TAU : turned
}

/** Whether `a` and `b` are the same turn within `KINDA_SMALL` on each number, either sign
 *  (`FQuat::Equals`). */
function sameTurn(a: ArrayLike<number>, b: ArrayLike<number>) {
  let same = true,
    opposite = true
  for (let k = 0; k < 4; k++) {
    same &&= Math.abs(a[k] - b[k]) <= KINDA_SMALL
    opposite &&= Math.abs(a[k] + b[k]) <= KINDA_SMALL
  }
  return same || opposite
}

/** `out` = `FQuat::Slerp(a, b, t)`: the shorter way, along the arc under `ARC_COSINE` and the
 *  chord above, normalised. `out` may alias either. */
function unrealSlerp(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number) {
  let cosine = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const sign = cosine >= 0 ? 1 : -1
  cosine *= sign
  let from = 1 - t,
    to = t * sign
  if (cosine < ARC_COSINE) {
    const omega = Math.acos(cosine),
      inverse = 1 / Math.sin(omega)
    from = Math.sin(from * omega) * inverse
    to = Math.sin(to * omega) * inverse
  }
  for (let k = 0; k < 4; k++) out[k] = from * a[k] + to * b[k]
  return normalizeQuaternion(out)
}

/** `out` = `FMath::QInterpTo(current, target, delta, speed)`: the target at once with no speed or
 *  once reached, else a slerp of `speed × delta` of the way, at most all of it. */
function quaternionInterpTo(
  out: Float64Array,
  current: ArrayLike<number>,
  target: ArrayLike<number>,
  delta: number,
  speed: number,
) {
  if (speed <= 0 || sameTurn(current, target)) {
    for (let k = 0; k < 4; k++) out[k] = target[k]
    return out
  }
  return unrealSlerp(out, current, target, clamp(speed * delta, 0, 1))
}

const from = new Float64Array(4),
  to = new Float64Array(4),
  turned = new Float64Array(4),
  step = new Float64Array(3),
  lerped = new Float64Array(3)

/** `previous` brought toward `desired` over `delta` seconds as `QInterpTo` does once, both rotators;
 *  written into `previous`. */
function interpOnce(
  previous: Float64Array,
  desired: ArrayLike<number>,
  delta: number,
  speed: number,
) {
  rotatorQuaternion(from, previous)
  rotatorQuaternion(to, desired)
  quaternionRotator(previous, quaternionInterpTo(turned, from, to, delta, speed))
}

/**
 * The arm's rotation lag (`UpdateDesiredArmLocation`, `bDoRotationLag`): `previous`, the rotator the
 * arm turned to last, brought toward `desired` over `delta` seconds at `speed`, written into
 * `previous`. Past `maxStep` seconds with `substep`, the way is cut in steps of `maxStep` at most,
 * each toward a target that moves on a straight line of rotator from `previous` to `desired` (their
 * difference normalised, axis by axis); otherwise one `QInterpTo` over the whole `delta`.
 */
export function lagRotation(
  previous: Float64Array,
  desired: ArrayLike<number>,
  delta: number,
  speed: number,
  substep: boolean,
  maxStep: number,
) {
  if (!(substep && delta > maxStep && speed > 0)) return interpOnce(previous, desired, delta, speed)
  for (let k = 0; k < 3; k++) {
    step[k] = normalizeAngle(desired[k] - previous[k]) * (1 / delta)
    lerped[k] = previous[k]
  }
  for (let left = delta; left > KINDA_SMALL;) {
    const amount = Math.min(maxStep, left)
    for (let k = 0; k < 3; k++) lerped[k] += step[k] * amount
    left -= amount
    interpOnce(previous, lerped, amount, speed)
  }
}
