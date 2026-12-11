/**
 * Oracle of the light grid's cells, a line-by-line port of
 * packages/sdk-browser/src/lighting/tiles/boundsWgsl.ts, every operation rounded to f32: a column's
 * corners, planes and slices; the run of its slices a light meets is `gpuLightGridRunOracle.ts`. The inverse matrix
 * is column-major and maps to the frame of `origin` (`tileViewInverse`), where points are given
 * (`toTileFrame`); `depthRows` are the render matrix's depth and w rows in that frame.
 */
import { LIGHT_SETTINGS } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import { cross, dot } from '../../../packages/math/src/vector/f32Vec3.fixture.ts'
import { DEPTH_NEAR } from '../../../packages/sdk-browser/src/camera/depthConvention.ts'
import { GRID_MAP } from '../../../packages/sdk-browser/src/lighting/tiles/tileCamera.fixture.ts'

export type Vec3 = [number, number, number]
export type TileView = {
  inverseViewProjection: ArrayLike<number>
  origin: ArrayLike<number>
  width: number
  height: number
  /** The render matrix's depth row then its w row, in the pass's frame: eight numbers. */
  depthRows: ArrayLike<number>
}
export type Plane = { n: Vec3; w: number }
/** The grid's cell side in pixels, its slices, and its slice map: `near · B`, `O` and `S` of the
 *  slice `log2(depth · B + O) · S`. */
export type Grid = { cell: number; slices: number; map: Vec3 }
export const GRID: Grid = {
  cell: LIGHT_SETTINGS.tileSize,
  slices: LIGHT_SETTINGS.gridSlices,
  map: GRID_MAP,
}

const map = (g: (a: number) => number): Vec3 => [g(0), g(1), g(2)]
export const add = (a: Vec3, b: Vec3) => map((i) => Math.fround(a[i] + b[i]))
export const sub = (a: Vec3, b: Vec3) => map((i) => Math.fround(a[i] - b[i]))
export const scale = (a: Vec3, s: number) => map((i) => Math.fround(a[i] * s))

export const toTileFrame = (view: TileView, point: Vec3) =>
  map((i) => Math.fround(Math.fround(point[i]) - Math.fround(view.origin[i])))

/** A matrix row's affine image of `(x, y, z)` in f32 steps, as the shader sums it: its terms at
 *  `m[at]`, `m[at + step]`, `m[at + 2·step]`, and its translation at `m[at + 3·step]`. */
function rowOf(m: ArrayLike<number>, at: number, step: number, x: number, y: number, z: number) {
  const term = (k: number, v: number) => Math.fround(Math.fround(m[at + k * step]) * v)
  return Math.fround(
    Math.fround(Math.fround(term(0, x) + term(1, y)) + term(2, z)) + Math.fround(m[at + 3 * step]),
  )
}

function unproject(m: ArrayLike<number>, x: number, y: number, z: number): Vec3 {
  const row = (r: number) => rowOf(m, r, 4, x, y, z)
  const w = row(3)
  return map((r) => Math.fround(row(r) / w))
}

/** `gridSlice`: the slice of a pixel of reverse-Z depth `z` by the grid's slice map. */
export const gridSlice = (z: number, grid = GRID) => {
  const [scale, offset, spread] = grid.map
  const scaled = Math.fround(Math.fround(scale / Math.max(z, 1e-30)) + offset)
  const slice = Math.fround(Math.fround(Math.log2(Math.max(scaled, 1))) * spread)
  return Math.trunc(Math.min(Math.max(slice, 0), grid.slices - 1))
}

/** `cellCorner`: a column's corner — bit 0 the right edge, bit 1 the bottom — at depth `z`. */
export function cellCorner(
  view: TileView,
  cell: [number, number],
  corner: number,
  z: number,
  grid = GRID,
) {
  const edge = (t: number, far: number, extent: number) =>
    far
      ? Math.min(Math.fround(((t + 1) * grid.cell) / extent), 1)
      : Math.fround((t * grid.cell) / extent)
  const x = edge(cell[0], corner & 1, view.width)
  const y = edge(cell[1], corner & 2, view.height)
  return unproject(
    view.inverseViewProjection,
    Math.fround(Math.fround(x * 2) - 1),
    Math.fround(1 - Math.fround(y * 2)),
    Math.fround(z),
  )
}

function inwardPlane(normal: Vec3, point: Vec3, inside: Vec3): Plane {
  const n = scale(normal, Math.fround(1 / Math.fround(Math.sqrt(dot(normal, normal)))))
  const facing = dot(n, sub(inside, point)) >= 0 ? n : scale(n, -1)
  return { n: facing, w: -dot(facing, point) }
}

/** `columnPlane`: the column's four side planes, then its near plane, facing its inside. */
export function cellColumn(view: TileView, cell: [number, number], grid = GRID) {
  const near = (i: number) => cellCorner(view, cell, i ^ (i >> 1), DEPTH_NEAR, grid)
  const deep = (i: number) => cellCorner(view, cell, i ^ (i >> 1), DEPTH_NEAR / 1024, grid)
  const rows = [0, 1, 2, 3].map((c) => cellCorner(view, cell, c, DEPTH_NEAR / 1024, grid))
  const inside = scale(add(add(add(rows[0], rows[1]), rows[2]), rows[3]), 0.25)
  const planes = [0, 1, 2, 3].map((i) =>
    inwardPlane(cross(sub(deep((i + 1) % 4), deep(i)), sub(deep(i), near(i))), near(i), inside),
  )
  planes.push(inwardPlane(cross(sub(deep(1), deep(0)), sub(deep(3), deep(0))), near(0), inside))
  return planes
}

const sphereBehind = (plane: Plane, centre: Vec3, radius: number) =>
  Math.fround(dot(plane.n, centre) + plane.w) < -radius

/** `sphereInColumn`: not wholly behind any of the column's planes. */
export const sphereInColumn = (column: Plane[], centre: Vec3, radius: number) =>
  column.every((plane) => !sphereBehind(plane, centre, radius))

/** `depthOf`: the depth the render matrix gives a point of the pass's frame, `w` its divisor. */
export function depthOf(view: TileView, p: Vec3) {
  const row = (o: number) => rowOf(view.depthRows, o, 1, p[0], p[1], p[2])
  return { z: row(0), w: row(4) }
}
