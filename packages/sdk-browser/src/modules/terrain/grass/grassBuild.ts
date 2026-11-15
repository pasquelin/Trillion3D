import { lcgFractions, type Random } from '../../../../../math/src/sequence/random.ts'
import { halton } from '../../../../../math/src/sequence/halton.ts'
import { length3, writeCrossVector3 } from '../../../../../math/src/vector/vector.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { TAU } from '../../../../../math/src/constants.ts'
import type { TerrainSamples } from '../samples.ts'
import type { CheckedVariety } from './grassOptions.ts'

/**
 * ONE PIECE OF A TERRAIN'S GRASS, grown at once: one variety over one square of one component —
 * the whole of it, or one of its subsections when it would hold more than `MAX_PIECE_COPIES` —,
 * as the reference grows a grass component (`FAsyncGrassBuilder`). Its square in the terrain's
 * local metres, the cells a side its copies are laid on, the seed its copies' places are drawn
 * from (`FRandomStream`) and the first index of its Halton points.
 */
export type GrassPiece = {
  readonly x: number
  readonly z: number
  readonly extent: number
  readonly cells: number
  readonly seed: number
  readonly halton: number
}

/** The most copies a piece holds (`grass.MaxInstancesPerComponent`): a component that would hold
 *  more is cut into as many subsections a side as it takes, 16 at most. */
const MAX_PIECE_COPIES = 65536

/** The cells a side each subsection of a component `metres` a side lays a variety of `density`
 *  (copies per 100 m²) on, and its subsections a side, as the reference counts them; none for a
 *  density that grows nothing. */
export function pieceCells(metres: number, density: number) {
  const whole = Math.ceil(Math.sqrt(Math.abs((metres * metres * density) / 100)))
  if (whole === 0) return undefined
  const subsections = clamp(ceilDiv(whole, Math.sqrt(MAX_PIECE_COPIES)), 1, 16)
  return { cells: Math.floor(whole / subsections), subsections }
}

/** What a copy's place reads of the terrain (`sampleAt`): its height on the triangle under it, the
 *  layer's weight, its triangle's up normal, whether its quad is a hole. */
const HEIGHT = 0,
  NORMAL = 1,
  WEIGHT = 4,
  HOLE = 5,
  /** The first of them a copy's matrix reads: its height and its normal. */
  PLACE = 4
const at = new Float64Array(6),
  UP = [0, 1, 0]

/** Sample `i` of a row of `count`, held within it. */
const within = (i: number, count: number) => clamp(i, 0, count - 1)

/** The unit normal along `u × v`, its up side, into `at`. */
function normalOf(ux: number, uy: number, uz: number, vx: number, vy: number, vz: number) {
  writeCrossVector3(at, NORMAL, ux, uy, uz, vx, vy, vz)
  const nx = at[NORMAL],
    ny = at[NORMAL + 1],
    nz = at[NORMAL + 2],
    length = length3(nx, ny, nz) * (ny < 0 ? -1 : 1)
  at[NORMAL] = nx / length
  at[NORMAL + 1] = ny / length
  at[NORMAL + 2] = nz / length
}

/**
 * The terrain at local point `(x, z)` into `at`, as the reference samples a landscape for its grass:
 * the layer's weight bilinear between the four samples about it, the height on the triangle of
 * their quad it falls in — every quad cut along the diagonal from its first sample to its last, its
 * least x and z to its most, as the mesh cuts it (`levelIndices`) —, a point on that diagonal read
 * on the triangle of its first row's two samples, its height and its normal alike; that
 * triangle's normal (straight up on a sample's row or column, where it has none, as the
 * reference's), and whether the quad is a hole. On the grid: a terrain's offsets move its drawn
 * samples, never its grass, as they never move its collision.
 */
