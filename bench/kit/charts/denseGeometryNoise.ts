/**
 * The noise the dense geometry's contents are pushed by (`dense-geometry.ts`): a seeded hash of a
 * lattice point, value noise over a lattice of those hashes, its sums of octaves — rolling or of
 * sharp ridges —, and the welded sphere a noise pushes out. Each a pure function of its indices and
 * coordinates: a content built twice is the same content, one resource.
 */
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'

/** The hash of the lattice point `k` under `seed`, in `[0, 1)`: a seeded draw, no state kept. */
export const denseGeometryHash = (seed: number, k: number) =>
  mulberry32((Math.imul(seed + 1, 0x9e3779b1) ^ k) >>> 0)()

/** The lattice's side: the noise repeats every `SIDE` units, past any content's reach. */
const SIDE = 32
const MASK = SIDE - 1
const lattices = new Map<number, Float32Array>()

/** The hashes of `seed`'s lattice, made once a seed. */
function latticeOf(seed: number) {
  let table = lattices.get(seed)
  if (table) return table
  table = new Float32Array(SIDE * SIDE * SIDE)
  for (let k = 0; k < table.length; k++) table[k] = denseGeometryHash(seed, k)
  lattices.set(seed, table)
  return table
}

/** The smooth step a lattice cell is crossed by: no crease at its faces. */
const fade = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Value noise of `seed` in `[0, 1)`: the lattice's hashes blended across each cell. */
export function denseGeometryNoise(seed: number) {
  const table = latticeOf(seed)
  const at = (i: number, j: number, k: number) =>
    table[(((i & MASK) * SIDE + (j & MASK)) * SIDE + (k & MASK)) | 0]!
  return (x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z)
    const u = fade(x - i),
      v = fade(y - j),
      w = fade(z - k)
    const near = mix(
      mix(at(i, j, k), at(i + 1, j, k), u),
      mix(at(i, j + 1, k), at(i + 1, j + 1, k), u),
      v,
    )
    const far = mix(
      mix(at(i, j, k + 1), at(i + 1, j, k + 1), u),
      mix(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u),
      v,
    )
    return mix(near, far, w)
  }
}

/** A field of three coordinates. */
export type DenseField = (x: number, y: number, z: number) => number

/** The sum of `octaves` octaves of `seed`'s noise, each twice the frequency and half the weight of
 *  the one before, each shaped by `shape` from the noise in `[0, 1)`, normalised to the shape's
 *  range. */
function octavesOf(seed: number, octaves: number, shape: (n: number) => number): DenseField {
  const noises = Array.from({ length: octaves }, (_, o) => denseGeometryNoise(seed * 31 + o))
  const whole = 2 - 2 ** (1 - octaves)
  return (x, y, z) => {
    let sum = 0
    for (let o = 0, f = 1, a = 1; o < octaves; o++, f *= 2, a /= 2)
      sum += a * shape(noises[o]!(x * f + o * 7.1, y * f + o * 3.7, z * f + o * 5.3))
    return sum / whole
  }
}

/** Rolling noise of `seed` in `[-1, 1]`, of `octaves` octaves. */
export const denseGeometryFbm = (seed: number, octaves: number) =>
  octavesOf(seed, octaves, (n) => 2 * n - 1)

/** Noise of sharp ridges of `seed` in `[0, 1]`, of `octaves` octaves: each octave's crests are
 *  creases, a slope that turns at once — what a simplification rounds first. */
export const denseGeometryRidges = (seed: number, octaves: number) =>
  octavesOf(seed, octaves, (n) => (1 - Math.abs(2 * n - 1)) ** 2)

/** The noise sphere's push (`denseGeometryPushed`): its seed, its radius in metres, the share of
 *  the radius its noise pushes in and out, the noise's frequency over the unit sphere. */
export interface DensePush {
  readonly seed: number
  readonly radius: number
  readonly amplitude: number
  readonly frequency: number
}

/** The radius `push` gives the unit direction `x, y, z`: a pure function of it, which a station
 *  reads to stand a hand's width off the surface. */
export function denseGeometryPushed({ seed, radius, amplitude, frequency }: DensePush) {
  const field = denseGeometryFbm(seed, 5)
  return (x: number, y: number, z: number) =>
    radius * (1 + amplitude * field(x * frequency + 9, y * frequency + 9, z * frequency + 9))
}

/** The unit sphere of `around` vertices to a ring and `bands` bands, welded: one vertex at each
 *  pole, no seam where the rings close — a closed surface, so no border of its own is locked
 *  against simplification. Wound outward. */
export function denseGeometrySphereLattice(around: number, bands: number) {
  const rings = bands - 1
  const positions = new Float32Array((rings * around + 2) * 3)
  const south = rings * around + 1
  positions.set([0, 1, 0], 0)
  positions.set([0, -1, 0], south * 3)
  for (let j = 1; j <= rings; j++) {
    const theta = (Math.PI * j) / bands
    for (let i = 0; i < around; i++) {
      const phi = (2 * Math.PI * i) / around
      const s = Math.sin(theta)
      positions.set(
        [s * Math.sin(phi), Math.cos(theta), s * Math.cos(phi)],
        (1 + (j - 1) * around + i) * 3,
      )
    }
  }
  const ring = (j: number, i: number) => 1 + (j - 1) * around + (i % around)
  const index = new Uint32Array(around * 6 * (rings - 1) + around * 6)
  let n = 0
  for (let i = 0; i < around; i++) {
    index.set([0, ring(1, i), ring(1, i + 1)], n)
    index.set([south, ring(rings, i + 1), ring(rings, i)], n + 3)
    n += 6
    for (let j = 1; j < rings; j++, n += 6)
      index.set(
        [
          ring(j, i),
          ring(j + 1, i),
          ring(j + 1, i + 1),
          ring(j, i),
          ring(j + 1, i + 1),
          ring(j, i + 1),
        ],
        n,
      )
  }
  return { positions, index }
}
