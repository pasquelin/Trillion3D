// One piece of a terrain's grass grown: its cells counted from the density (copies per 100 m²,
//subsections past 65 536 copies), each cell's point jittered by two numbers of the piece's, kept
//where the layer's bilinear weight is not below the third, then each kept copy scaled, turned and
//given its random in that order; the height on the triangle of its quad, the up along its normal,
//none over a hole, the points of a Halton sequence when the grid is off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { near } from '../../../../../math/src/float/near.fixture.ts'
import { terrainGrid } from '../grid.ts'
import { terrainSamples, type TerrainSamples } from '../samples.ts'
import { growPiece, pieceCells, type GrassPiece } from './grassBuild.ts'
import type { CheckedVariety } from './grassOptions.ts'
import { dotVector3 } from '../../../../../math/src/vector/vector.ts'

/** A terrain of one component of 16 quads of a metre, one layer, at `height`, the layer weighing
 *  `weight(i, j)` (a byte) at each sample. */
function field(
  height: (i: number, j: number) => number = () => 0,
  weight: (i: number, j: number) => number = () => 255,
) {
  const grid = terrainGrid([1, 1], 16, 1)
  const heights = Float32Array.from({ length: 17 * 17 }, (_, s) =>
    height(s % 17, Math.floor(s / 17)),
  )
  const data = terrainSamples(grid, heights, [{ name: 'grass' }])
  data.weights.forEach((_, s) => (data.weights[s] = weight(s % 17, Math.floor(s / 17))))
  return data
}

const variety = (overrides: Partial<CheckedVariety> = {}): CheckedVariety => ({
  ...{ model: undefined as never, density: 400, useGrid: true, placementJitter: 1 },
  ...{ startCullDistance: 100, endCullDistance: 100, allowedDensityRange: [0, 1] },
  ...{ scaling: 'uniform', scaleX: [1, 1], scaleY: [1, 1], scaleZ: [1, 1] },
  ...{ randomRotation: true, alignToSurface: true, castShadow: true, rank: 0 },
  ...overrides,
})

/** A piece over the whole component, `cells` a side. */
const piece = (cells: number, seed = 7, halton = 1): GrassPiece => ({
  ...{ x: 0, z: 0, extent: 16, cells, seed, halton },
})

/** The matrices of `v` grown on `p` over `data`, every step run; and how many pauses it took. */
function grown(data: TerrainSamples, p: GrassPiece, v: CheckedVariety) {
  const steps = growPiece(data, 0, p, v)
  let pauses = 0
  for (;;) {
    const step = steps.next()
    if (step.done) return { matrices: step.value, pauses }
    pauses++
  }
}

/** Copy `k`'s column `c` of `matrices`. */
const column = (matrices: Float32Array, k: number, c: number) => [
  ...matrices.subarray(16 * k + 4 * c, 16 * k + 4 * c + 3),
]
/** How near a copy's numbers lie to their own. */
const NEAR = 1e-5

test('the cells a side are the count of the density, cut into subsections past 65 536', () => {
  // 64 m a side at 400 a 100 m²: √(4096 · 4) = 128 a side, one piece.
  assert.deepEqual(pieceCells(64, 400), { cells: 128, subsections: 1 })
  // 256 m: 512 a side, two subsections a side of 256.
  assert.deepEqual(pieceCells(256, 400), { cells: 256, subsections: 2 })
  // 256 m at 1000: ⌈√655 360⌉ = 810, four of ⌊810 / 4⌋.
  assert.deepEqual(pieceCells(256, 1000), { cells: 202, subsections: 4 })
  assert.deepEqual(pieceCells(16, 1), { cells: 2, subsections: 1 }, 'a part of a copy rounds up')
  assert.equal(pieceCells(64, 0), undefined)
})

test('each cell draws its jitter, then its keep; each kept copy its scale, its angle, then two for its random', () => {
  const drawn = variety({ scaleX: [0.5, 1.5] }),
    fixed = variety({ scaleX: [2, 2] })
  for (const v of [drawn, fixed]) {
    const { matrices, pauses } = grown(field(), piece(2), v)
    assert.equal(pauses, 4, 'a pause after each column, of the layout and of the copies')
    const next = lcgFractions(7),
      jitter = 0.99 * 8 * 0.5
    const points: number[][] = []
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        const x = 4 + 8 * i + (next() * 2 - 1) * jitter,
          z = 4 + 8 * j + (next() * 2 - 1) * jitter
        next() // kept: a weight of 1 is never below a number drawn
        points.push([x, z])
      }
    assert.equal(matrices.length, 16 * 4, 'every copy kept at a weight of 1')
    points.forEach(([x, z], k) => {
      const s = v === drawn ? 0.5 + next() : 2,
        angle = next() * 2 * Math.PI
      next()
      next()
      near(column(matrices, k, 3), [x, 0, z], `copy ${k} at its point`, NEAR)
      near(
        column(matrices, k, 0),
        [Math.cos(angle) * s, 0, -Math.sin(angle) * s],
        `copy ${k} x`,
        NEAR,
      )
      near(column(matrices, k, 1), [0, s, 0], 'level ground: its up straight', NEAR)
      near(
        column(matrices, k, 2),
        [Math.sin(angle) * s, 0, Math.cos(angle) * s],
        `copy ${k} z`,
        NEAR,
      )
    })
  }
})

