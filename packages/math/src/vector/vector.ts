import type { NumberSink } from '../matrix/matrix4.ts'
import { hypot2, hypot3 } from '../float/hypot.ts'

/**
 * 3 and 4 vectors of the math kernel: products and transforms by a column-major 4×4
 * matrix, output passed in. The formulas are the plain closed forms of each product and transform,
 * term by term and in a fixed order, hence the same bits.
 *
 * The two writers V8 finds megamorphic in a real frame keep a second copy of their writes for what
 * is not a list, on purpose (each `Array.isArray` below): its type feedback is per write, shared by
 * every caller, and past four kinds of array one costs over 100 ns where it cost 6 (`sameRange` for
 * the same reason). `Array.isArray` decides: `instanceof Float64Array` walks a list's prototype
 * chain, 4 to 5 ns.
 */

/** `a · b` on three components read at `aAt` and `bAt`: one buffer plus an offset, never a view. */
export function dotVector3(a: ArrayLike<number>, b: ArrayLike<number>, aAt = 0, bAt = 0) {
  return a[aAt] * b[bAt] + a[aAt + 1] * b[bAt + 1] + a[aAt + 2] * b[bAt + 2]
}

/** `a · (x, y, z)`, the vector read at `aAt` against three numbers: `dotVector3`'s terms and
 *  order, for a hot loop that holds the second vector in locals. */
export function dotVector3Xyz(a: ArrayLike<number>, x: number, y: number, z: number, aAt = 0) {
  return a[aAt] * x + a[aAt + 1] * y + a[aAt + 2] * z
}

/** `(ax, ay, az) · (bx, by, bz)`: `dotVector3`'s terms and order on six numbers, for a hot loop
 *  that holds both vectors in locals. */
export function dotScalar3(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  return ax * bx + ay * by + az * bz
}

/** The largest of the `length3` lengths of the three axes (the columns) of the column-major
 *  matrix read at `at`: the scale a radius is carried by. */
export function largestAxisScale(m: ArrayLike<number>, at = 0) {
  return Math.max(lengthVector3(m, at), lengthVector3(m, at + 4), lengthVector3(m, at + 8))
}

/** `out[at..at + 2] = (ax, ay, az) × (bx, by, bz)`: the one home of the cross product's terms and
 *  order, for `crossVector3` and the callers that hold both vectors in locals. */
export function writeCrossVector3(
  out: NumberSink,
  at: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
) {
  if (!Array.isArray(out)) {
    out[at] = ay * bz - az * by
    out[at + 1] = az * bx - ax * bz
    out[at + 2] = ax * by - ay * bx
    return
  }
  out[at] = ay * bz - az * by
  out[at + 1] = az * bx - ax * bz
  out[at + 2] = ax * by - ay * bx
}

/**
 * `out[outAt..outAt + 2] = a × b`, operands read at `aAt` and `bAt`. The six components are read
 * before the first write, so `out` may be `a` or `b`.
 */
export function crossVector3<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  outAt = 0,
  aAt = 0,
  bAt = 0,
) {
  const ax = a[aAt],
    ay = a[aAt + 1],
    az = a[aAt + 2]
  const bx = b[bAt],
    by = b[bAt + 1],
    bz = b[bAt + 2]
  writeCrossVector3(out, outAt, ax, ay, az, bx, by, bz)
  return out
}

/**
 * `out[outOffset..outOffset + 2] = M · (x, y, z, 1)`, without perspective divide: the form of an
 * affine matrix, whose last row is `(0, 0, 0, 1)`. For such a matrix and a finite
 * point, this is bit for bit the projective transform, whose `1 / w` factor is then 1.
 */
export function transformAffinePoint<T extends NumberSink>(
  out: T,
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  outOffset = 0,
) {
  out[outOffset] = transformPointRow(m, 0, x, y, z)
  out[outOffset + 1] = transformPointRow(m, 1, x, y, z)
  out[outOffset + 2] = transformPointRow(m, 2, x, y, z)
  return out
}

