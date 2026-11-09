/**
 * THE CURVE OF A SPLINE MESH: its control points resolved into segments, each a cubic Hermite
 * curve between two points (Unreal's `SplineEvalPos` and `SplineEvalTangent`), its length measured
 * and a share of that length turned back into the curve's parameter, so a mesh laid along it is
 * stretched evenly — Unreal's spline mesh reads the parameter itself, and stretches a mesh where
 * the curve runs fast.
 */
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import type { SplinePoint } from './splineTypes.ts'

/** The numbers of one resolved segment (`resolveSegments`), in this order: its start, the tangent
 *  leaving it, its end, the tangent arriving there (three each), the widths at both ends (0 where a
 *  point gives none) and the rolls at both ends. */
const SEGMENT_NUMBERS = 16
const FROM = 0,
  LEAVE = 3,
  TO = 6,
  ARRIVE = 9
/** Where the widths and the rolls lie in a segment's numbers. */
export const WIDTH = 12,
  ROLL = 14

/** The steps the length of a segment is measured over: chords of the curve, enough that the
 *  stretch they leave along a segment bending a quarter turn stays under a thousandth. */
export const LENGTH_STEPS = 64

/** The tangent of point `k` of `points`: its own, else Catmull-Rom's — half the step from the point
 *  before to the point after, the step to its one neighbour at an end —, written into `out` at
 *  `at`. */
function tangentOf(points: readonly SplinePoint[], k: number, out: Float64Array, at: number) {
  const own = points[k].tangent
  if (own) return out.set(own, at)
  const before = points[Math.max(k - 1, 0)].position,
    after = points[Math.min(k + 1, points.length - 1)].position
  const half = k === 0 || k === points.length - 1 ? 1 : 0.5
  for (let c = 0; c < 3; c++) out[at + c] = (after[c] - before[c]) * half
}

/** The segments `points` make, one between each point and the next, `SEGMENT_NUMBERS` numbers
 *  each: none for fewer than two points. */
export function resolveSegments(points: readonly SplinePoint[]): Float64Array[] {
  const segments: Float64Array[] = []
  for (let k = 0; k + 1 < points.length; k++) {
    const s = new Float64Array(SEGMENT_NUMBERS),
      [a, b] = [points[k], points[k + 1]]
    s.set(a.position, FROM)
    tangentOf(points, k, s, LEAVE)
    s.set(b.position, TO)
    tangentOf(points, k + 1, s, ARRIVE)
    s[WIDTH] = a.width ?? 0
    s[WIDTH + 1] = b.width ?? 0
    s[ROLL] = a.roll ?? 0
    s[ROLL + 1] = b.roll ?? 0
    segments.push(s)
  }
  return segments
}

/** The point of segment `s` at parameter `t` (0 at its start, 1 at its end), into `out` at `at`. */
export function curvePoint(s: Float64Array, t: number, out: Float64Array, at = 0) {
  const t2 = t * t,
    t3 = t2 * t
  const h00 = 2 * t3 - 3 * t2 + 1,
    h10 = t3 - 2 * t2 + t,
    h01 = -2 * t3 + 3 * t2,
    h11 = t3 - t2
  for (let c = 0; c < 3; c++)
    out[at + c] = h00 * s[FROM + c] + h10 * s[LEAVE + c] + h01 * s[TO + c] + h11 * s[ARRIVE + c]
  return out
}

/** The derivative of segment `s` at parameter `t`: the way it runs and how fast, into `out` at
 *  `at`. */
export function curveDerivative(s: Float64Array, t: number, out: Float64Array, at = 0) {
  const t2 = t * t
  const d00 = 6 * t2 - 6 * t,
    d10 = 3 * t2 - 4 * t + 1,
    d01 = -6 * t2 + 6 * t,
    d11 = 3 * t2 - 2 * t
  for (let c = 0; c < 3; c++)
    out[at + c] = d00 * s[FROM + c] + d10 * s[LEAVE + c] + d01 * s[TO + c] + d11 * s[ARRIVE + c]
  return out
}

const p = new Float64Array(6)

/** The length of segment `s` from its start to each of `LENGTH_STEPS + 1` evenly spread
 *  parameters, the last its whole length: what `parameterAt` reads. */
export function lengthTable(s: Float64Array) {
  const table = new Float64Array(LENGTH_STEPS + 1)
  curvePoint(s, 0, p, 0)
  for (let i = 1; i <= LENGTH_STEPS; i++) {
    curvePoint(s, i / LENGTH_STEPS, p, 3)
    table[i] = table[i - 1] + length3(p[3] - p[0], p[4] - p[1], p[5] - p[2])
    p.copyWithin(0, 3, 6)
  }
  return table
}

/** The parameter at which the share `share` (0 to 1) of the length `table` measures is run. */
export function parameterAt(table: Float64Array, share: number) {
  const whole = table[LENGTH_STEPS]
  if (!(whole > 0)) return share
  const d = clamp(share, 0, 1) * whole
  let lo = 0,
    hi = LENGTH_STEPS
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (table[mid] <= d) lo = mid
    else hi = mid
  }
  const span = table[hi] - table[lo]
  return (lo + (span > 0 ? (d - table[lo]) / span : 0)) / LENGTH_STEPS
}
