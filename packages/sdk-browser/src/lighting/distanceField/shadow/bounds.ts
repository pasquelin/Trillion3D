import { hypot3 } from '../../../../../math/src/float/hypot.ts'
import { NORMAL_SQUARES } from '../../../../../math/src/vector/vector.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../sdk-core/src/page/format.ts'
import { DFSH_PLANES } from './layout.ts'

/**
 * WHERE A SUN'S VOLUME LIES, from a cube of the scene: the sphere that holds it, the hull the meshes are culled to — the
 * cube's planes that face away from the light, and the planes of the silhouette edges of the cube, extruded along the light,
 * which bound every mesh that can cast a shadow onto it — and the space the meshes are listed in, a tile grid across the light
 * over that sphere. Distances are metres in, centimetres out; positions are the eye's.
 */

/** The bounds of a volume: the hull's planes (`(n, w)`, `dot(n, p) - w` positive outside, `p` from
 *  the eye, in centimetres), the sphere that holds the volume — its centre from the eye and its radius,
 *  centimetres — and the light's right and up across it. Two radii: `radius`, the sphere's own, which
 *  the grid of tiles and the boxes' growth read; `roundedRadius`, that radius rounded up to a whole
 *  centimetre, which the shadow space's scale reads (a volume whose radius moves by less than a
 *  centimetre keeps its space). */
export interface VolumeBounds {
  readonly planes: Float32Array
  readonly planeCount: number
  readonly centre: [number, number, number]
  readonly radius: number
  readonly roundedRadius: number
  readonly right: [number, number, number]
  readonly up: [number, number, number]
}

/** Bounds as `hullOfCorners` writes them in place. */
type Written = { -readonly [K in keyof VolumeBounds]: VolumeBounds[K] }

/** Bounds to write a volume's into (`boxBounds`, `sliceBounds`): made once by a caller that bounds
 *  a volume at each image, which then makes nothing. */
export const createVolumeBounds = (): VolumeBounds => ({
  planes: new Float32Array(DFSH_PLANES * 4),
  planeCount: 0,
  centre: [0, 0, 0],
  radius: 0,
  roundedRadius: 0,
  right: [0, 0, 0],
  up: [0, 0, 0],
})

/** The vectors the bounds are worked in, made once: the cube's eight corners and six face normals, and
 *  the scratch of each step (the cube's middle, the sphere's centre, two edges, a
 *  difference, a normal, a plane's normal, the light's direction, right and up); and the hull's planes before they are
 *  written out, four numbers each (at most the six faces and the twelve edges). */
const vectors = (count: number) => Array.from({ length: count }, () => new Float64Array(3))
const CORNERS = vectors(8)
const FACES = vectors(6)
const [MIDDLE, SPHERE, U, V, W, N, EDGE, RIGHT, LIGHT, UP] = vectors(10)
const AXIS_Y = new Float64Array([0, 1, 0])
const AXIS_X = new Float64Array([1, 0, 0])
const PLANES = new Float64Array(4 * 18)

// The vector arithmetic of the hull, worked here on this file's own vectors and handed back in place or as a boolean: the shared vector
// helpers read and write any caller's arrays, each double read or written so boxed, and a length or a dot handed back from a call the
// optimiser leaves in place is boxed too. Each reads and writes these vectors alone, never the caller's arrays: a read of one site that
// meets both kinds hands its doubles back boxed. Their terms and orders are the shared ones (`subVector3`, `writeCrossVector3`,
// `dotVector3`, `length3`).

/** `out = a - b`. */
function sub(out: Float64Array, a: Float64Array, b: Float64Array) {
  out[0] = a[0] - b[0]
  out[1] = a[1] - b[1]
  out[2] = a[2] - b[2]
  return out
}

/** `out = a × b`, the six read before the first write. */
function cross(out: Float64Array, a: Float64Array, b: Float64Array) {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    bx = b[0],
    by = b[1],
    bz = b[2]
  out[0] = ay * bz - az * by
  out[1] = az * bx - ax * bz
  out[2] = ax * by - ay * bx
}

/** `v` scaled to unit length in place; unchanged in direction where it has no length. */
function normalise(v: Float64Array) {
  const x = v[0],
    y = v[1],
    z = v[2]
  const sq = x * x + y * y + z * z
  const length = sq < NORMAL_SQUARES || sq === Infinity ? +hypot3(x, y, z) : Math.sqrt(sq)
  const s = 1 / (length || 1)
  v[0] = x * s
  v[1] = y * s
  v[2] = z * s
}

/** Whether the face of normal `n` turns its back to the light (`dot(n, LIGHT) < 0`). */
const backTo = (n: Float64Array) => n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2] < 0