/**
 * `out[outOffset..outOffset + 3] = M · (x, y, z, 1)`, the four homogeneous components and without
 * divide: the point in clip space when `M` is a view-projection. The caller divides by
 * the fourth, after discarding the one that is zero or non-finite.
 */
export function transformHomogeneousPoint<T extends NumberSink>(
  out: T,
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  outOffset = 0,
) {
  transformAffinePoint(out, m, x, y, z, outOffset)
  out[outOffset + 3] = transformPointRow(m, 3, x, y, z)
  return out
}

/**
 * `out[outOffset..outOffset + 2] = M · (x, y, z, 1)` divided by its fourth component, each row
 * (`transformPointRow`) divided once: a point carried back through an inverse projection.
 */
export function transformProjectivePoint<T extends NumberSink>(
  out: T,
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  outOffset = 0,
) {
  const w = transformPointRow(m, 3, x, y, z)
  out[outOffset] = transformPointRow(m, 0, x, y, z) / w
  out[outOffset + 1] = transformPointRow(m, 1, x, y, z) / w
  out[outOffset + 2] = transformPointRow(m, 2, x, y, z) / w
  return out
}

/** The least sum of squares the length rule roots unscaled: from 2^-969 on, the sum is a normal
 *  double whose half ulp is at least 2^-1022, above every square that underflowed, so the plain
 *  root holds the length the squares define. */
export const NORMAL_SQUARES = 2 ** -969

/**
 * Row `row` of `M · (x, y, z, 1)`, `M` column-major from `mAt`: `transformHomogeneousPoint`'s
 * component `row`, its terms and order — one coordinate of a point (a view depth, a clip w) without
 * the other three.
 */
export function transformPointRow(
  m: ArrayLike<number>,
  row: number,
  x: number,
  y: number,
  z: number,
  mAt = 0,
) {
  return transformPointRowOf(
    m[mAt + row],
    m[mAt + 4 + row],
    m[mAt + 8 + row],
    m[mAt + 12 + row],
    x,
    y,
    z,
  )
}

/**
 * `transformPointRow`'s sum on the four entries of the row given as numbers — `a` the x column's,
 * `b` the y column's, `c` the z column's, `d` the translation's —: the one home of its terms and
 * order, for the callers that hold a matrix in locals across a loop.
 */
export function transformPointRowOf(
  a: number,
  b: number,
  c: number,
  d: number,
  x: number,
  y: number,
  z: number,
) {
  return a * x + b * y + c * z + d
}

/** Row `row` of `M · (x, y, z, 0)`, `M` column-major: one coordinate of a direction, the
 *  translation left out, summed as `transformPointRow` sums. */
export function transformDirectionRow(
  m: ArrayLike<number>,
  row: number,
  x: number,
  y: number,
  z: number,
) {
  return transformDirectionRowOf(m[row], m[4 + row], m[8 + row], x, y, z)
}

/**
 * `transformDirectionRow`'s sum on the three entries of the row given as numbers — `a` the x
 * column's, `b` the y column's, `c` the z column's —: the one home of its terms and order, for the
 * callers that hold a matrix in locals across a loop.
 */
export function transformDirectionRowOf(
  a: number,
  b: number,
  c: number,
  x: number,
  y: number,
  z: number,
) {
  return a * x + b * y + c * z
}

/**
 * The length of `(x, y, z)`: `Math.sqrt` of the three squares summed left to right, the order of
 * WGSL's `length()`, when that sum is at least `NORMAL_SQUARES` and finite; otherwise — a zero
 * vector, components below about 1e-146 or past about 1e154 — `hypot3`, which scales first and
 * neither underflows nor overflows. A NaN component gives NaN. The one length rule of the engine
 * (docs/MATHS.md "Lengths"); in the normal band it differs from `Math.hypot` in the last bit on
 * many inputs.
 */
