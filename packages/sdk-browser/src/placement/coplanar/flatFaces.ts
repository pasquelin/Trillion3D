import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { readPoints } from '../../../../sdk-core/src/world/geometry/bounds.ts'
import { everyTriangle } from '../../../../sdk-core/src/world/geometry/corners.ts'
import { length3, orient2 } from '../../../../math/src/vector/vector.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/**
 * THE FLAT FACES OF A PRIMITIVE, as the coplanar detector reads them (`coplanarLayers.ts`): its triangles grouped by the plane
 * they lie in (normal and offset, in the primitive's own space), each group kept as the rectangle that bounds it in its plane —
 * a corner `origin` and two sides `side0`, `side1`, square to each other, whose cross product is the group's front normal — and
 * a 16 × 16 mask of the cells of that rectangle whose centre one of its triangles covers. At most `FLAT_FACES_MAX` groups, the
 * largest by area: a box keeps its six faces, a curved surface its largest facets. Made once a geometry and version
 * (`flatFacesOf`); nothing per frame.
 */
export interface FlatFaces {
  /** The groups kept. */
  readonly count: number
  /** `FACE_FLOATS` numbers a group: `origin` (3), `side0` (3), `side1` (3); `side0 × side1` points along its front normal. */
  readonly planes: Float64Array
  /** `MASK_WORDS` words a group: cell `(i, j)` (`i` along `side0`) is bit `j * MASK_SIDE + i`. */
  readonly masks: Uint32Array
}

/** Groups a table keeps at most, the largest by area. */
const FLAT_FACES_MAX = 64
/** Cells of a mask's side, and its words. */
export const MASK_SIDE = 16,
  MASK_WORDS = (MASK_SIDE * MASK_SIDE) / 32
/** Numbers a group takes in `planes`, and where each vector starts. */
export const FACE_FLOATS = 9,
  FACE_ORIGIN = 0,
  FACE_SIDE0 = 3,
  FACE_SIDE1 = 6

/** Two triangles lie in one plane of their primitive when their unit normals differ by at most this on each axis, and their
 *  offsets by at most this share of the primitive's extent: float rounding of one plane's vertices, never two planes. */
const SAME_NORMAL = 2 ** -16,
  SAME_OFFSET = 2 ** -20
/** A triangle whose doubled area is under this share of the extent squared has no plane. */
const NO_AREA = 2 ** -40

/** A group being gathered: its plane, its area, and its triangles. */
type Group = { n: [number, number, number]; d: number; area: number; tris: number[] }

/** The corners of triangle `t` of `points` by `index` (three a vertex, `index` none for a list). */
const corner = (index: ArrayLike<number> | null, t: number, k: number) =>
  index ? index[3 * t + k] : 3 * t + k

/** The extent of `points`: the largest distance of a vertex coordinate from zero, at least one. */
function extentOf(points: ArrayLike<number>) {
  let most = 1
  for (let i = 0; i < points.length; i++) most = Math.max(most, Math.abs(points[i]))
  return most
}

/** The triangles of `points` and `index` grouped by plane. */
function gather(points: ArrayLike<number>, index: ArrayLike<number> | null, triangles: number) {
  const extent = extentOf(points)
  const byKey = new Map<number, Group[]>()
  const groups: Group[] = []
  for (let t = 0; t < triangles; t++) {
    const a = 3 * corner(index, t, 0),
      b = 3 * corner(index, t, 1),
      c = 3 * corner(index, t, 2)
    // Scalars, no array a triangle: a mesh of a million triangles is read in one pass.
    const ex = points[b] - points[a],
      ey = points[b + 1] - points[a + 1],
      ez = points[b + 2] - points[a + 2]
    const fx = points[c] - points[a],
      fy = points[c + 1] - points[a + 1],
      fz = points[c + 2] - points[a + 2]
    const x = ey * fz - ez * fy,
      y = ez * fx - ex * fz,
      z = ex * fy - ey * fx
    const doubled = length3(x, y, z)
    if (!(doubled > NO_AREA * extent * extent)) continue
    const nx = x / doubled,
      ny = y / doubled,
      nz = z / doubled
    const d = nx * points[a] + ny * points[a + 1] + nz * points[a + 2]
    const key = planeHash(nx, ny, nz, d / extent)
    let list = byKey.get(key)
    if (!list) byKey.set(key, (list = []))
    let group: Group | undefined
    for (const g of list)
      if (
        Math.abs(g.n[0] - nx) <= SAME_NORMAL &&
        Math.abs(g.n[1] - ny) <= SAME_NORMAL &&
        Math.abs(g.n[2] - nz) <= SAME_NORMAL &&
        Math.abs(g.d - d) <= SAME_OFFSET * extent
      ) {
        group = g
        break
      }
    if (!group) {
      group = { n: [nx, ny, nz], d, area: 0, tris: [] }
      list.push(group)
      groups.push(group)
    }
    group.area += doubled / 2
    group.tris.push(t)
  }
  return groups
}

/** A number for a plane of unit normal `n` and offset `d` (in extents), quantized: one plane's triangles share it. */
function planeHash(nx: number, ny: number, nz: number, d: number) {
  const q = (v: number) => Math.round(v * 2 ** 14) | 0
  return (
    (Math.imul(q(nx), 73856093) ^
      Math.imul(q(ny), 19349663) ^
      Math.imul(q(nz), 83492791) ^
      Math.imul(q(d), 2654435761 | 0)) >>>
    0
  )
}

/** The unit direction, among the edges of `g`'s first triangle, along which the rectangle bounding `g` in its plane is the
 *  smallest: a quad's side, never its diagonal. */
function tightestEdge(g: Group, points: ArrayLike<number>, index: ArrayLike<number> | null) {
  const [nx, ny, nz] = g.n
  let best: [number, number, number] = [0, 0, 0],
    least = Infinity
  for (let k = 0; k < 3; k++) {
    const a = 3 * corner(index, g.tris[0], k),
      b = 3 * corner(index, g.tris[0], (k + 1) % 3)
    const e = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
    const l = length3(e[0], e[1], e[2])
    if (!(l > 0)) continue
    const u = [e[0] / l, e[1] / l, e[2] / l]
    const v = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]]
    let s0 = Infinity,
      t0 = Infinity,
      s1 = -Infinity,
      t1 = -Infinity
    for (const t of g.tris)
      for (let c = 0; c < 3; c++) {
        const p = 3 * corner(index, t, c)
        const s = points[p] * u[0] + points[p + 1] * u[1] + points[p + 2] * u[2],
          w = points[p] * v[0] + points[p + 1] * v[1] + points[p + 2] * v[2]
        s0 = Math.min(s0, s)
        t0 = Math.min(t0, w)
        s1 = Math.max(s1, s)
        t1 = Math.max(t1, w)
      }
    const area = (s1 - s0) * (t1 - t0)
    if (area < least) [least, best] = [area, [u[0], u[1], u[2]]]
  }
  return best
}

