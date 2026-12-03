import { dotVector3Xyz, NORMAL_SQUARES } from '../../vector/vector.ts'
import { hypot3 } from '../../float/hypot.ts'

/**
 * Planes of a viewing frustum, stored flat: twenty-four floats, four per plane `a, b, c, d`,
 * facing inward — a point is inside when `a*x + b*y + c*z + d >= 0` for all six.
 *
 * Each plane is one bound of clip space. With `(x, y, z, w)` the clip coordinates of a point, it
 * is visible where `-w <= x <= w` and `-w <= y <= w`, and, engine depth being REVERSED in `[0, 1]`
 * (`../../projection/camera.ts`: near plane at 1, far plane at 0), where `0 <= z <= w`. A bound moved
 * to one side is a row of the column-major matrix `m`, or a sum or difference of two rows, dotted
 * with the point: the `x` row is `(m0, m4, m8, m12)`, the `w` row `(m3, m7, m11, m15)`. Slots, in
 * floats: 0 `x <= w`, 4 `-w <= x`, 8 `-w <= y`, 12 `y <= w`, 16 the FAR plane `z >= 0`, 20 the
 * NEAR plane `z <= w`. Readers address a plane by its slot: the FAR plane is rewritten at 16.
 *
 * Infinite far plane: projection's `z` row is then `(0, 0, 0, near)`, so the FAR plane has a zero
 * normal. A plane with no normal is stored as `(0, 0, 0, 1)`, the plane every point satisfies: it
 * rejects nothing, which is exactly what an infinite far plane means, and every reader tests it
 * as any other. The engine's camera frame keeps it so; `frustumFarPlane` writes a far plane at a
 * given distance for a caller that wants one.
 */

/** Rank of the FAR plane among the six, the slot the floats of `planes` address at four a plane. */
export const FAR_PLANE_SLOT = 4

/** Float count for the six planes of a frustum. */
export const FRUSTUM_PLANE_VALUES = 24

/** `frustumPlanesFromMatrix`'s raw planes, held between the build and the normalisation; and
 *  `frustumFarPlane`'s. */
const RAW_PLANES = /* @__PURE__ */ new Float64Array(FRUSTUM_PLANE_VALUES),
  RAW_FAR = /* @__PURE__ */ new Float64Array(4)

/**
 * The six normalized planes of the frustum of a clip matrix — a view-projection, or a
 * projection alone for planes in view space: `clipPlanesFromMatrix`'s, each scaled to a unit
 * normal, so `a*x + b*y + c*z + d` is a signed distance. Under an infinite far plane the z row is
 * (0, 0, 0, near) and the FAR plane `(0, 0, 0, 1)`, a plane no point fails. A matrix of NaN or
 * infinite entries yields NaN or infinite planes without throwing.
 */
export function frustumPlanesFromMatrix(out: Float32Array | Float64Array, m: ArrayLike<number>) {
  // The raw planes in doubles first (`clipPlanesFromMatrix`), then each made unit into `out`: a
  // single-precision `out` rounds once, and `out` may share memory with `m`.
  clipPlanesFromMatrix(RAW_PLANES, m)
  for (let at = 0; at < FRUSTUM_PLANE_VALUES; at += 4) storeUnitPlane(out, at, RAW_PLANES, at)
}

/** Stores the raw plane at `rawAt` of `raw` into `out` at `at`, scaled to a unit normal: one
 *  division by the normal's length — `length3`'s rule, read here from the array —, then four
 *  products; a normal of no length — a bound the matrix does not have — stores `(0, 0, 0, 1)`, the
 *  plane every point satisfies. Everything is computed in double precision before the store, so a
 *  single-precision output rounds only once. No number is handed to a call
 *  (docs/engine/rules-across-files.md, "No garbage in a frame"): a zero normal is known without
 *  one, and only the far branch of the length rule, for components below about 1e-146 or past
 *  about 1e154, calls `hypot3`. */
function storeUnitPlane(
  out: Float32Array | Float64Array,
  at: number,
  raw: Float64Array,
  rawAt: number,
) {
  const a = raw[rawAt],
    b = raw[rawAt + 1],
    c = raw[rawAt + 2],
    d = raw[rawAt + 3]
  const s = a * a + b * b + c * c
  const length =
    a === 0 && b === 0 && c === 0
      ? 0
      : s < NORMAL_SQUARES || s === Infinity
        ? +hypot3(a, b, c)
        : Math.sqrt(s)
  if (length === 0) {
    out[at] = 0
    out[at + 1] = 0
    out[at + 2] = 0
    out[at + 3] = 1
    return
  }
  const reciprocal = 1 / length
  out[at] = a * reciprocal
  out[at + 1] = b * reciprocal
  out[at + 2] = c * reciprocal
  out[at + 3] = d * reciprocal
}