export function length3(x: number, y: number, z: number) {
  return length3OfSquared(x * x + y * y + z * z, x, y, z)
}

/** The rule of `length3` on its plain square sum `s = x·x + y·y + z·z`, already computed by a caller
 *  that also tests it. The far branch's call is read as a number (`+`): the two branches then meet
 *  as a raw double, where a call's value would have the optimiser box the root at every call. */
function length3OfSquared(s: number, x: number, y: number, z: number) {
  return s < NORMAL_SQUARES || s === Infinity ? +hypot3(x, y, z) : Math.sqrt(s)
}

/** Whether the vector at `at` of `v` is the zero vector: its three components all 0 (a −0 is 0, a NaN
 *  is not). */
export const isZeroVector3 = (v: ArrayLike<number>, at = 0) =>
  v[at] === 0 && v[at + 1] === 0 && v[at + 2] === 0

/** The plain root `Math.sqrt(x·x + y·y + z·z)`, the squares summed left to right, without
 *  `length3`'s band: past about 1e154 it overflows to Infinity, below about 1e-146 the squares
 *  underflow. The length of the Rust vectors (`length` of `packages/math/rust/src/vector/vec3.rs`), for
 *  the TypeScript twin of a Rust function (docs/MATHS.md "Lengths"). */
export function plainLength3(x: number, y: number, z: number) {
  return Math.sqrt(x * x + y * y + z * z)
}

/** The plain root `Math.sqrt(x·x + y·y)`, the two squares summed, without `length2`'s band: the
 *  length of the Rust plane vectors (`length` of `packages/math/rust/src/vector/vec2.rs`), the twin of
 *  `plainLength3` (docs/MATHS.md "Lengths"). */
export function plainLength2(x: number, y: number) {
  return Math.sqrt(x * x + y * y)
}

/** Writes the point of angle `angle` on the circle of `radius` about the origin, `(radius·cos,
 *  radius·sin)`, to `out[at]` and `out[at + 1]`, and returns `out`. */
export function circlePoint<T extends { [index: number]: number }>(
  out: T,
  radius: number,
  angle: number,
  at = 0,
) {
  out[at] = radius * Math.cos(angle)
  out[at + 1] = radius * Math.sin(angle)
  return out
}

/** The length of `(x, y)`: the rule of `length3` in the plane, `hypot2` outside the band. */
export function length2(x: number, y: number) {
  return length2OfSquared(x * x + y * y, x, y)
}

/** The rule of `length2` on its plain square sum `s = x·x + y·y`, already computed by a caller that
 *  also tests it; its branches meet as a raw double, as `length3OfSquared`'s. */
function length2OfSquared(s: number, x: number, y: number) {
  return s < NORMAL_SQUARES || s === Infinity ? +hypot2(x, y) : Math.sqrt(s)
}

/** The z of the 3D cross product of `(ax, ay, 0)` and `(bx, by, 0)`: `ax·by − ay·bx`. */
export function cross2(ax: number, ay: number, bx: number, by: number) {
  return ax * by - ay * bx
}

/** Twice the signed area of the triangle `a`, `b`, `(x, y)` in the plane,
 *  `cross2(b − a, (x, y) − a)`: positive when `(x, y)` lies left of `a → b` (y up). The third
 *  point comes as two numbers, so a caller walking cells or a polygon's points builds none. */
export function orient2(a: ArrayLike<number>, b: ArrayLike<number>, x: number, y: number) {
  return cross2(b[0] - a[0], b[1] - a[1], x - a[0], y - a[1])
}

/** The squared distance from the point at `b[bAt]` to the one at `a[aAt]`: the squares of
 *  `a − b`, component by component, summed left to right. */
export function distanceSqVector3(a: ArrayLike<number>, b: ArrayLike<number>, aAt = 0, bAt = 0) {
  const dx = a[aAt] - b[bAt],
    dy = a[aAt + 1] - b[bAt + 1],
    dz = a[aAt + 2] - b[bAt + 2]
  return dx * dx + dy * dy + dz * dz
}

