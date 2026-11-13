// The disocclusion mask of the ghost measure (#1598): the pixels of frame k whose surface frame
// k − 1 did not show, built from the REFERENCE world's depth at both frames and their two cameras —
// never from the engine's own rejection — so what a mover uncovers and the mover itself are in it.
// Each pixel of k is carried into k − 1 as a still world (its point, or its direction for the
// sky) and kept when k − 1 shows a surface at the depth it lands at; it is in the mask when the
// depths disagree, or when it lands outside k − 1's picture or behind its camera.
import { multiplyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'

/** One frame's depth and the camera that drew it. */
export interface DepthView {
  width: number
  height: number
  /** Metres ahead of the camera of each pixel's surface (view-space −z), rows top first;
   *  `Infinity`, or any value not above 0, where there is none: the sky. From the engine's
   *  reversed infinite depth, `near / stored`. */
  depth: Float32Array
  /** World to view, column-major (`m[column · 4 + row]`), the eye looking down −z. */
  view: ArrayLike<number>
  /** View to clip, column-major, the one the picture was drawn with, jitter included: its clip
   *  w must not read the view's x nor y (any perspective does not). */
  projection: ArrayLike<number>
}

/** Two depths agree within this share of the farther one: far above the 1e-7 a 32-bit depth
 *  carries and the interpolation's error (none on a plane, `seen`), it still tells apart a
 *  surface 1 m before another at 100 m — a car on its road, a walker before a wall. */
export const DEPTH_TOLERANCE = 0.01

/** The inverse of a depth: 0 for the sky (`Infinity`, not above 0, NaN). */
const inverse = (depth: number) => (depth > 0 ? 1 / depth : 0)

/** Whether two inverse depths agree: their depths within `tolerance` of the farther one. Two
 *  skies agree; a sky and a surface never. */
const agree = (a: number, b: number, tolerance: number) =>
  Math.abs(a - b) <= tolerance * Math.max(a, b)

/**
 * Whether `before` shows a surface of inverse depth `expected` at the point `(px, py)` of its
 * picture, in pixels: the inverse depth interpolated between the four nearest pixel centres —
 * exact on a plane, whose inverse depth is affine across the picture, so a floor seen at a grazing
 * angle is never torn — or the nearest pixel's own, which holds at a silhouette, where the
 * interpolation mixes two surfaces. At a pixel's centre both are that pixel's.
 */
function seen(before: DepthView, px: number, py: number, expected: number, tolerance: number) {
  const { width: w, height: h, depth } = before
  const u = px - 0.5,
    v = py - 0.5
  const x0 = Math.floor(u),
    y0 = Math.floor(v),
    fx = u - x0,
    fy = v - y0
  const xa = Math.max(x0, 0),
    xb = Math.min(x0 + 1, w - 1),
    ya = Math.max(y0, 0) * w,
    yb = Math.min(y0 + 1, h - 1) * w
  const a = inverse(depth[ya + xa]),
    b = inverse(depth[ya + xb]),
    c = inverse(depth[yb + xa]),
    d = inverse(depth[yb + xb])
  const blended = (1 - fy) * ((1 - fx) * a + fx * b) + fy * ((1 - fx) * c + fx * d)
  const nearest = fy < 0.5 ? (fx < 0.5 ? a : b) : fx < 0.5 ? c : d
  return agree(expected, blended, tolerance) || agree(expected, nearest, tolerance)
}

/** Refuses a depth that is not one value a pixel, or a projection whose w reads x or y. */
function checked(view: DepthView, name: string) {
  if (view.depth.length !== view.width * view.height)
    throw new Error(
      `BENCH_GHOST_SIZE: ${name}'s depth holds ${view.depth.length} values for ${view.width}×${view.height}`,
    )
  const projection = Float64Array.from(view.projection)
  if (projection[3] || projection[7])
    throw new Error(`BENCH_GHOST_PROJECTION: ${name}'s clip w reads the view's x or y`)
  return projection
}

/**
 * The pixels of `now` (frame k) whose surface `before` (frame k − 1) did not show: 1 in the mask,
 * 0 elsewhere, one byte a pixel of `now`'s size. A pixel's view point is solved from its depth
 * and its place on the picture through `now`'s projection, carried to `before`'s view by the two
 * cameras (`before.view · now.view⁻¹`), projected there; a sky pixel is carried as a direction.
 */
export function disocclusionMask(now: DepthView, before: DepthView, tolerance = DEPTH_TOLERANCE) {
  const p = checked(now, 'now'),
    q = checked(before, 'before')
  const carry = multiplyMatrix4(
    new Float64Array(16),
    Float64Array.from(before.view),
    invertMatrix4(new Float64Array(16), now.view),
  )
  const { width: w, height: h } = now,
    det = p[0] * p[5] - p[4] * p[1],
    mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const ny = 1 - (2 * y + 1) / h
    for (let x = 0; x < w; x++) {
      const nx = (2 * x + 1) / w - 1,
        i = y * w + x,
        s = inverse(now.depth[i])
      // The view point over its depth, (X, Y, −1, s): its clip x is nx times its clip w, its clip
      // y ny times; two equations in X and Y, finite for the sky (s = 0).
      const cw = p[15] * s - p[11],
        r0 = nx * cw + p[8] - p[12] * s,
        r1 = ny * cw + p[9] - p[13] * s
      const X = (r0 * p[5] - p[4] * r1) / det,
        Y = (p[0] * r1 - r0 * p[1]) / det
      const vx = carry[0] * X + carry[4] * Y - carry[8] + carry[12] * s,
        vy = carry[1] * X + carry[5] * Y - carry[9] + carry[13] * s,
        vz = carry[2] * X + carry[6] * Y - carry[10] + carry[14] * s,
        vw = carry[3] * X + carry[7] * Y - carry[11] + carry[15] * s
      const cx = q[0] * vx + q[4] * vy + q[8] * vz + q[12] * vw,
        cy = q[1] * vx + q[5] * vy + q[9] * vz + q[13] * vw,
        cwBefore = q[3] * vx + q[7] * vy + q[11] * vz + q[15] * vw
      const px = (cx / cwBefore + 1) * 0.5 * before.width,
        py = (1 - cy / cwBefore) * 0.5 * before.height
      const inside =
        -vz > 0 && cwBefore > 0 && px >= 0 && px < before.width && py >= 0 && py < before.height
      if (!inside || !seen(before, px, py, vw / -vz, tolerance)) mask[i] = 1
    }
  }
  return mask
}