function sampleAt(data: TerrainSamples, layer: number, x: number, z: number) {
  const { samplesX, samplesZ, quad } = data.grid
  const tx = x / quad,
    tz = z / quad,
    fx = tx - Math.floor(tx),
    fz = tz - Math.floor(tz)
  const i1 = within(Math.floor(tx), samplesX),
    i2 = within(Math.ceil(tx), samplesX),
    j1 = within(Math.floor(tz), samplesZ),
    j2 = within(Math.ceil(tz), samplesZ)
  const s11 = j1 * samplesX + i1,
    s21 = j1 * samplesX + i2,
    s12 = j2 * samplesX + i1,
    s22 = j2 * samplesX + i2
  const count = data.layers.length,
    w = data.weights,
    h = data.heights
  const low = w[s11 * count + layer] + (w[s21 * count + layer] - w[s11 * count + layer]) * fx,
    high = w[s12 * count + layer] + (w[s22 * count + layer] - w[s12 * count + layer]) * fx
  at[WEIGHT] = (low + (high - low) * fz) / 255
  at[HEIGHT] =
    fx < fz
      ? h[s11] * (1 - fz) + h[s22] * fx + h[s12] * (fz - fx)
      : h[s11] * (1 - fx) + h[s21] * (fx - fz) + h[s22] * fz
  const across = (i2 - i1) * quad,
    along = (j2 - j1) * quad
  // The triangle the height was read on, the diagonal's points included.
  if (across === 0 || along === 0) at.set(UP, NORMAL)
  else if (fx < fz) normalOf(0, h[s11] - h[s12], -along, across, h[s22] - h[s12], 0)
  else normalOf(0, h[s22] - h[s21], along, -across, h[s11] - h[s21], 0)
  at[HOLE] =
    data.holeCount > 0 &&
    data.holes[within(j1, samplesZ - 1) * (samplesX - 1) + within(i1, samplesX - 1)] !== 0
      ? 1
      : 0
}

/** Whether a copy grows where `at` was sampled, as the reference keeps one: its weight above the
 *  range's least, not above its most, not below the next number drawn — drawn only past the two
 *  first tests, as the reference's — and its quad no hole. */
function keeps(v: CheckedVariety, next: Random) {
  const range = v.allowedDensityRange,
    weight = at[WEIGHT]
  return weight > range[0] && weight <= range[1] && weight >= next() && at[HOLE] === 0
}

/** A scale range: its least and its most. */
type Range = readonly [number, number]

/** Whether `range` has a width: a scale is drawn within it. */
const wide = (range: Range) => range[1] - range[0] > 0
/** The scale a range of no width gives: its value above 0, else 1, as the reference's default. */
const fixed = (range: Range) =>
  range[0] > 0 && Math.abs(range[1] - range[0]) < 1e-8 ? range[0] : 1
/** A scale drawn within `range` by the next number. */
const drawn = (range: Range, next: Random) => range[0] + (range[1] - range[0]) * next()

/** The scale a copy of `v` is drawn, x, y (up) and z, into `scale`: drawn from its ranges when any
 *  its mode reads has a width — x, then z, then y, the reference's x, y, z —, else each range's
 *  value (`fixed`), the mode's axes alike. */
function drawScale(v: CheckedVariety, next: Random, scale: Float64Array) {
  const { scaling, scaleX: x, scaleY: y, scaleZ: z } = v
  if (scaling === 'uniform') scale.fill(wide(x) ? drawn(x, next) : fixed(x))
  else if (scaling === 'lockXZ') {
    const random = wide(x) || wide(y)
    scale[0] = scale[2] = random ? drawn(x, next) : fixed(x)
    scale[1] = random ? drawn(y, next) : fixed(y)
  } else if (wide(x) || wide(y) || wide(z)) {
    scale[0] = drawn(x, next)
    scale[2] = drawn(z, next)
    scale[1] = drawn(y, next)
  } else {
    scale[0] = fixed(x)
    scale[1] = fixed(y)
    scale[2] = fixed(z)
  }
}

const scale = new Float64Array(3)

/**
 * Copy `k`'s matrix into `out`, column after column, of a copy of `v` standing where `at` was
 * sampled at `(x, z)`: scaled (`drawScale`), turned about its up by a drawn angle — scale then
 * angle, drawn in the reference's order —, its up along its triangle's normal when aligned (its x
 * square to the terrain's z), then set down. On level ground an unturned copy stands as its model.
 */