/** Writes group `g`'s rectangle into `planes` at group `k` and its mask into `masks`. */
function lay(
  g: Group,
  k: number,
  points: ArrayLike<number>,
  index: ArrayLike<number> | null,
  out: { planes: Float64Array; masks: Uint32Array },
) {
  const [nx, ny, nz] = g.n
  const a = 3 * corner(index, g.tris[0], 0)
  // The first side along the edge of the first triangle that bounds the group tightest, the second square to it in the plane:
  // side0 × side1 = normal.
  const [ux, uy, uz] = tightestEdge(g, points, index)
  const vx = ny * uz - nz * uy,
    vy = nz * ux - nx * uz,
    vz = nx * uy - ny * ux
  const [ox, oy, oz] = [points[a], points[a + 1], points[a + 2]]
  const st = (v: number): [number, number] => {
    const [px, py, pz] = [points[v] - ox, points[v + 1] - oy, points[v + 2] - oz]
    return [px * ux + py * uy + pz * uz, px * vx + py * vy + pz * vz]
  }
  let s0 = Infinity,
    t0 = Infinity,
    s1 = -Infinity,
    t1 = -Infinity
  for (const t of g.tris)
    for (let c = 0; c < 3; c++) {
      const [s, u] = st(3 * corner(index, t, c))
      s0 = Math.min(s0, s)
      t0 = Math.min(t0, u)
      s1 = Math.max(s1, s)
      t1 = Math.max(t1, u)
    }
  const [ws, wt] = [s1 - s0, t1 - t0]
  const at = k * FACE_FLOATS
  out.planes.set(
    [
      ...[ox + s0 * ux + t0 * vx, oy + s0 * uy + t0 * vy, oz + s0 * uz + t0 * vz],
      ...[ux * ws, uy * ws, uz * ws],
      ...[vx * wt, vy * wt, vz * wt],
    ],
    at,
  )
  for (const t of g.tris) {
    const corners = [0, 1, 2].map((c) => {
      const [s, u] = st(3 * corner(index, t, c))
      return [((s - s0) / (ws || 1)) * MASK_SIDE, ((u - t0) / (wt || 1)) * MASK_SIDE] as const
    })
    cover(corners, out.masks, k * MASK_WORDS)
  }
}

