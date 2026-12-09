// A z-up rotator's arithmetic, in its own frame and units (X forward, Y right, Z up; degrees), double precision:
// the scalar path, the rotation lag and the sub-steps of every arm lag. The engine's own arithmetic on our axes is
// checked against it; float times are taken as doubles.

/** A rotator `[pitch, yaw, roll]` in degrees; a quaternion `[X, Y, Z, W]`. */
type Rotator = [number, number, number]
type Quat = [number, number, number, number]

const DEG_TO_RAD = Math.PI / 180,
  RAD_TO_DEG = 180 / Math.PI

/** `angle`, degrees, into (−180, 180]. */
function normalizeAxis(angle: number) {
  let clamped = angle % 360
  if (clamped < 0) clamped += 360
  return clamped > 180 ? clamped - 360 : clamped
}

/** A z-up rotator in degrees as a quaternion, by the scalar path. */
function zUpQuaternion([pitch, yaw, roll]: Rotator): Quat {
  const half = DEG_TO_RAD / 2
  const [sp, cp] = [Math.sin((pitch % 360) * half), Math.cos((pitch % 360) * half)]
  const [sy, cy] = [Math.sin((yaw % 360) * half), Math.cos((yaw % 360) * half)]
  const [sr, cr] = [Math.sin((roll % 360) * half), Math.cos((roll % 360) * half)]
  return [
    cr * sp * sy - sr * cp * cy,
    -cr * sp * cy - sr * cp * sy,
    cr * cp * sy - sr * sp * cy,
    cr * cp * cy + sr * sp * sy,
  ]
}

/** A z-up quaternion as a rotator in degrees: pitch, yaw, roll. */
export function rotatorOfZUp([x, y, z, w]: Quat): Rotator {
  const test = z * x - w * y
  const yawY = 2 * (w * z + x * y),
    yawX = 1 - 2 * (y * y + z * z)
  const THRESHOLD = 0.4999995
  if (test < -THRESHOLD) return [-90, normalizeAxis(-2 * Math.atan2(x, w) * RAD_TO_DEG), 0]
  if (test > THRESHOLD) return [90, normalizeAxis(2 * Math.atan2(x, w) * RAD_TO_DEG), 0]
  return [
    Math.asin(2 * test) * RAD_TO_DEG,
    Math.atan2(yawY, yawX) * RAD_TO_DEG,
    Math.atan2(-2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * RAD_TO_DEG,
  ]
}

/** `a` toward `b` by `t`, along the arc under a cosine of 0.9999, then normalised. */
function zUpSlerp(a: Quat, b: Quat, t: number): Quat {
  let cosom = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const sign = cosom >= 0 ? 1 : -1
  cosom *= sign
  let scale0 = 1 - t,
    scale1 = t * sign
  if (cosom < 0.9999) {
    const omega = Math.acos(cosom),
      invSin = 1 / Math.sin(omega)
    scale0 = Math.sin(scale0 * omega) * invSin
    scale1 = Math.sin(scale1 * omega) * invSin
  }
  const out = a.map((value, k) => scale0 * value + scale1 * b[k]) as Quat
  const size = Math.sqrt(out.reduce((sum, value) => sum + value * value, 0))
  return out.map((value) => value / size) as Quat
}

/** `current` turned toward `target` by the fraction `speed × delta` (all of it with no speed, or once within 1e-4), the shorter way. */
function zUpTurnToward(current: Quat, target: Quat, delta: number, speed: number): Quat {
  if (speed <= 0) return target
  const near = (sign: number) =>
    current.every((value, k) => Math.abs(value - sign * target[k]) <= 1e-4)
  if (near(1) || near(-1)) return target
  return zUpSlerp(current, target, Math.min(1, Math.max(0, speed * delta)))
}

/** An arm's lag: `previous` brought toward `desired` over `delta` by `ease`. Past `maxStep` seconds
 *  with `substep` and a speed, in steps of `maxStep` at most, each toward a target moving on a
 *  straight line from `previous`, `gap` of each component's difference a second (its angle
 *  normalised for a rotator). */
export function zUpSubstepped<T extends number[]>(
  [previous, desired]: [T, T],
  [delta, speed, substep, maxStep]: [number, number, boolean, number],
  gap: (difference: number) => number,
  ease: (from: T, to: T, seconds: number) => T,
): T {
  if (!(substep && delta > maxStep && speed > 0)) return ease(previous, desired, delta)
  const step = desired.map((value, k) => gap(value - previous[k]) * (1 / delta))
  const target = [...previous] as T
  for (let left = delta; left > 1e-4;) {
    const amount = Math.min(maxStep, left)
    for (let k = 0; k < 3; k++) target[k] += step[k] * amount
    left -= amount
    previous = ease(previous, target, amount)
  }
  return previous
}

/** The arm's rotation lag: `previous` toward `desired` over `delta`. */
export function zUpRotationLag(
  previous: Rotator,
  desired: Rotator,
  delta: number,
  speed: number,
  substep: boolean,
  maxStep: number,
): Rotator {
  const turn = (from: Rotator, to: Rotator, seconds: number) =>
    rotatorOfZUp(zUpTurnToward(zUpQuaternion(from), zUpQuaternion(to), seconds, speed))
  return zUpSubstepped([previous, desired], [delta, speed, substep, maxStep], normalizeAxis, turn)
}

/** Our rotator (`[pitch, yaw, roll]` radians, `armRotation.ts`), and back. */
export const toZUp = (rotator: ArrayLike<number>): Rotator => [
  rotator[0] * RAD_TO_DEG,
  -rotator[1] * RAD_TO_DEG,
  -rotator[2] * RAD_TO_DEG,
]
export const fromZUp = ([pitch, yaw, roll]: Rotator) => [
  pitch * DEG_TO_RAD,
  -yaw * DEG_TO_RAD,
  -roll * DEG_TO_RAD,
]

/** Our quaternion `(x, y, z, w)`. */
export const quatToZUp = (q: ArrayLike<number>): Quat => [q[2], -q[0], -q[1], q[3]]
