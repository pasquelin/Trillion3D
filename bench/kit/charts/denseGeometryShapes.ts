/**
 * The solid dense contents of the dense geometry (`dense-geometry.ts`), each up to 150 000
 * triangles made by code — the avenue's finer variants about 260 000 —, a pure function of its
 * variant: the avenue's four kinds — a sphere pushed
 * in and out by noise, a torus knot cut fine, a lathe of many rings, a wall of sharp ridges —, the
 * cracks' wavy sheet and great sphere, the seams' two-material sphere and faceted box, the
 * kilometre wall and the ground of fine relief. A size in metres, real.
 */
import type { ChartEngine } from './chart.ts'
import {
  denseGeometryBuilt,
  denseGeometryHalves,
  denseGeometryMerge,
  denseGeometryMoved,
  denseGeometryRelief,
  type DenseShape,
} from './denseGeometryMake.ts'
import {
  denseGeometryFbm,
  denseGeometryPushed,
  denseGeometryRidges,
  denseGeometrySphereLattice,
  type DensePush,
} from './denseGeometryNoise.ts'

/**
 * The sphere `push` pushes out (`denseGeometryPushed`), `around` vertices to a ring and `bands`
 * bands: from welded lists written by hand where the page hands them, else a finely cut
 * `geometry.sphere` pushed vertex by vertex, its seam as the maker leaves it.
 */
export function denseGeometrySphere(
  engine: ChartEngine,
  push: DensePush,
  around: number,
  bands: number,
) {
  const radiusAt = denseGeometryPushed(push)
  const out = (p: Float32Array, at: number) => {
    const x = p[at]!,
      y = p[at + 1]!,
      z = p[at + 2]!
    const length = Math.hypot(x, y, z) || 1
    const scale = radiusAt(x / length, y / length, z / length) / length
    p[at] = x * scale
    p[at + 1] = y * scale
    p[at + 2] = z * scale
  }
  if (!engine.buffer) return denseGeometryMoved(engine.geometry.sphere(1, around, bands), out)
  const { positions, index } = denseGeometrySphereLattice(around, bands)
  for (let at = 0; at < positions.length; at += 3) out(positions, at)
  return denseGeometryBuilt(engine, positions, index)
}

/** The avenue's noise sphere of variant `v`: a metre's radius, its surface a tenth of it in and
 *  out. */
export const avenuePush = (v: number): DensePush => ({
  seed: 11 + v,
  radius: 1,
  amplitude: 0.12,
  frequency: 1.8,
})

/** The windings of the avenue's knots, a pair a variant. */
const WINDINGS = [
  [2, 3],
  [3, 5],
  [2, 5],
  [3, 7],
  [5, 8],
  [4, 7],
] as const

/** The knot of variant `v`: a tube of 2 dm wound along a curve 3.4 m across, 2048 slices along it
 *  and 30 around — about 123 000 triangles —, twice as fine each way past the first variant. */
function knot({ geometry }: ChartEngine, v: number) {
  const [p, q] = WINDINGS[v % WINDINGS.length]!
  return v
    ? geometry.torusKnot(0.9, 0.2, 4096, 32, p, q)
    : geometry.torusKnot(0.9, 0.2, 2048, 30, p, q)
}

/** The lathe of variant `v`: a vase 2.4 m high turned from a profile of 700 points, 88 slices round
 *  — about 123 000 triangles; 1200 by 110 past the first variant —, its sides cut by sharp rings,
 *  more of them each variant. */
function lathe({ geometry }: ChartEngine, v: number) {
  const height = 2.4,
    points = v ? 1200 : 700,
    rings = 14 + 5 * v
  const profile: [number, number][] = [[0, 0]]
  for (let k = 0; k <= points; k++) {
    const y = (height * k) / points
    const body = 0.28 + 0.32 * Math.sin(Math.PI * (y / height) ** 0.8)
    profile.push([body + 0.03 * Math.abs(Math.sin(Math.PI * rings * y)), y])
  }
  profile.push([0, height])
  return geometry.lathe(profile, v ? 110 : 88)
}

/** The relief wall of variant `v`: 3 by 2.4 m of sharp ridges up to 12 cm deep, 280 by 220 cuts —
 *  about 123 000 triangles; 400 by 320 past the first variant —, on a slab that closes its back. */