/** The distance between the points at `a[aAt]` and `b[bAt]`: `length3` of `a − b`. */
export function distanceVector3(a: ArrayLike<number>, b: ArrayLike<number>, aAt = 0, bAt = 0) {
  return length3(a[aAt] - b[bAt], a[aAt + 1] - b[bAt + 1], a[aAt + 2] - b[bAt + 2])
}

/** 2^1000: a vector shorter than 2^-1024, whose inverse length overflows, is scaled by it first —
 *  exactly, every component being a multiple of 2^-1074 — and so lands in the normal band. */
const TINY_SCALE = 2 ** 1000

/** Normalises the vector at `at` in place: each component is multiplied by `1 / (length3 || 1)`,
 *  so a zero vector stays zero; a vector shorter than 2^-1024 is first scaled exactly by 2^1000, so
 *  its inverse length does not overflow. An already unit vector is left as it is: its length is
 *  exactly 1. */
export function normalizeVector3(v: NumberSink, at = 0) {
  // The rule lives in `writeNormalizedVector3`; the vector is read once into it. The scaled copy of
  // the tiny branch is exact, so holding it in locals rather than in `v` changes no bit.
  writeNormalizedVector3(v, at, v[at], v[at + 1], v[at + 2])
}

/** `(x, y, z)` written to `out[at..at + 2]`. */
export function writeVector3(out: NumberSink, at: number, x: number, y: number, z: number) {
  if (!Array.isArray(out)) {
    out[at] = x
    out[at + 1] = y
    out[at + 2] = z
    return
  }
  out[at] = x
  out[at + 1] = y
  out[at + 2] = z
}

/** `normalizeVector3`'s rule on three numbers, written to `out[at..at + 2]`: read once, written
 *  once, so a caller holding a transformed vector in locals does not read it back. An already unit
 *  vector is written as it is: its length is exactly 1. */
export function writeNormalizedVector3(
  out: NumberSink,
  at: number,
  x: number,
  y: number,
  z: number,
) {
  const s = x * x + y * y + z * z
  if (s === 1) return writeVector3(out, at, x, y, z)
  let inverse = 1 / (length3OfSquared(s, x, y, z) || 1)
  if (inverse === Infinity) {
    x *= TINY_SCALE
    y *= TINY_SCALE
    z *= TINY_SCALE
    inverse = 1 / length3(x, y, z)
  }
  out[at] = x * inverse
  out[at + 1] = y * inverse
  out[at + 2] = z * inverse
}

/** `(x, y, z)` divided by its `length3` (1 when that is 0 or NaN) into `out[at..at + 2]`: the
 *  division form, not `writeNormalizedVector3`'s reciprocal rule. The last bit differs from it, so
 *  the sites that held these bits keep them through this one owner. An already unit vector is
 *  written as it is: its length is exactly 1. */
export function writeDividedVector3(out: NumberSink, at: number, x: number, y: number, z: number) {
  const s = x * x + y * y + z * z
  if (s === 1) return writeVector3(out, at, x, y, z)
  const length = length3OfSquared(s, x, y, z) || 1
  out[at] = x / length
  out[at + 1] = y / length
  out[at + 2] = z / length
}

/** `writeDividedVector3` of the vector at `v[vAt]`, each component negated where `negated` (a
 *  unary minus: a NaN's sign flips as it would), its bits for every input. The three are read here,
 *  before the first write, so `out` may be `v`: a frame's path hands no number to a call — V8 boxes
 *  one a call it does not inline takes —, and only the far branch of the length rule calls
 *  `hypot3`, as `length3OfSquared` does. */
