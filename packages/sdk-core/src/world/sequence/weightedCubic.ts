// A cubic segment whose tangents carry weights: Unreal's `FWeightedCubicInterpolation`
// (`MovieSceneInterpolation.cpp`), its handles in the plane of seconds and values, the time of a
// sample found as the root of the handles' cubic in time (`UE::Curves::SolveCubic`, Cardano's
// formula, `CurveEvaluation.cpp`), the value then read on the handles' cubic in value. Its numbers
// pass through typed arrays, never as arguments: a frame allocates nothing (`registers.ts`).
import { PI } from '../../../../math/src/constants.ts'
import { bezier } from '../../../../math/src/scalar/reals.ts'
import { ARRIVE_WEIGHED, LEAVE_WEIGHED, type CurveChannel } from './curveData.ts'
import { registers, SHARE, VALUE } from './registers.ts'

const ONE_THIRD = 1 / 3
/** A third of a half turn: Cardano's three roots lie a third of a turn apart (`2π/3`), seen from
 *  `φ ± π/3` on the cosine. */
const THIRD_PI = PI * ONE_THIRD
/** Unreal's `UE_DOUBLE_SMALL_NUMBER`: the tolerance of its `IsNearlyZero` and `IsNearlyEqual`. */
const SMALL = 1e-8
/** `solveCubic`'s polynomial, `c[0] + c[1] x + c[2] x² + c[3] x³`, and the real roots it finds. */
const coefficients = new Float64Array(4),
  roots = new Float64Array(3)
/** The handles' ends, their time from the segment's start then their value: x1, y1, x2, y2. */
const handles = new Float64Array(4)

/** The real cube root, of either sign. */
const cubeRoot = (x: number) => (x > 0 ? x ** ONE_THIRD : x < 0 ? -((-x) ** ONE_THIRD) : 0)

/**
 * The real roots of the polynomial in `coefficients` into `roots`, their count returned: Unreal's
 * `SolveCubic` step by step — normal form, the quadratic term removed, Cardano's formula, a triple,
 * a single and a double, or three roots by the cosine.
 */
function solveCubic() {
  const c3 = coefficients[3],
    denominator = c3 !== 0 ? c3 : SMALL * SMALL
  const a = coefficients[2] / denominator,
    b = coefficients[1] / denominator,
    c = coefficients[0] / denominator
  const squareOfA = a * a
  const p = ONE_THIRD * (-ONE_THIRD * squareOfA + b)
  const q = 0.5 * ((2 / 27) * a * squareOfA - ONE_THIRD * a * b + c)
  const cubeOfP = p * p * p
  const d = q * q + cubeOfP
  let count: number
  if (Math.abs(d) <= SMALL) {
    if (Math.abs(q) <= SMALL) {
      roots[0] = 0
      count = 1
    } else {
      const u = cubeRoot(-q)
      roots[0] = 2 * u
      roots[1] = -u
      count = 2
    }
  } else if (d < 0) {
    const phi = ONE_THIRD * Math.acos(-q / Math.sqrt(-cubeOfP))
    const t = 2 * Math.sqrt(-p)
    roots[0] = t * Math.cos(phi)
    roots[1] = -t * Math.cos(phi + THIRD_PI)
    roots[2] = -t * Math.cos(phi - THIRD_PI)
    count = 3
  } else {
    const root = Math.sqrt(d)
    roots[0] = cubeRoot(root - q) - cubeRoot(root + q)
    count = 1
  }
  const shift = ONE_THIRD * a
  for (let i = 0; i < count; i++) roots[i] -= shift
  return count
}

/** Within `[0, 1]`, the ends taken to Unreal's tolerance. */
const inUnit = (x: number) => (x > 0 || Math.abs(x) <= SMALL) && (x < 1 || Math.abs(x - 1) <= SMALL)

/**
 * The parameter at which the cubic in time with control points `0, x1, x2, 1` (the handles' times
 * in `handles`, as shares of the segment) reaches the share in `registers[SHARE]`, written over it:
 * Unreal's `BezierToPower`, then
 * `SolveCubic` — the only root if there is one, else the largest within `[0, 1]`, 0 when none is.
 * Unreal reads all three slots of its roots, one unwritten when two are found; only the roots found
 * are read here.
 */
function parameterAt() {
  // `BezierToPower(0, x1, x2, 1)`: a = x1, b = x2 − x1, c = 1 − x2, d = b − a.
  const a = handles[0],
    b = handles[2] - a,
    c = 1 - handles[2],
    d = b - a
  coefficients[0] = -registers[SHARE]
  coefficients[1] = 3 * a
  coefficients[2] = 3 * d
  coefficients[3] = c - b - d
  const count = solveCubic()
  let found = count === 1 ? roots[0] : -Number.MAX_VALUE
  for (let i = 0; count > 1 && i < count; i++) {
    const root = roots[i]
    if (inUnit(root) && (found < 0 || root > found)) found = root
  }
  registers[SHARE] = found === -Number.MAX_VALUE ? 0 : found
}

/** The ends of the handles of segment `i` of `c`, into `handles`: each at its tangent's angle, its
 *  weight long where its mode weighs it, else a third of its line across the segment. */
function placeHandles(c: CurveChannel, i: number) {
  const j = i + 1,
    span = c.times[j] - c.times[i],
    t1 = c.leave[i],
    t2 = c.arrive[j]
  const angle1 = Math.atan(t1),
    angle2 = Math.atan(t2)
  const weight1 =
    (c.weights[i] & LEAVE_WEIGHED) !== 0
      ? c.leaveWeight[i]
      : Math.sqrt(span * span + (t1 * span) ** 2) * ONE_THIRD
  const weight2 =
    (c.weights[j] & ARRIVE_WEIGHED) !== 0
      ? c.arriveWeight[j]
      : Math.sqrt(span * span + (t2 * span) ** 2) * ONE_THIRD
  handles[0] = Math.cos(angle1) * weight1
  handles[1] = Math.sin(angle1) * weight1 + c.values[i]
  handles[2] = span - Math.cos(angle2) * weight2
  handles[3] = -Math.sin(angle2) * weight2 + c.values[j]
}

/**
 * The value of segment `i` of `c`, whose tangents carry weights, at the share of it in
 * `registers[SHARE]`, into `registers[VALUE]`. Two handles that cross in time are drawn back along
 * their lines in proportion, as Unreal does by default (`ControlRig.AvoidOverlappingWeightedTangents`).
 */
export function weightedSegment(c: CurveChannel, i: number) {
  const span = c.times[i + 1] - c.times[i]
  placeHandles(c, i)
  if (handles[2] < handles[0]) {
    const overlap = handles[0] - handles[2],
      first = handles[0],
      second = span - handles[2],
      total = first + second
    handles[0] -= overlap * (first / total)
    handles[1] = handles[0] * Math.tan(Math.atan(c.leave[i])) + c.values[i]
    handles[2] += overlap * (second / total)
    handles[3] = (span - handles[2]) * -Math.tan(Math.atan(c.arrive[i + 1])) + c.values[i + 1]
  }
  handles[0] /= span
  handles[2] /= span
  parameterAt()
  registers[VALUE] = bezier(c.values[i], handles[1], handles[3], c.values[i + 1], registers[SHARE])
}