/**
 * The same six planes without normalization: the raw sums and differences of the rows of `m`. The
 * sign of `a*x + b*y + c*z + d` alone decides, without square root or division — this is the form of
 * the exact clip test, where normalizing would shift rounding.
 */
export function clipPlanesFromMatrix(out: Float64Array, m: ArrayLike<number>) {
  // The rows of `m`, all read before the first store, so `out` may share memory with `m`.
  const x0 = m[0],
    x1 = m[4],
    x2 = m[8],
    x3 = m[12]
  const y0 = m[1],
    y1 = m[5],
    y2 = m[9],
    y3 = m[13]
  const z0 = m[2],
    z1 = m[6],
    z2 = m[10],
    z3 = m[14]
  const w0 = m[3],
    w1 = m[7],
    w2 = m[11],
    w3 = m[15]
  out[0] = w0 - x0 // x <= w
  out[1] = w1 - x1
  out[2] = w2 - x2
  out[3] = w3 - x3
  out[4] = w0 + x0 // -w <= x
  out[5] = w1 + x1
  out[6] = w2 + x2
  out[7] = w3 + x3
  out[8] = w0 + y0 // -w <= y
  out[9] = w1 + y1
  out[10] = w2 + y2
  out[11] = w3 + y3
  out[12] = w0 - y0 // y <= w
  out[13] = w1 - y1
  out[14] = w2 - y2
  out[15] = w3 - y3
  out[FAR_PLANE_SLOT * 4] = z0 // z >= 0, FAR
  out[17] = z1
  out[18] = z2
  out[19] = z3
  out[20] = w0 - z0 // z <= w, NEAR
  out[21] = w1 - z1
  out[22] = w2 - z2
  out[23] = w3 - z3
}

/**
 * The FAR plane of a frustum whose projection does not have one, written into `out` at `at`.
 *
 * Engine projection has an INFINITE far plane: its depth row bounds nothing and the
 * clip bounds give a zero plane, which rejects nothing. A caller that wants a far plane at the
 * distance `far` anyway writes it here. That plane is not read from the clip matrix but from the
 * VIEW matrix, whose third row gives view depth `z`: a point is inside when `far + z >= 0`. A
 * non-finite `far` leaves the zero plane in place, meaning a truly unbounded far plane.
 */
export function frustumFarPlane(
  out: Float32Array | Float64Array,
  at: number,
  view: ArrayLike<number>,
  far: number,
  normalize: boolean,
) {
  if (!Number.isFinite(far)) return
  // The four read before the first store, so `out` may share memory with `view`.
  RAW_FAR[0] = view[2]
  RAW_FAR[1] = view[6]
  RAW_FAR[2] = view[10]
  RAW_FAR[3] = view[14] + far
  if (normalize) {
    storeUnitPlane(out, at, RAW_FAR, 0)
    return
  }
  // One word at a time, as `storeUnitPlane` writes: no builtin copy between kinds of array.
  for (let c = 0; c < 4; c++) out[at + c] = RAW_FAR[c]
}

/** The signed distance of `(x, y, z)` to the plane `a, b, c, d` stored at `p[at]` — a distance
 *  for a unit normal, a scaled one otherwise: `a*x + b*y + c*z + d`, summed left to right. */
function planeDistance(p: ArrayLike<number>, at: number, x: number, y: number, z: number) {
  return dotVector3Xyz(p, x, y, z, at) + p[at + 3]
}

/** True when `(x, y, z)` is on the inner side of all six `planes`: the sphere of no radius kept
 *  (`frustumExcludesSphere`); a NaN, comparing false, keeps the point. */
export function frustumContainsPoint(planes: ArrayLike<number>, x: number, y: number, z: number) {
  return !frustumExcludesSphere(planes, x, y, z, 0)
}

/** True when the sphere of centre `(x, y, z)` and radius `reach` lies wholly behind one of the six
 *  unit `planes`: some `planeDistance` below `−reach`, the planes in their slot order at constant
 *  offsets. A NaN, comparing false, keeps the sphere. */
export function frustumExcludesSphere(
  planes: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  reach: number,
) {
  const behind = -reach
  return (
    planeDistance(planes, 0, x, y, z) < behind ||
    planeDistance(planes, 4, x, y, z) < behind ||
    planeDistance(planes, 8, x, y, z) < behind ||
    planeDistance(planes, 12, x, y, z) < behind ||
    planeDistance(planes, FAR_PLANE_SLOT * 4, x, y, z) < behind ||
    planeDistance(planes, 20, x, y, z) < behind
  )
}
