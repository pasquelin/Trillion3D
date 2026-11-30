/**
 * The thin dense contents of the dense geometry (`dense-geometry.ts`), what a simplification thins,
 * opens or lets vanish: a crown of thousands of separate leaves, a patch of grass blades, a bush of
 * thin twigs and the boughs that bear the leaves, a hollow box and a bowl of 1 cm walls, a hundred
 * sheets 4 mm apart, shells nested 6 mm apart, a bolt of a centimetre. Each placed by a seeded
 * hash, a pure function of its indices; a size in metres, real.
 */
import type { ChartEngine } from './chart.ts'
import { denseGeometryBuilt, denseGeometryMerge, type DensePart } from './denseGeometryMake.ts'
import { denseGeometryHash } from './denseGeometryNoise.ts'

const TAU = 2 * Math.PI

/** Quads by their corners, four a quad (`corners(k)` writes the twelve numbers of quad `k`): one
 *  content of separate pieces, none sharing a vertex. */
function quads(engine: ChartEngine, count: number, corners: (k: number, into: number[]) => void) {
  const positions = new Float32Array(count * 12)
  const index = new Uint32Array(count * 6)
  const into: number[] = []
  for (let k = 0; k < count; k++) {
    into.length = 0
    corners(k, into)
    positions.set(into, k * 12)
    const v = k * 4
    index.set([v, v + 1, v + 2, v, v + 2, v + 3], k * 6)
  }
  return denseGeometryBuilt(engine, positions, index)
}

/** The crown: 8000 leaves of 9 by 6 cm, each its own quad turned its own way, in an ellipsoid 5.2
 *  m across whose middle is 5 m up. */
export function denseGeometryLeaves(engine: ChartEngine) {
  return quads(engine, 8000, (k, into) => {
    const h = (salt: number) => denseGeometryHash(101, k * 8 + salt)
    const phi = TAU * h(0),
      cosTheta = 2 * h(1) - 1,
      reach = Math.cbrt(h(2))
    const sinTheta = Math.sqrt(1 - cosTheta * cosTheta)
    const cx = 2.6 * reach * sinTheta * Math.cos(phi),
      cy = 5 + 2 * reach * cosTheta,
      cz = 2.6 * reach * sinTheta * Math.sin(phi)
    const yaw = TAU * h(3),
      tilt = Math.PI * (h(4) - 0.5)
    // The leaf's length along its yaw, its width across it, tilted out of the level.
    const ax = 0.045 * Math.cos(yaw),
      az = 0.045 * Math.sin(yaw)
    const bx = -0.03 * Math.sin(yaw) * Math.cos(tilt),
      by = 0.03 * Math.sin(tilt),
      bz = 0.03 * Math.cos(yaw) * Math.cos(tilt)
    into.push(cx - ax - bx, cy - by, cz - az - bz, cx + ax - bx, cy - by, cz + az - bz)
    into.push(cx + ax + bx, cy + by, cz + az + bz, cx - ax + bx, cy + by, cz - az + bz)
  })
}

/** A patch of grass 10 m square: 12 000 blades of 25 to 60 cm, 12 mm wide at the foot, each three
 *  triangles bent away from its yaw. */
export function denseGeometryGrass(engine: ChartEngine) {
  const blades = 12_000
  const positions = new Float32Array(blades * 15)
  const index = new Uint32Array(blades * 9)
  for (let k = 0; k < blades; k++) {
    const h = (salt: number) => denseGeometryHash(202, k * 6 + salt)
    const x = 10 * h(0) - 5,
      z = 10 * h(1) - 5,
      tall = 0.25 + 0.35 * h(2),
      yaw = TAU * h(3),
      bend = 0.25 * tall * h(4)
    const sx = 0.006 * Math.cos(yaw),
      sz = 0.006 * Math.sin(yaw)
    const lean = (u: number) =>
      [bend * u * u * -Math.sin(yaw), bend * u * u * Math.cos(yaw)] as const
    const [mx, mz] = lean(0.55),
      [tx, tz] = lean(1)
    positions.set(
      [x - sx, 0, z - sz, x + sx, 0, z + sz, x - sx * 0.6 + mx, tall * 0.55, z - sz * 0.6 + mz],
      k * 15,
    )
    positions.set(
      [x + sx * 0.6 + mx, tall * 0.55, z + sz * 0.6 + mz, x + tx, tall, z + tz],
      k * 15 + 9,
    )
    const v = k * 5
    index.set([v, v + 1, v + 3, v, v + 3, v + 2, v + 2, v + 3, v + 4], k * 9)
  }
  return denseGeometryBuilt(engine, positions, index)
}

/** A tube of `radius` along the points `through`, `slices` along and `around` round. */
const tubeAlong = (
  { geometry, math }: ChartEngine,
  through: [number, number, number][],
  radius: number,
  slices: number,
  around: number,
): DensePart => ({ shape: geometry.tube(math.curve(through), slices, radius, around) })

