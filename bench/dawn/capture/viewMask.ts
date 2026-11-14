// The pixels of an image each instanced mesh drew (#1598), found by the geometry alone where the
// view's colours tell no mesh from another — the motion view paints a box and the one inside it
// alike: every instance's box projected through the camera, its silhouette (the convex hull of its
// eight corners) filled on a grid of samples, one every `stride` pixels at its centre, the box
// whose nearest corner is nearest winning a sample. A box enclosing another at its centre — a mesh drawn
// over another, a touch larger — wins it. A sample no box covers is the rest: the ground, the sky.
import { multiplyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** An instanced mesh as an image drew it: its world matrix and its instances' matrices in its own
 *  frame (16 numbers each, column-major), their count, and its geometry's box. */
export type InstancedShot = {
  world: Float64Array
  matrices: Float32Array
  count: number
  min: readonly [number, number, number]
  max: readonly [number, number, number]
}

/** A grid of samples over a `width × height` image: `owner` the mesh each sample shows (its index,
 *  −1 none), `depth` the distance ahead of the nearest corner of the box that won it. */
export type OwnerGrid = {
  width: number
  height: number
  stride: number
  columns: number
  rows: number
  owner: Int32Array
  depth: Float32Array
}

type Point = [number, number]

/** The convex hull of `points`, its corners in order around it, a point inside or on an edge
 *  left out. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: readonly Point[]) => {
    const hull: Point[] = []
    for (const p of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0)
        hull.pop()
      hull.push(p)
    }
    hull.pop()
    return hull
  }
  return [...half(sorted), ...half([...sorted].reverse())]
}

/** The silhouette of the box `min`–`max` placed by `toClip` (its frame to clip space) on a
 *  `width × height` image, pixels from the top left, and its nearest corner's distance ahead
 *  (clip w); `null` where a corner lies behind the eye. */
export function boxSilhouette(
  toClip: Float64Array,
  min: readonly number[],
  max: readonly number[],
  width: number,
  height: number,
) {
  const corners: Point[] = []
  let near = Infinity
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? max[0] : min[0],
      y = c & 2 ? max[1] : min[1],
      z = c & 4 ? max[2] : min[2]
    const w = toClip[3] * x + toClip[7] * y + toClip[11] * z + toClip[15]
    if (!(w > 1e-6)) return null
    const cx = toClip[0] * x + toClip[4] * y + toClip[8] * z + toClip[12]
    const cy = toClip[1] * x + toClip[5] * y + toClip[9] * z + toClip[13]
    corners.push([(cx / w / 2 + 0.5) * width, (0.5 - cy / w / 2) * height])
    near = Math.min(near, w)
  }
  return { hull: convexHull(corners), near }
}

/** Gives the samples of `grid` that `hull` covers to mesh `k`, where `near` is nearer than what
 *  holds them. */
export function fillHull(grid: OwnerGrid, hull: readonly Point[], near: number, k: number) {
  const { stride, columns, rows, owner, depth } = grid
  const ys = hull.map((p) => p[1])
  const first = Math.max(0, ceilDiv(minOf(ys) - 0.5, stride))
  const last = Math.min(rows - 1, Math.floor((maxOf(ys) - 0.5) / stride))
  for (let row = first; row <= last; row++) {
    const y = row * stride + 0.5
    let left = Infinity,
      right = -Infinity
    for (let e = 0; e < hull.length; e++) {
      const [ax, ay] = hull[e],
        [bx, by] = hull[(e + 1) % hull.length]
      if (y < ay === y < by) continue // the edge does not cross the row
      const x = ax + ((y - ay) * (bx - ax)) / (by - ay)
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
    const from = Math.max(0, ceilDiv(left - 0.5, stride))
    const to = Math.min(columns - 1, Math.floor((right - 0.5) / stride))
    for (let column = from; column <= to; column++) {
      const s = row * columns + column
      if (near < depth[s]) {
        depth[s] = near
        owner[s] = k
      }
    }
  }
}

/** Which of `meshes` each sample of a `width × height` image shows, sampled every `stride` pixels,
 *  seen through `viewProjection` (world to clip, column-major) (`OwnerGrid`). */
export function ownerGrid(
  meshes: readonly InstancedShot[],
  viewProjection: Float64Array,
  width: number,
  height: number,
  stride: number,
): OwnerGrid {
  const columns = ceilDiv(width, stride),
    rows = ceilDiv(height, stride)
  const grid: OwnerGrid = {
    ...{ width, height, stride, columns, rows },
    owner: new Int32Array(columns * rows).fill(-1),
    depth: new Float32Array(columns * rows).fill(Infinity),
  }
  const meshClip = new Float64Array(16),
    local = new Float64Array(16),
    toClip = new Float64Array(16)
  meshes.forEach((mesh, k) => {
    multiplyMatrix4(meshClip, viewProjection, mesh.world)
    for (let i = 0; i < mesh.count; i++) {
      local.set(mesh.matrices.subarray(i * 16, i * 16 + 16))
      multiplyMatrix4(toClip, meshClip, local)
      const box = boxSilhouette(toClip, mesh.min, mesh.max, width, height)
      if (box) fillHull(grid, box.hull, box.near, k)
    }
  })
  return grid
}

/** The red at which a sample reads full (0–255): in the motion view (`taa-motion`), a motion of
 *  16 render pixels an image or more (`MOTION_SHOWN_FULL`, `post/taa/rejectionWgsl.ts`). */
export const FULL_RED = 250

/** Per mesh of `grid`, then the rest: the samples it owns, their mean red, green and blue (0–255)
 *  in `rgba` (the grid's samples, RGBA, rows top first), and the share whose red is full. */
export function ownedColours(grid: OwnerGrid, rgba: Uint8Array, meshes: number) {
  const sums = Array.from({ length: meshes + 1 }, () => ({ n: 0, r: 0, g: 0, b: 0, full: 0 }))
  for (let s = 0; s < grid.owner.length; s++) {
    const sum = sums[grid.owner[s] < 0 ? meshes : grid.owner[s]]
    const red = rgba[s * 4]
    sum.n++
    sum.r += red
    sum.g += rgba[s * 4 + 1]
    sum.b += rgba[s * 4 + 2]
    if (red >= FULL_RED) sum.full++
  }
  return sums.map(({ n, r, g, b, full }) => ({
    samples: n,
    rgb: n ? ([r / n, g / n, b / n] as const) : null,
    full: n ? full / n : 0,
  }))
}