/** Sets in the mask at `base` the cells whose centre the triangle `p` (in cells) covers, its edges included. */
function cover(p: readonly (readonly [number, number])[], masks: Uint32Array, base: number) {
  const turn = Math.sign(orient2(p[0], p[1], p[2][0], p[2][1]))
  const clampCell = (v: number) => clamp(v, 0, MASK_SIDE - 1)
  const i0 = clampCell(Math.floor(Math.min(p[0][0], p[1][0], p[2][0]) - 0.5)),
    i1 = clampCell(Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]) - 0.5)),
    j0 = clampCell(Math.floor(Math.min(p[0][1], p[1][1], p[2][1]) - 0.5)),
    j1 = clampCell(Math.ceil(Math.max(p[0][1], p[1][1], p[2][1]) - 0.5))
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const [x, y] = [i + 0.5, j + 0.5]
      const inside =
        orient2(p[0], p[1], x, y) * turn >= 0 &&
        orient2(p[1], p[2], x, y) * turn >= 0 &&
        orient2(p[2], p[0], x, y) * turn >= 0
      if (inside) masks[base + ((j * MASK_SIDE + i) >>> 5)] |= 1 << ((j * MASK_SIDE + i) % 32)
    }
}

/** The larger area first, then the earlier first triangle: a total order, each triangle in one
 *  group. */
const larger = (a: Pick<Group, 'area' | 'tris'>, b: Pick<Group, 'area' | 'tris'>) =>
  b.area - a.area || a.tris[0] - b.tris[0]

/** The first `most` of `groups` in the order `larger` sorts them — the same as sorting them all —,
 *  kept as they come: a curved mesh of a million triangles is a million groups, never sorted.
 *  @internal Read by coplanarLayers.test.ts. */
export function largest<G extends Pick<Group, 'area' | 'tris'>>(groups: G[], most: number) {
  const kept: G[] = []
  for (const g of groups) {
    if (kept.length === most && larger(g, kept[most - 1]) >= 0) continue
    let low = 0,
      high = kept.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (larger(kept[mid], g) < 0) low = mid + 1
      else high = mid
    }
    kept.splice(low, 0, g)
    if (kept.length > most) kept.pop()
  }
  return kept
}

/** @internal The flat faces of the triangles of `points` by `index` (none: a list, three vertices a triangle). */
export function flatFaces(points: ArrayLike<number>, index: ArrayLike<number> | null): FlatFaces {
  const triangles = Math.floor((index ? index.length : points.length / 3) / 3)
  const groups = largest(gather(points, index, triangles), FLAT_FACES_MAX)
  const out = {
    count: groups.length,
    planes: new Float64Array(groups.length * FACE_FLOATS),
    masks: new Uint32Array(groups.length * MASK_WORDS),
  }
  groups.forEach((g, k) => lay(g, k, points, index, out))
  return out
}

/** The table of no flat face: a geometry that holds it is laid by the detector on no face. */
export const NO_FLAT_FACES: FlatFaces = Object.freeze({
  count: 0,
  planes: new Float64Array(0),
  masks: new Uint32Array(0),
})

/** Each geometry's table, with the version it was made at. */
const made = new WeakMap<Geometry, { version: number; faces: FlatFaces }>()

/** Holds `faces` as `geometry`'s at its version, made where its triangles were cut, off the main
 *  thread (`geometry/work/task.ts`): `flatFacesOf` reads them, never makes them again. */
export function holdFlatFaces(geometry: Geometry, faces: FlatFaces) {
  made.set(geometry, { version: geometry.version, faces })
}

/** The flat faces of `geometry`, made at its first read and again when its version moves; none for a geometry of no
 *  positions. */
export function flatFacesOf(geometry: Geometry): FlatFaces | undefined {
  const position = geometry.attributes.position
  if (!position) return undefined
  const held = made.get(geometry)
  if (held?.version === geometry.version) return held.faces
  // Every triangle's corners, read as the engine reads a geometry's (an index naming no vertex left out).
  const faces = flatFaces(readPoints(position), everyTriangle(geometry))
  made.set(geometry, { version: geometry.version, faces })
  return faces
}