function writeCopy(
  out: Float32Array,
  k: number,
  v: CheckedVariety,
  next: Random,
  x: number,
  z: number,
) {
  drawScale(v, next, scale)
  const angle = v.randomRotation ? next() * TAU : 0,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const aligned = v.alignToSurface,
    nx = aligned ? at[NORMAL] : 0,
    ny = aligned ? at[NORMAL + 1] : 1,
    nz = aligned ? at[NORMAL + 2] : 0
  // Its frame: x along N × z, y the normal N, z along x × N.
  const side = Math.sqrt(nx * nx + ny * ny),
    ax = ny / side,
    ay = -nx / side,
    zx = ay * nz,
    zy = -ax * nz,
    zz = ax * ny - ay * nx
  const sx = scale[0],
    sy = scale[1],
    sz = scale[2],
    o = 16 * k
  out[o] = (ax * c - zx * s) * sx
  out[o + 1] = (ay * c - zy * s) * sx
  out[o + 2] = -zz * s * sx
  out[o + 4] = nx * sy
  out[o + 5] = ny * sy
  out[o + 6] = nz * sy
  out[o + 8] = (ax * s + zx * c) * sz
  out[o + 9] = (ay * s + zy * c) * sz
  out[o + 10] = zz * c * sz
  out[o + 12] = x
  out[o + 13] = at[HEIGHT]
  out[o + 14] = z
  out[o + 15] = 1
}

/** The copies of `v` on `piece`'s jittered grid (`bUseGrid`): each cell's point jittered by two
 *  numbers drawn, kept or not by the third (`keeps`); then each kept copy's matrix
 *  (`writeCopy`) and the two numbers the reference draws for its random, cell after cell along z
 *  within each column along x. A pause after each column. */
function* gridCopies(
  data: TerrainSamples,
  layer: number,
  piece: GrassPiece,
  v: CheckedVariety,
  next: Random,
) {
  const n = piece.cells,
    step = piece.extent / n,
    jitter = Math.min(v.placementJitter, 0.99) * step * 0.5
  // Each kept cell's point, height and normal: x, z, y, nx, ny, nz.
  const places = new Float64Array(6 * n * n)
  const kept = new Uint8Array(n * n)
  let count = 0
  for (let i = 0, cell = 0; i < n; i++) {
    for (let j = 0; j < n; j++, cell++) {
      const x = piece.x + (i + 0.5) * step + (next() * 2 - 1) * jitter,
        z = piece.z + (j + 0.5) * step + (next() * 2 - 1) * jitter
      sampleAt(data, layer, x, z)
      if (!keeps(v, next)) continue
      kept[cell] = 1
      count++
      places[6 * cell] = x
      places[6 * cell + 1] = z
      for (let e = 0; e < PLACE; e++) places[6 * cell + 2 + e] = at[e]
    }
    yield
  }
  const out = new Float32Array(16 * count)
  for (let i = 0, cell = 0, k = 0; i < n; i++) {
    for (let j = 0; j < n; j++, cell++) {
      if (!kept[cell]) continue
      for (let e = 0; e < PLACE; e++) at[e] = places[6 * cell + 2 + e]
      writeCopy(out, k++, v, next, places[6 * cell], places[6 * cell + 1])
      // The reference's `SetInstance(…, GetFraction())` draws one, and one more within it.
      next()
      next()
    }
    yield
  }
  return out
}

/** The copies of `v` at the points of the Halton sequence from `piece.halton` (`bUseGrid` off),
 *  bases 2 along x and 3 along z, each kept or not (`keeps`) and its matrix written at once. A pause
 *  after every `cells` points. The copies kept are a view of the matrices written, never a copy:
 *  their placing copies them once more into its instances. */
function* haltonCopies(
  data: TerrainSamples,
  layer: number,
  piece: GrassPiece,
  v: CheckedVariety,
  next: Random,
) {
  const n = piece.cells,
    out = new Float32Array(16 * n * n)
  let count = 0
  for (let i = 0; i < n * n; i++) {
    const x = piece.x + halton(i + piece.halton, 2) * piece.extent,
      z = piece.z + halton(i + piece.halton, 3) * piece.extent
    sampleAt(data, layer, x, z)
    if (keeps(v, next)) writeCopy(out, count++, v, next, x, z)
    if (i % n === n - 1) yield
  }
  return out.subarray(0, 16 * count)
}

/**
 * The copies of variety `v` grown on `piece` where layer `layer` of `data` is painted, as the
 * reference's grass builder grows them from its seed: their matrices in the terrain's local frame,
 * sixteen numbers each. A generator: each step one column of its grid, the pause its caller's
 * budget is read at (`grassField.ts`); O(cells²) in all, the same copies whatever the pauses.
 */
export function growPiece(
  data: TerrainSamples,
  layer: number,
  piece: GrassPiece,
  v: CheckedVariety,
) {
  const next = lcgFractions(piece.seed)
  return v.useGrid
    ? gridCopies(data, layer, piece, v, next)
    : haltonCopies(data, layer, piece, v, next)
}