export function writeDividedVector3From(
  out: NumberSink,
  at: number,
  v: ArrayLike<number>,
  vAt: number,
  negated = false,
) {
  let x = v[vAt],
    y = v[vAt + 1],
    z = v[vAt + 2]
  if (negated) {
    x = -x
    y = -y
    z = -z
  }
  const s = x * x + y * y + z * z
  if (s === 1) {
    out[at] = x
    out[at + 1] = y
    out[at + 2] = z
    return
  }
  const length = (s < NORMAL_SQUARES || s === Infinity ? +hypot3(x, y, z) : Math.sqrt(s)) || 1
  out[at] = x / length
  out[at + 1] = y / length
  out[at + 2] = z / length
}

/**
 * The vector at `v[vAt]` made unit into `out` at `outAt`, or zero when its squared length is below
 * `minLengthSq`: `sq = x·x + y·y + z·z`, then each component times `1 / Math.sqrt(sq)` — the bits of
 * `normalizeVector3` whenever `sq` is finite and at least both `minLengthSq` and `NORMAL_SQUARES`.
 * The three are read before the first write, so `out` may be `v`. A NaN component compares false
 * against the bound and comes out NaN. An already unit vector (`sq` exactly 1) is written as it is.
 */
export function normalizeVector3OrZero<T extends NumberSink>(
  out: T,
  v: ArrayLike<number>,
  minLengthSq: number,
  outAt = 0,
  vAt = 0,
) {
  const x = v[vAt],
    y = v[vAt + 1],
    z = v[vAt + 2]
  const sq = x * x + y * y + z * z
  if (sq < minLengthSq) {
    out[outAt] = 0
    out[outAt + 1] = 0
    out[outAt + 2] = 0
    return out
  }
  if (sq === 1) {
    out[outAt] = x
    out[outAt + 1] = y
    out[outAt + 2] = z
    return out
  }
  const s = 1 / Math.sqrt(sq)
  out[outAt] = x * s
  out[outAt + 1] = y * s
  out[outAt + 2] = z * s
  return out
}

/** `signedAngleVector3`'s cross product, held between its two reads. */
const CROSS_SCRATCH = /* @__PURE__ */ new Float64Array(3)

/**
 * The signed angle in radians that turns `a` onto `b` about the axis `n`, in `(−π, π]`:
 * `atan2((a × b) · n, a · b)`, the cross product in `crossVector3`'s order and the dot product
 * `dotVector3`'s. Neither vector need be unit; `n` should be, and the sign follows it.
 */
export function signedAngleVector3(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  n: ArrayLike<number>,
  aAt = 0,
  bAt = 0,
  nAt = 0,
) {
  crossVector3(CROSS_SCRATCH, a, b, 0, aAt, bAt)
  return Math.atan2(dotVector3(CROSS_SCRATCH, n, 0, nAt), dotVector3(a, b, aAt, bAt))
}

/** `normalizeVector3` in the plane: the two components at `at` multiplied by `1 / (length2 || 1)`,
 *  a vector shorter than 2^-1024 scaled exactly by 2^1000 first. An already unit vector is left as
 *  it is: its length is exactly 1. */
export function normalizeVector2(v: NumberSink, at = 0) {
  const x = v[at],
    y = v[at + 1]
  const s = x * x + y * y
  if (s === 1) return
  let inverse = 1 / (length2OfSquared(s, x, y) || 1)
  if (inverse === Infinity) {
    v[at] *= TINY_SCALE
    v[at + 1] *= TINY_SCALE
    inverse = 1 / length2(v[at], v[at + 1])
  }
  v[at] *= inverse
  v[at + 1] *= inverse
}

/** The length (`length3`) of the vector read at `at`: a column-major matrix's axis read at its
 *  column's first element, the scale it carries. */
export function lengthVector3(v: ArrayLike<number>, at = 0) {
  return length3(v[at], v[at + 1], v[at + 2])
}

/** The squared length of the vector read at `at`: the three squares summed in a fixed order. */
export function lengthSqVector3(v: ArrayLike<number>, at = 0) {
  return dotVector3(v, v, at, at)
}

