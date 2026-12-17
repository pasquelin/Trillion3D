/**
 * The words of a ray made ready for `rayTriangle` (`triangleRay`), once for every triangle it is
 * tested against: its origin turned to its frame (`TRIANGLE_RAY_ORIGIN`), its shear
 * (`TRIANGLE_RAY_SHEAR`) and the three axes of that frame (`TRIANGLE_RAY_AXES`), the depth last.
 */
export const TRIANGLE_RAY_WORDS = 9
const TRIANGLE_RAY_SHEAR = 3,
  TRIANGLE_RAY_AXES = 6

/**
 * The ray from `origin` along `direction` made ready for `rayTriangle`, in `into` (Woop, Benthin
 * and Wald, "Watertight Ray/Triangle Intersection", JCGT 2013): the axis its direction is longest
 * along, the first of equals, becomes the frame's depth, the two others before it in their cyclic
 * order; the origin is turned to that frame, and the shear that takes the direction onto the depth
 * axis is its two other components over it, then its reciprocal. The twin of `triangleRay` of
 * `../wgsl/geometry.ts` and of `TriangleRay::new` of `packages/math/rust/src/geometry/triangle.rs`.
 */
export function triangleRay(
  origin: ArrayLike<number>,
  direction: ArrayLike<number>,
  into: Float64Array = new Float64Array(TRIANGLE_RAY_WORDS),
) {
  const mx = Math.abs(direction[0]),
    my = Math.abs(direction[1]),
    mz = Math.abs(direction[2])
  const z = mx >= my && mx >= mz ? 0 : my >= mz ? 1 : 2,
    x = (z + 1) % 3,
    y = (x + 1) % 3
  const dz = direction[z]
  into[0] = origin[x]
  into[1] = origin[y]
  into[2] = origin[z]
  into[TRIANGLE_RAY_SHEAR] = direction[x] / dz
  into[TRIANGLE_RAY_SHEAR + 1] = direction[y] / dz
  into[TRIANGLE_RAY_SHEAR + 2] = 1 / dz
  into[TRIANGLE_RAY_AXES] = x
  into[TRIANGLE_RAY_AXES + 1] = y
  into[TRIANGLE_RAY_AXES + 2] = z
  return into
}

/**
 * Where the ray `ray` (`triangleRay`) meets the triangle at `v[at..at + 9]`, either face, for
 * `near < t < far`: its parameter `t` along the ray's direction, or `far` when it misses — a
 * triangle seen edge-on, a hit outside the triangle or the range. Watertight: a ray through an edge
 * two triangles share meets one of them, never neither (`edgeSide`). Term by term and in the order
 * of `TriangleRay::hit` of `packages/math/rust/src/geometry/triangle.rs`; `rayTriangleDistance` of
 * `../wgsl/geometry.ts` is its shader twin (`packages/math/golden/ray_triangle.json`).
 */
export function rayTriangle(
  ray: Float64Array,
  v: ArrayLike<number>,
  at: number,
  near: number,
  far: number,
) {
  range[0] = near
  range[1] = far
  return rayTriangleWithin(ray, v, at, range) ? range[1] : far
}

/** Scratch: the range `rayTriangle` hands on, and the hit written over its far end. */
const range = /* @__PURE__ */ new Float64Array(2)

/**
 * The side of the edge from `(px, py)` to `(qx, qy)` the origin lies on, in the plane across the
 * ray: twice the signed area of the origin and the two corners, taken with the corners in one order
 * whichever way the edge is walked — the two triangles that share it read the one magnitude, each
 * with its own sign, so no rounding leaves a point of the edge out of both. The twin of
 * `rayEdgeSide` of `../wgsl/geometry.ts`.
 */
function edgeSide(px: number, py: number, qx: number, qy: number) {
  if (px > qx || (px === qx && py > qy)) return -(qx * py - qy * px)
  return px * qy - py * qx
}

/**
 * `rayTriangle` of the range `range[0]` (near) to `range[1]` (far): whether the ray meets the
 * triangle there, its parameter then written over `range[1]` — `range` left as it was on a miss.
 * Its bits are `rayTriangle`'s, the one body of both: the form a frame's path calls, no number
 * handed to the call nor back (docs/engine/rules-across-files.md, "No garbage in a frame").
 */
export function rayTriangleWithin(
  ray: Float64Array,
  v: ArrayLike<number>,
  at: number,
  range: Float64Array,
) {
  const x = ray[TRIANGLE_RAY_AXES],
    y = ray[TRIANGLE_RAY_AXES + 1],
    z = ray[TRIANGLE_RAY_AXES + 2]
  const ox = ray[0],
    oy = ray[1],
    oz = ray[2]
  const sx = ray[TRIANGLE_RAY_SHEAR],
    sy = ray[TRIANGLE_RAY_SHEAR + 1]
  const az = v[at + z] - oz,
    bz = v[at + 3 + z] - oz,
    cz = v[at + 6 + z] - oz
  const ax = v[at + x] - ox - sx * az,
    ay = v[at + y] - oy - sy * az
  const bx = v[at + 3 + x] - ox - sx * bz,
    by = v[at + 3 + y] - oy - sy * bz
  const cx = v[at + 6 + x] - ox - sx * cz,
    cy = v[at + 6 + y] - oy - sy * cz
  // Each corner's weight, unscaled: the origin's side of the edge across from it.
  const wa = edgeSide(bx, by, cx, cy),
    wb = edgeSide(cx, cy, ax, ay),
    wc = edgeSide(ax, ay, bx, by)
  if ((wa < 0 || wb < 0 || wc < 0) && (wa > 0 || wb > 0 || wc > 0)) return false
  const sum = wa + wb + wc
  if (sum === 0) return false
  const distance = ((wa * az + wb * bz + wc * cz) * ray[TRIANGLE_RAY_SHEAR + 2]) / sum
  if (!(distance > range[0] && distance < range[1])) return false
  range[1] = distance
  return true
}