function reliefWall(engine: ChartEngine, v: number) {
  const ridges = denseGeometryRidges(31 + v, 5)
  const face = denseGeometryRelief(
    engine,
    [3, 2.4],
    v ? [400, 320] : [280, 220],
    (x, y) => 0.12 * ridges(x * 1.3 + 5, y * 1.3 + 5, v),
  )
  const back = engine.geometry.box(3, 2.4, 0.06).translate(0, 0, -0.03)
  return denseGeometryMerge(engine, [{ shape: face }, { shape: back }])
}

/** The avenue's kinds, a row each. */
export type AvenueKind = 'sphere' | 'knot' | 'lathe' | 'relief'

/** The avenue's content of `kind` and variant `v`: about 123 000 triangles for the first, 260 000
 *  for each finer one. */
export function denseGeometryAvenueShape(engine: ChartEngine, kind: AvenueKind, v: number) {
  if (kind === 'sphere') {
    const [around, bands] = v ? [512, 256] : [384, 160]
    return denseGeometrySphere(engine, avenuePush(v), around, bands)
  }
  if (kind === 'knot') return knot(engine, v)
  if (kind === 'lathe') return lathe(engine, v)
  return reliefWall(engine, v)
}

/** The cracks' great sphere: 6 m of radius, 256 by 128 — about 65 000 triangles. */
export const CRACK_PUSH: DensePush = { seed: 77, radius: 6, amplitude: 0.08, frequency: 2.2 }

/** The cracks' wavy sheet: 30 m square, swells of 1.8 m and a rougher noise over them, 180 by 180
 *  cuts — 65 000 triangles —, laid on the ground. */
export function denseGeometrySheet(engine: ChartEngine) {
  const rough = denseGeometryFbm(51, 3)
  const sheet = denseGeometryRelief(
    engine,
    [30, 30],
    [180, 180],
    (x, y) =>
      0.9 * Math.sin(0.45 * x) * Math.cos(0.37 * y) + 0.9 + 0.5 * rough(x * 0.25, y * 0.25, 1),
  )
  return sheet.rotateX(-Math.PI / 2)
}

/** The seams' sphere: a metre's radius pushed by noise, its −x half wearing one material and its
 *  +x half another — about 37 000 triangles. */
export const denseGeometrySeamSphere = (engine: ChartEngine) =>
  denseGeometryHalves(
    denseGeometrySphere(engine, { seed: 91, radius: 1, amplitude: 0.1, frequency: 2 }, 192, 96),
  )

/** The seams' faceted box: 1.6 m, each face cut 64 by 64 — about 49 000 triangles —, its edges
 *  hard: each face's vertices its own. */
export const denseGeometryFacetedBox = ({ geometry }: ChartEngine) =>
  geometry.box(1.6, 1.6, 1.6, 64, 64, 64)

/** The kilometre wall: 1000 m long and 12 m high, ridges up to 40 cm deep, 1000 by 24 cuts, its
 *  face +z, on a slab that closes its back. */
export function denseGeometryLongWall(engine: ChartEngine) {
  const ridges = denseGeometryRidges(61, 4)
  const face = denseGeometryRelief(
    engine,
    [1000, 12],
    [1000, 24],
    (x, y) => 0.4 * ridges(x * 0.05, y * 0.05, 3),
  )
  const back = engine.geometry.box(1000, 12, 0.5).translate(0, 0, -0.25)
  return denseGeometryMerge(engine, [{ shape: face }, { shape: back }])
}

const groundRidges = denseGeometryRidges(71, 4)
const groundRoll = denseGeometryFbm(72, 3)

/** The fine ground's height at its own `x` and `z`, metres: ridges of 6 cm over a roll of 3 cm,
 *  which a pebble or a bolt is set down on. */
export const denseGeometryGroundAt = (x: number, z: number) =>
  0.06 * groundRidges(x * 0.6 + 3, -z * 0.6 + 3, 0) + 0.03 * groundRoll(x * 0.2, -z * 0.2, 2) + 0.03

/** The ground of fine relief: 40 m square, 180 by 180 cuts — about 65 000 triangles —, laid
 *  down: its height at each place `denseGeometryGroundAt`. */
export function denseGeometryGround(engine: ChartEngine): DenseShape {
  const ground = denseGeometryRelief(engine, [40, 40], [180, 180], (x, y) =>
    denseGeometryGroundAt(x, -y),
  )
  return ground.rotateX(-Math.PI / 2)
}