/** `out = a + b` component by component; `out` may be `a` or `b`. */
export function addVector3<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
) {
  out[0] = a[0] + b[0]
  out[1] = a[1] + b[1]
  out[2] = a[2] + b[2]
  return out
}

/** `out = a - b` component by component; `out` may be `a` or `b`. */
export function subVector3<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
) {
  out[0] = a[0] - b[0]
  out[1] = a[1] - b[1]
  out[2] = a[2] - b[2]
  return out
}

/** `out[outAt..outAt + 2] = a[aAt..aAt + 2]`, each value read just before its own write, in
 *  ascending order (`copyMatrix4`'s rule). */
export function copyVector3<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  outAt = 0,
  aAt = 0,
) {
  out[outAt] = a[aAt]
  out[outAt + 1] = a[aAt + 1]
  out[outAt + 2] = a[aAt + 2]
  return out
}

/** `copyVector3` on four values. */
export function copyVector4<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  outAt = 0,
  aAt = 0,
) {
  out[outAt] = a[aAt]
  out[outAt + 1] = a[aAt + 1]
  out[outAt + 2] = a[aAt + 2]
  out[outAt + 3] = a[aAt + 3]
  return out
}

/** The three components of `out` multiplied by `s`, in place. */
export function scaleVector3<T extends NumberSink>(out: T, s: number) {
  out[0] *= s
  out[1] *= s
  out[2] *= s
  return out
}

/** `out = a · s` component by component, written at `outAt`, read at `aAt`. */
export function copyScaledVector3<T extends NumberSink>(
  out: T,
  a: ArrayLike<number>,
  s: number,
  outAt = 0,
  aAt = 0,
) {
  out[outAt] = a[aAt] * s
  out[outAt + 1] = a[aAt + 1] * s
  out[outAt + 2] = a[aAt + 2] * s
  return out
}

/** `out += a · s`, component by component. */
export function addScaledVector3<T extends NumberSink>(out: T, a: ArrayLike<number>, s: number) {
  out[0] += a[0] * s
  out[1] += a[1] * s
  out[2] += a[2] * s
  return out
}

/**
 * `out = M · (x, y, z)`, `m` column-major on nine numbers. The three
 * components are read as parameters, so `out` may be the input vector itself.
 */
export function applyMatrix3Vector3<T extends NumberSink>(
  out: T,
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
) {
  out[0] = m[0] * x + m[3] * y + m[6] * z
  out[1] = m[1] * x + m[4] * y + m[7] * z
  out[2] = m[2] * x + m[5] * y + m[8] * z
  return out
}

/**
 * Applies the 3×3 block of an affine 4×4 matrix to a direction, then normalises it as
 * `normalizeVector3` does (a zero result stays zero). Translation is ignored, as for any direction vector.
 */
export function transformDirectionVector3<T extends NumberSink>(
  out: T,
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  outOffset = 0,
) {
  // Each product is stored as it is made, before the next row of `m` is read, so an `out` sharing
  // memory with `m` reads the same entries. The products are normalised from the locals, in
  // doubles, whatever the sink: a single-precision one rounds once, at the last store.
  const px = transformDirectionRow(m, 0, x, y, z)
  out[outOffset] = px
  const py = transformDirectionRow(m, 1, x, y, z)
  out[outOffset + 1] = py
  const pz = transformDirectionRow(m, 2, x, y, z)
  out[outOffset + 2] = pz
  writeNormalizedVector3(out, outOffset, px, py, pz)
  return out
}

/**
 * Copies `next` over `kept` and says whether every number was already there. `Object.is`
 * decides, so `-0` and `NaN` count as what a calculation would make of them: what a memo
 * keyed on numbers needs, allocation-free.
 */
export function keepNumbers(kept: Float64Array, next: ArrayLike<number>) {
  let same = true
  for (let i = 0; i < kept.length; i++) {
    if (!Object.is(kept[i], next[i])) same = false
    kept[i] = next[i]
  }
  return same
}
