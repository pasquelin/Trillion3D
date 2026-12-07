// The real roots of a cubic by Cardano's formula, and the time a weighted tangent's Bezier reaches:
// the polynomial and its roots pass through typed arrays the caller owns, so a frame that solves
// one allocates nothing.
import { PI } from '../constants.ts'

const ONE_THIRD = 1 / 3
/** A third of a half turn: Cardano's three roots lie a third of a turn apart (`2π/3`), seen from
 *  `φ ± π/3` on the cosine. */
const THIRD_PI = PI * ONE_THIRD
/** The tolerance of the near-zero and near-equal tests. */
const SMALL = 1e-8

/** The real cube root, of either sign. */
const cubeRoot = (x: number) => (x > 0 ? x ** ONE_THIRD : x < 0 ? -((-x) ** ONE_THIRD) : 0)

/**
 * The real roots of `c[0] + c[1] x + c[2] x² + c[3] x³` (`c` the `coefficients`) into `roots`,
 * their count returned, step by step — normal form, the quadratic term removed, Cardano's formula,
 * a triple, a single and a double, or three roots by the cosine. A cubic without its cube term is
 * divided by `SMALL²` instead.
 */
export function solveCubic(coefficients: Float64Array, roots: Float64Array) {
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

/** Within `[0, 1]`, the ends taken to the tolerance. */
const inUnit = (x: number) => (x > 0 || Math.abs(x) <= SMALL) && (x < 1 || Math.abs(x - 1) <= SMALL)

/**
 * Of the first `count` of `roots`, the only one if there is one, else the greatest within `[0, 1]`
 * (its ends to the tolerance), 0 when none is; a root held so far that is negative (within the
 * tolerance of 0) gives way to the next.
 */
export function unitRoot(roots: Float64Array, count: number) {
  if (count === 1) return roots[0]
  let found = -Number.MAX_VALUE
  for (let i = 0; i < count; i++) {
    const root = roots[i]
    if (inUnit(root) && (found < 0 || root > found)) found = root
  }
  return found === -Number.MAX_VALUE ? 0 : found
}