test('a cell whose weight is out of the range draws no number to keep it', () => {
  // Unpainted below x 8: the first column's cells, at x 4, weigh nothing and draw their jitter
  // alone, two numbers each; the second column's three each.
  const half = field(undefined, (i) => (i >= 8 ? 255 : 0))
  const { matrices } = grown(half, piece(2), variety({ placementJitter: 0 }))
  assert.equal(matrices.length, 16 * 2)
  const next = lcgFractions(7)
  for (let draw = 0; draw < 2 + 2 + 3 + 3; draw++) next()
  for (let k = 0; k < 2; k++) {
    const angle = next() * 2 * Math.PI // a scale of [1, 1] draws none
    next()
    next()
    near(column(matrices, k, 0), [Math.cos(angle), 0, -Math.sin(angle)], `copy ${k}`, NEAR)
  }
})

test('a copy stands on the triangle of its quad, the quad cut from its first sample, its up the normal', () => {
  // A tent: every sample at 0 but (1, 1); with no jitter the copies stand at the cells' centres,
  // a quarter of a metre in from a quad's corners.
  const tent = field((i, j) => (i === 1 && j === 1 ? 1 : 0))
  const { matrices } = grown(
    tent,
    piece(32),
    variety({ placementJitter: 0, randomRotation: false }),
  )
  const at = (x: number, z: number) => {
    for (let k = 0; k < matrices.length / 16; k++) {
      const [px, , pz] = column(matrices, k, 3)
      if (Math.abs(px - x) < 1e-6 && Math.abs(pz - z) < 1e-6) return k
    }
    return -1
  }
  // In quad (0, 0): below its diagonal (x above z) the triangle of (0, 0), (1, 0), (1, 1).
  const below = at(0.75, 0.25),
    above = at(0.25, 0.75)
  near(column(matrices, below, 3)[1], 0.25, 'its height the far corner’s share, z', NEAR)
  near(column(matrices, above, 3)[1], 0.25, 'and on the other triangle, x', NEAR)
  // Their normals: the planes through (0,0,0), (1,0,0), (1,1,1) and (0,0,0), (0,0,1), (1,1,1).
  const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v))
  near(column(matrices, below, 1), unit([0, 1, -1]), 'the normal below', NEAR)
  near(column(matrices, above, 1), unit([-1, 1, 0]), 'the normal above', NEAR)
  const [x, y, z] = [0, 1, 2].map((c) => column(matrices, above, c))
  near(
    [dotVector3(x, y), dotVector3(y, z), dotVector3(x, z), dotVector3(x, x), dotVector3(z, z)],
    [0, 0, 0, 1, 1],
    'square',
    NEAR,
  )
  const flat = grown(tent, piece(32), variety({ alignToSurface: false, randomRotation: false }))
  near(column(flat.matrices, above, 1), [0, 1, 0], 'unaligned: straight up', NEAR)
})

test('a copy on a quad’s diagonal leans as the triangle its height is read on', () => {
  // No jitter and a cell a metre: every copy at a quad's centre, on its diagonal. In quad (0, 0) of
  // the tent, the triangle of (0, 0), (1, 0), (1, 1): half the far corner's height, its normal
  // the plane's through (0,0,0), (1,0,0), (1,1,1).
  const tent = field((i, j) => (i === 1 && j === 1 ? 1 : 0))
  const { matrices } = grown(
    tent,
    piece(16),
    variety({ placementJitter: 0, randomRotation: false }),
  )
  near(column(matrices, 0, 3), [0.5, 0.5, 0.5], 'its height on the first row’s triangle', NEAR)
  near(column(matrices, 0, 1), [0, Math.SQRT1_2, -Math.SQRT1_2], 'and its normal', NEAR)
})