/** A point `reach` from `from` toward the yaw and the rise drawn for `k` under `seed`. */
function outward(seed: number, k: number, from: readonly number[], reach: number, rise: number) {
  const yaw = TAU * denseGeometryHash(seed, k * 4),
    up = rise * (0.5 + denseGeometryHash(seed, k * 4 + 1))
  return [from[0]! + reach * Math.cos(yaw), from[1]! + up, from[2]! + reach * Math.sin(yaw)] as [
    number,
    number,
    number,
  ]
}

/** A bush 1.6 m across: 160 twigs of 4 mm, each a tube of eight slices and four sides bent from
 *  its foot out and up — thinner than a pixel past a few metres. */
export function denseGeometryTwigs(engine: ChartEngine) {
  const parts = Array.from({ length: 160 }, (_, k) => {
    const foot: [number, number, number] = [0, 0.02, 0]
    const knee = outward(303, k, foot, 0.25, 0.35)
    const tip = outward(304, k, knee, 0.5, 0.45)
    return tubeAlong(engine, [foot, knee, tip], 0.004, 8, 4)
  })
  return denseGeometryMerge(engine, parts)
}

/** The tree's wood: a trunk 4.2 m high, seven boughs of 5 cm into the crown, each with four twigs
 *  of 15 mm. */
export function denseGeometryWood(engine: ChartEngine) {
  const parts: DensePart[] = [
    { shape: engine.geometry.cylinder(0.12, 0.2, 4.2, 24, 40).translate(0, 2.1, 0) },
  ]
  for (let k = 0; k < 7; k++) {
    const foot: [number, number, number] = [0, 2.6 + 0.22 * k, 0]
    const end = outward(405, k, foot, 1.8, 1.4)
    parts.push(tubeAlong(engine, [foot, outward(406, k, foot, 0.8, 0.8), end], 0.05, 24, 8))
    for (let t = 0; t < 4; t++)
      parts.push(tubeAlong(engine, [end, outward(407, k * 4 + t, end, 0.6, 0.6)], 0.015, 8, 6))
  }
  return denseGeometryMerge(engine, parts)
}

/** A box 1 m on a side, open at the top, its five walls 1 cm thick, each cut 32 by 32. */
export function denseGeometryHollowBox(engine: ChartEngine) {
  const { geometry } = engine
  const wall = 0.01,
    cuts = 32
  const parts: DensePart[] = [
    { shape: geometry.box(1, wall, 1, cuts, 1, cuts).translate(0, wall / 2, 0) },
  ]
  for (const side of [-1, 1]) {
    const across = (0.5 - wall / 2) * side
    parts.push({ shape: geometry.box(1, 1, wall, cuts, cuts, 1).translate(0, 0.5, across) })
    parts.push({
      shape: geometry.box(wall, 1, 1 - 2 * wall, 1, cuts, cuts).translate(across, 0.5, 0),
    })
  }
  return denseGeometryMerge(engine, parts)
}

/** A bowl 1 m across, its wall 1 cm thick: the lower half of a sphere, the half within it turned
 *  inside out, the ring that joins them at the rim. */
export function denseGeometryBowl(engine: ChartEngine) {
  const { geometry } = engine
  const half = (radius: number) =>
    geometry.sphere(radius, 128, 32, 0, TAU, Math.PI / 2, Math.PI / 2)
  return denseGeometryMerge(engine, [
    { shape: half(0.5) },
    { shape: half(0.49), flip: true },
    { shape: geometry.ring(0.49, 0.5, 128, 1).rotateX(-Math.PI / 2) },
  ])
}

/** A hundred sheets 2 m square, 4 mm apart, each cut 16 by 16 — 51 000 triangles —: one seen,
 *  ninety-nine under it. */
export const denseGeometrySheets = (engine: ChartEngine) =>
  denseGeometryMerge(
    engine,
    Array.from({ length: 100 }, (_, k) => ({
      shape: engine.geometry
        .plane(2, 2, 16, 16)
        .rotateX(-Math.PI / 2)
        .translate(0, 0.004 * k, 0),
    })),
  )

/** Twelve spheres nested 6 mm apart, the outermost of 60 cm, each 64 by 32 — 48 000 triangles —:
 *  eleven hidden in the first. */
export const denseGeometryShells = (engine: ChartEngine) =>
  denseGeometryMerge(
    engine,
    Array.from({ length: 12 }, (_, k) => ({
      shape: engine.geometry.sphere(0.6 - 0.006 * k, 64, 32),
    })),
  )

/** A bolt of a centimetre: a hexagonal head 16 mm across and a shaft of 8 mm, 2 cm long. */
export const denseGeometryBolt = (engine: ChartEngine) =>
  denseGeometryMerge(engine, [
    { shape: engine.geometry.cylinder(0.008, 0.008, 0.005, 6, 1).translate(0, 0.0025, 0) },
    { shape: engine.geometry.cylinder(0.004, 0.004, 0.02, 12, 4).translate(0, 0.015, 0) },
  ])
