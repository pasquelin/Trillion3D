/**
 * The solid dense contents of the dense geometry (`dense-geometry.ts`), each a few hundred thousand
 * triangles made by code, a pure function of its variant: the avenue's four kinds — a sphere pushed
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
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { hypot3 } from '../../../packages/math/src/float/hypot.ts'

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
    const length = hypot3(x, y, z) || 1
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
 *  out — about 260 000 triangles. */
const avenuePush = (v: number): DensePush => ({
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

/** The knot of variant `v`: a tube of 2 dm wound along a curve 3.4 m across, 4096 slices along it
 *  and 40 around — about 330 000 triangles. */
function knot({ geometry }: ChartEngine, v: number) {
  const [p, q] = WINDINGS[v % WINDINGS.length]!
  return geometry.torusKnot(0.9, 0.2, 4096, 40, p, q)
}

/** The lathe of variant `v`: a vase 2.4 m high turned from a profile of 1200 points, 144 slices
 *  round — about 345 000 triangles —, its sides cut by sharp rings, more of them each variant. */
function lathe({ geometry }: ChartEngine, v: number) {
  const height = 2.4,
    points = 1200,
    rings = 14 + 5 * v
  const profile: [number, number][] = [[0, 0]]
  for (let k = 0; k <= points; k++) {
    const y = (height * k) / points
    const body = 0.28 + 0.32 * Math.sin(Math.PI * (y / height) ** 0.8)
    profile.push([body + 0.03 * Math.abs(Math.sin(Math.PI * rings * y)), y])
  }
  profile.push([0, height])
  return geometry.lathe(profile, 144)
}

/** A relief of `size` metres cut `cuts` times, raised by `rise`, its face +z, on a slab `depth`
 *  thick that closes its back. */
function backedRelief(
  engine: ChartEngine,
  size: readonly [number, number],
  cuts: readonly [number, number],
  rise: (x: number, y: number) => number,
  depth: number,
) {
  const face = denseGeometryRelief(engine, size, cuts, rise)
  const back = engine.geometry.box(size[0], size[1], depth).translate(0, 0, -depth / 2)
  return denseGeometryMerge(engine, [{ shape: face }, { shape: back }])
}

/** The relief wall of variant `v`: 3 by 2.4 m of sharp ridges up to 12 cm deep, 420 by 336 cuts —
 *  about 280 000 triangles —, on a slab that closes its back. */
function reliefWall(engine: ChartEngine, v: number) {
  const ridges = denseGeometryRidges(31 + v, 5)
  const rise = (x: number, y: number) => 0.12 * ridges(x * 1.3 + 5, y * 1.3 + 5, v)
  return backedRelief(engine, [3, 2.4], [420, 336], rise, 0.06)
}

/** The avenue's kinds, a row each. */
export type AvenueKind = 'sphere' | 'knot' | 'lathe' | 'relief'

/** The avenue's content of `kind` and variant `v`. */
export function denseGeometryAvenueShape(engine: ChartEngine, kind: AvenueKind, v: number) {
  if (kind === 'sphere') return denseGeometrySphere(engine, avenuePush(v), 512, 256)
  if (kind === 'knot') return knot(engine, v)
  if (kind === 'lathe') return lathe(engine, v)
  return reliefWall(engine, v)
}

/** The cracks' great sphere: 6 m of radius, 640 by 320 — about 410 000 triangles. */
export const CRACK_PUSH: DensePush = { seed: 77, radius: 6, amplitude: 0.08, frequency: 2.2 }

/** The cracks' wavy sheet: 30 m square, swells of 1.8 m and a rougher noise over them, 400 by 400
 *  cuts — 320 000 triangles —, laid on the ground. */
export function denseGeometrySheet(engine: ChartEngine) {
  const rough = denseGeometryFbm(51, 5)
  const sheet = denseGeometryRelief(
    engine,
    [30, 30],
    [400, 400],
    (x, y) =>
      0.9 * Math.sin(0.45 * x) * Math.cos(0.37 * y) + 0.9 + 0.5 * rough(x * 0.25, y * 0.25, 1),
  )
  return sheet.rotateX(-HALF_PI)
}

/** The seams' sphere: a metre's radius pushed by noise, its −x half wearing one material and its
 *  +x half another — about 150 000 triangles. */
export const denseGeometrySeamSphere = (engine: ChartEngine) =>
  denseGeometryHalves(
    denseGeometrySphere(engine, { seed: 91, radius: 1, amplitude: 0.1, frequency: 2 }, 384, 192),
  )

/** The seams' faceted box: 1.6 m, each face cut 110 by 110 — about 145 000 triangles —, its edges
 *  hard: each face's vertices its own. */
export const denseGeometryFacetedBox = ({ geometry }: ChartEngine) =>
  geometry.box(1.6, 1.6, 1.6, 110, 110, 110)

/** The kilometre wall: 1000 m long and 12 m high, ridges up to 40 cm deep, 2000 by 24 cuts, its
 *  face +z, on a slab that closes its back. */
export function denseGeometryLongWall(engine: ChartEngine) {
  const ridges = denseGeometryRidges(61, 4)
  const rise = (x: number, y: number) => 0.4 * ridges(x * 0.05, y * 0.05, 3)
  return backedRelief(engine, [1000, 12], [2000, 24], rise, 0.5)
}

/** The fine ground's height at its own `x` and `z`, metres: ridges of 6 cm over a roll of 3 cm,
 *  which a pebble or a bolt is set down on. Its noises are made here, when the ground is: a page
 *  that never lays it never holds them. */
export function denseGeometryGroundHeight() {
  const ridges = denseGeometryRidges(71, 4)
  const roll = denseGeometryFbm(72, 3)
  return (x: number, z: number) =>
    0.06 * ridges(x * 0.6 + 3, -z * 0.6 + 3, 0) + 0.03 * roll(x * 0.2, -z * 0.2, 2) + 0.03
}

/** The ground of fine relief: 40 m square, 320 by 320 cuts — about 205 000 triangles —, laid
 *  down: its height at each place `height` (`denseGeometryGroundHeight`). */
export function denseGeometryGround(
  engine: ChartEngine,
  height: (x: number, z: number) => number,
): DenseShape {
  const ground = denseGeometryRelief(engine, [40, 40], [320, 320], (x, y) => height(x, -y))
  return ground.rotateX(-HALF_PI)
}