/** Whether the faces of normals `a` and `b` lie on two sides of the light: an edge between them is of the silhouette. */
function silhouette(a: Float64Array, b: Float64Array) {
  const toA = a[0] * LIGHT[0] + a[1] * LIGHT[1] + a[2] * LIGHT[2]
  const toB = b[0] * LIGHT[0] + b[1] * LIGHT[1] + b[2] * LIGHT[2]
  return !(toA * toB >= 0)
}

/** The unit normal of the plane of the edges `u` and `v` written into `out`, turned to face away from
 *  the cube's middle as seen from the point `through`. */
function facingAway(out: Float64Array, u: Float64Array, v: Float64Array, through: Float64Array) {
  cross(N, u, v)
  normalise(N)
  sub(W, MIDDLE, through)
  const s = N[0] * W[0] + N[1] * W[1] + N[2] * W[2] > 0 ? -1 : 1
  out[0] = N[0] * s
  out[1] = N[1] * s
  out[2] = N[2] * s
  return out
}

/** The plane `(n, dot(n, through))` kept as the hull's plane number `at`. */
function putPlane(at: number, n: Float64Array, through: Float64Array) {
  PLANES[4 * at] = n[0]
  PLANES[4 * at + 1] = n[1]
  PLANES[4 * at + 2] = n[2]
  PLANES[4 * at + 3] = n[0] * through[0] + n[1] * through[1] + n[2] * through[2]
}

/** The faces that meet at each of the cube's twelve edges, two face indices each (near, left, right,
 *  top, bottom, far), and the two corners that end each edge, flat. */
const ADJACENT = [0, 2, 0, 4, 0, 1, 0, 3, 2, 3, 4, 2, 1, 4, 3, 1, 2, 5, 4, 5, 1, 5, 3, 5]
const EDGE_CORNERS = [0, 1, 1, 3, 3, 2, 2, 0, 0, 4, 1, 5, 3, 7, 2, 6, 4, 5, 5, 7, 7, 6, 6, 4]
/** The three corners that span each face, flat: near, left, right, top, bottom, far. */
const FACE_CORNERS = [3, 2, 0, 7, 6, 2, 0, 4, 5, 2, 6, 4, 5, 7, 3, 4, 6, 7]
/** The signs, along the right and up, of a face's four corners: top right, bottom right, top
 *  left, bottom left. */
const CORNER_SIGNS = [1, 1, 1, -1, -1, 1, -1, -1]

/**
 * The bounds of the cube of half side `half` (metres) about `centre` (metres, from the eye), for the light shining from the direction
 * `toLight` (a unit vector): the hull of the cube and of the space it sweeps toward the light, for a volume of
 * the scene (the surface cache's cube about the view), written into `into`.
 */
export function boxBounds(
  centre: readonly [number, number, number],
  half: number,
  toLight: readonly number[],
  into: VolumeBounds = createVolumeBounds(),
): VolumeBounds {
  // The cube's corners in a fixed order: top right, bottom right, top left, bottom left, near then far.
  for (let corner = 0; corner < 8; corner++) {
    const sx = CORNER_SIGNS[2 * (corner % 4)],
      sy = CORNER_SIGNS[2 * (corner % 4) + 1]
    CORNERS[corner][0] = centre[0] + sx * half
    CORNERS[corner][1] = centre[1] + sy * half
    CORNERS[corner][2] = centre[2] + (corner < 4 ? half : -half)
  }
  for (let k = 0; k < 3; k++) SPHERE[k] = centre[k]
  // The radius written before the hull reads it: handed as a number, it would be boxed.
  ;(into as Written).radius = half * Math.sqrt(3) * CM
  return hullOfCorners(toLight, into)
}

/** The slice of a view's frustum between depths `near` and `far` (metres), seen from the eye along `forward`, `right` and `up` (unit) with the half-field tangents `tan`, and the sphere that holds it: the centre at depth `centre`, radius `radius` (metres). */
export interface FrustumSlice {
  readonly forward: ArrayLike<number>
  readonly right: ArrayLike<number>
  readonly up: ArrayLike<number>
  readonly tan: readonly [number, number]
  readonly near: number
  readonly far: number
  readonly centre: number
  readonly radius: number
}

/**
 * The bounds of a slice of the view's frustum (positions from the eye), for the light shining from `toLight`: the hull of the slice and of the space it
 * sweeps toward the light, in the cube's order of corners (the slice's near corners first), the sphere that holds it (`FrustumSlice`).
 */