test('a copy on a line of the grid leans as the slope it stands on', () => {
  // The plane y = x + 2z; no jitter, a cell a metre from half a metre in: every copy on a sample,
  // the terrain's last row and column among them, its up the plane's normal, never straight up.
  const slope = field((i, j) => i + 2 * j)
  const { matrices } = grown(
    slope,
    { x: 0.5, z: 0.5, extent: 16, cells: 16, seed: 7, halton: 1 },
    variety({ placementJitter: 0, randomRotation: false }),
  )
  assert.equal(matrices.length / 16, 256)
  const normal = [-1, 1, -2].map((c) => c / Math.sqrt(6))
  for (let k = 0; k < 256; k++) {
    const [x, y, z] = column(matrices, k, 3)
    near(y, x + 2 * z, `its height at ${x}, ${z}`, NEAR)
    near(column(matrices, k, 1), normal, `its normal at ${x}, ${z}`, NEAR)
  }
})

test('a copy is kept where its bilinear weight lies in the range and is not below a number drawn', () => {
  // Samples painted on even columns alone: at a quarter in from one the weight is 3/4, from an
  // unpainted one 1/4.
  const striped = field(undefined, (i) => (i % 2 === 0 ? 255 : 0))
  const v = variety({ placementJitter: 0, allowedDensityRange: [0.7, 0.8] })
  const { matrices } = grown(striped, piece(32), v)
  const count = matrices.length / 16
  assert.ok(count > 0)
  for (let k = 0; k < count; k++) {
    const x = column(matrices, k, 3)[0],
      fraction = x - Math.floor(x)
    assert.equal(Math.floor(x) % 2 === 0 ? 0.25 : 0.75, fraction, `${x} weighs 3/4`)
  }
  // Of the 512 cells at 3/4, about three quarters are kept.
  assert.ok(Math.abs(count - 384) < 48, `${count}`)
  assert.equal(
    grown(
      field(undefined, () => 0),
      piece(32),
      variety(),
    ).matrices.length,
    0,
  )
})

test('no copy stands over a hole', () => {
  const holed = field()
  holed.holes[3 * 16 + 5] = 1
  holed.holeCount = 1
  const { matrices } = grown(holed, piece(64), variety())
  assert.equal(matrices.length / 16, 64 * 64 - 16, 'the sixteen cells over the quad left out')
  for (let k = 0; k < matrices.length / 16; k++) {
    const [x, , z] = column(matrices, k, 3)
    assert.ok(!(Math.floor(x) === 5 && Math.floor(z) === 3), `${x}, ${z}`)
  }
})

test('off the grid the copies stand at the Halton points from the piece’s base index', () => {
  const halton = (index: number, base: number) =>
    [...index.toString(base)].reduceRight(
      (sum, digit, k, all) => sum + Number(digit) / base ** (all.length - k),
      0,
    )
  assert.deepEqual(
    [halton(1, 2), halton(2, 2), halton(3, 2), halton(1, 3), halton(4, 3)],
    [0.5, 0.25, 0.75, 1 / 3, 4 / 9],
  )
  const v = variety({ useGrid: false })
  for (const base of [1, 17]) {
    const { matrices, pauses } = grown(field(), piece(4, 7, base), v)
    assert.equal(matrices.length, 16 * 16)
    assert.equal(pauses, 4, 'a pause after every four points')
    for (let k = 0; k < 16; k++)
      near(
        column(matrices, k, 3),
        [16 * halton(k + base, 2), 0, 16 * halton(k + base, 3)],
        `point ${k} of base ${base}`,
        NEAR,
      )
  }
})

test('a scale is drawn by its mode: every axis alike, x and z alike, or each its own', () => {
  const lengths = (scaling: CheckedVariety['scaling']) => {
    const { matrices } = grown(
      field(),
      piece(4),
      variety({ scaling, scaleX: [0.5, 1], scaleY: [2, 3], scaleZ: [4, 5], alignToSurface: false }),
    )
    return [0, 1, 2].map((c) => Math.hypot(...column(matrices, 3, c)))
  }
  const [ux, uy, uz] = lengths('uniform')
  near([uy, uz], [ux, ux], 'uniform', NEAR)
  assert.ok(ux >= 0.5 && ux <= 1)
  const [lx, ly, lz] = lengths('lockXZ')
  near(lz, lx, 'lockXZ', NEAR)
  assert.ok(lx >= 0.5 && lx <= 1 && ly >= 2 && ly <= 3)
  const [fx, fy, fz] = lengths('free')
  assert.ok(fx >= 0.5 && fx <= 1 && fy >= 2 && fy <= 3 && fz >= 4 && fz <= 5)
})