export function sliceBounds(
  slice: FrustumSlice,
  toLight: readonly number[],
  into: VolumeBounds = createVolumeBounds(),
): VolumeBounds {
  const { forward, right, up, tan, near, far } = slice
  for (let corner = 0; corner < 8; corner++) {
    const sx = CORNER_SIGNS[2 * (corner % 4)],
      sy = CORNER_SIGNS[2 * (corner % 4) + 1]
    const depth = corner < 4 ? near : far
    for (let k = 0; k < 3; k++)
      CORNERS[corner][k] =
        forward[k] * depth + right[k] * sx * depth * tan[0] + up[k] * sy * depth * tan[1]
  }
  for (let k = 0; k < 3; k++) SPHERE[k] = forward[k] * slice.centre
  ;(into as Written).radius = slice.radius * CM
  return hullOfCorners(toLight, into)
}

/** The hull of the eight `CORNERS` (a cube's) and what they sweep toward the light, the bounding sphere `SPHERE` of the radius `into.radius`
 *  holds (centimetres, written by the caller), written into `into`, which it returns. */
function hullOfCorners(toLight: readonly number[], into: VolumeBounds): VolumeBounds {
  // The light read once into a vector of the hull's: the steps below read it alone.
  LIGHT[0] = toLight[0]!
  LIGHT[1] = toLight[1]!
  LIGHT[2] = toLight[2]!
  orientFaces()
  let planes = 0
  // The faces that turn their back to the light.
  for (let face = 0; face < 6; face++)
    if (backTo(FACES[face])) putPlane(planes++, FACES[face], CORNERS[FACE_CORNERS[3 * face]])
  writeHull(into as Written, extrudeSilhouette(planes))
  return into
}

/** The cube's middle (`MIDDLE`) and each face's plane through three of its corners, its normal turned away from the middle (`FACES`). */
function orientFaces() {
  for (let k = 0; k < 3; k++) {
    let sum = 0
    for (let corner = 0; corner < 8; corner++) sum += CORNERS[corner][k]
    MIDDLE[k] = sum / 8
  }
  for (let face = 0; face < 6; face++) {
    const a = CORNERS[FACE_CORNERS[3 * face]]
    const b = CORNERS[FACE_CORNERS[3 * face + 1]]
    const c = CORNERS[FACE_CORNERS[3 * face + 2]]
    facingAway(FACES[face], sub(U, b, a), sub(V, c, a), a)
  }
}

/** The silhouette edges, where a face toward the light meets one away from it, extruded toward it: each a plane put after the first
 *  `planes`; how many planes there are then. */
function extrudeSilhouette(planes: number) {
  for (let edge = 0; edge < 12; edge++) {
    const a = ADJACENT[2 * edge],
      b = ADJACENT[2 * edge + 1]
    if (!silhouette(FACES[a], FACES[b])) continue
    const first = CORNERS[EDGE_CORNERS[2 * edge]],
      second = CORNERS[EDGE_CORNERS[2 * edge + 1]]
    sub(U, first, second)
    const ux = U[0],
      uy = U[1],
      uz = U[2]
    const sq = ux * ux + uy * uy + uz * uz
    const reach = sq < NORMAL_SQUARES || sq === Infinity ? +hypot3(ux, uy, uz) : Math.sqrt(sq)
    for (let k = 0; k < 3; k++) EDGE[k] = first[k] + LIGHT[k] * reach
    facingAway(RIGHT, sub(U, second, first), sub(V, EDGE, first), first)
    putPlane(planes++, RIGHT, first)
  }
  return planes
}

/** The hull's first `planes` planes (`PLANES`, at most `DFSH_PLANES`), its bounding sphere and the light's right and up, into `out`. */
function writeHull(out: Written, planes: number) {
  const hull = out.planes
  hull.fill(0)
  const count = Math.min(planes, DFSH_PLANES)
  for (let k = 0; k < count; k++) {
    hull[4 * k] = PLANES[4 * k]
    hull[4 * k + 1] = PLANES[4 * k + 1]
    hull[4 * k + 2] = PLANES[4 * k + 2]
    hull[4 * k + 3] = PLANES[4 * k + 3] * CM
  }
  out.planeCount = count | 0
  for (let k = 0; k < 3; k++) out.centre[k] = SPHERE[k] * CM
  out.roundedRadius = Math.ceil(out.radius)
  // The light's right and up: any pair across it, stable while the light is.
  cross(RIGHT, Math.abs(LIGHT[1]) < 0.999 ? AXIS_Y : AXIS_X, LIGHT)
  normalise(RIGHT)
  cross(UP, LIGHT, RIGHT)
  for (let k = 0; k < 3; k++) {
    out.right[k] = RIGHT[k] * 1
    out.up[k] = UP[k] * 1
  }
}
