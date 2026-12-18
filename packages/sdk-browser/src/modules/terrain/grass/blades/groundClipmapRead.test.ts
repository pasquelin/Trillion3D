// The ground read at a point (`groundAt`, its WGSL and its twin alike) as the CPU's grass reads the
// terrain (`../grassBuild.ts`): the same height, normal, weight and holes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halton } from '../../../../../../math/src/sequence/halton.ts'
import { lcgFractions } from '../../../../../../math/src/sequence/random.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { type TerrainSamples } from '../../samples.ts'
import { growPiece, type GrassPiece } from '../grassBuild.ts'
import type { CheckedVariety } from '../grassOptions.ts'
import {
  GROUND_CLIPMAP_LEVELS as LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
  groundAtWgsl,
  groundBlockMax,
  groundBlockMaxAt,
  groundBlockMaxAtWgsl,
  groundBlockMaxWgsl,
  groundBlockRange,
  groundBlockRangeWgsl,
  groundClipmapBindings,
  groundRangesBinding,
  groundPlaceAt,
  groundPlaceAtWgsl,
  type GroundSample,
} from './groundClipmapWgsl.ts'
import { LAYER, clipmapAt, variety } from './groundClipmapChecks.fixture.ts'

/** The copies a piece grows, run to its end. */
function grown(data: TerrainSamples, piece: GrassPiece, v: CheckedVariety) {
  const steps = growPiece(data, LAYER, piece, v)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** The places `growPiece` keeps if the terrain reads as `ground` does at each, its draws replayed:
 *  two for each cell's point on the grid, then the one `keeps` draws for a weight within the range,
 *  with no scale and no turn drawn. */
function keptBy(
  points: [number, number][],
  ground: (x: number, z: number) => GroundSample,
  seed: number,
  grid: boolean,
) {
  const next = lcgFractions(seed),
    kept: [number, number, GroundSample][] = []
  for (const [x, z] of points) {
    if (grid) {
      next()
      next()
    }
    const g = ground(x, z)
    if (g.weight > 0 && g.weight <= 1 && g.weight >= next() && !g.hole) kept.push([x, z, g])
  }
  return kept
}

test("the ground read at a point is the CPU grass's: its height, normal, weight and holes, diagonals and component edges among them", () => {
  const { clip, texels, data } = clipmapAt()
  const quad = data.grid.quad,
    extent = 32 * quad
  const ground = (x: number, z: number) => groundAt(texels, clip.origins, data.grid, x, z)
  // On the grid, half a quad apart: every quad's two points on its diagonal, its two off it, the
  // points either side of the components' edge (16 quads).
  const cells = 64,
    onGrid: [number, number][] = []
  for (let i = 0; i < cells; i++)
    for (let j = 0; j < cells; j++)
      onGrid.push([((i + 0.5) * extent) / cells, ((j + 0.5) * extent) / cells])
  const scattered: [number, number][] = []
  const piece = { x: 0, z: 0, extent, cells: 48, seed: 11, halton: 3 }
  for (let k = 0; k < 48 * 48; k++)
    scattered.push([
      piece.x + halton(k + piece.halton, 2) * extent,
      piece.z + halton(k + piece.halton, 3) * extent,
    ])
  for (const [grid, points, p] of [
    [true, onGrid, { ...piece, cells, seed: 5 }],
    [false, scattered, piece],
  ] as const) {
    const copies = grown(data, p, variety({ useGrid: grid })),
      kept = keptBy(points as [number, number][], ground, p.seed, grid)
    assert.ok(kept.length > 500, `${kept.length} copies`)
    assert.equal(copies.length / 16, kept.length, grid ? 'grid' : 'halton')
    kept.forEach(([x, z, g], k) => {
      const o = 16 * k
      assert.equal(copies[o + 12], Math.fround(x))
      assert.equal(copies[o + 14], Math.fround(z))
      assert.ok(Math.abs(copies[o + 13] - g.height) < 1e-5, `height at ${x}, ${z}`)
      for (let c = 0; c < 3; c++)
        assert.ok(Math.abs(copies[o + 4 + c] - g.normal[c]) < 1e-5, `normal at ${x}, ${z}`)
    })
  }
  // On a component's edge and on a sample, the height of the samples and the line between them.
  const h = (i: number, j: number) => data.heights[j * data.grid.samplesX + i]
  assert.equal(ground(16 * quad, 16 * quad).height, h(16, 16))
  assert.ok(
    Math.abs(ground(16 * quad, 9.25 * quad).height - (h(16, 9) * 0.75 + h(16, 10) * 0.25)) < 1e-6,
  )
})

test('the WGSL reads the ground as its twin does', () => {
  const { clip, texels, data } = clipmapAt(-12, 40)
  const quad = data.grid.quad
  const origin = Array.from({ length: LEVELS }, (_, l) => [
    clip.origins[2 * l],
    clip.origins[2 * l + 1],
    0,
    0,
  ])
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'ranges') {
      const r = groundBlockRange(texels, c[0], c[1], layer)
      return [r[0], r[1], 0, 1]
    }
    const at = (layer * SIDE + c[1]) * SIDE + c[0]
    return texture === 'heights'
      ? [texels.heights[at], 0, 0, 1]
      : [...texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const run = shaderRun<{
    groundAt(p: number[]): {
      height: number
      normal: number[]
      weight: number
      heightWeight: number
      hole: boolean
      level: number
    }
    groundBlockMax(p: number[], level: number): number
    groundBlockRange(b: number[], level: number): number[]
    groundPlaceAt(p: number[]): { cell: number[]; fraction: number[]; size: number; level: number }
    groundBlockMaxAt(place: object): number
  }>(
    wgslModule(
      groundClipmapBindings(0, 0),
      groundRangesBinding(0, 3),
      groundAtWgsl,
      groundBlockMaxWgsl,
      groundPlaceAtWgsl,
      groundBlockMaxAtWgsl,
      groundBlockRangeWgsl,
    ),
    ['groundAt', 'groundBlockMax', 'groundPlaceAt', 'groundBlockMaxAt', 'groundBlockRange'],
    {
      groundBlock: { origin, quad: [quad, 32 * quad, 32 * quad, 0] },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      textureLoad: load,
    },
  )
  for (let k = 0; k < 3000; k++) {
    const x = (halton(k + 7, 2) - 0.5) * 3000,
      z = (halton(k + 7, 3) - 0.5) * 3000
    const twin = groundAt(texels, clip.origins, data.grid, x, z),
      wgsl = run.groundAt([x, z])
    assert.equal(wgsl.level, twin.level, `level at ${x}, ${z}`)
    assert.equal(wgsl.hole, twin.hole)
    assert.ok(Math.abs(wgsl.height - twin.height) < 1e-6)
    assert.ok(Math.abs(wgsl.weight - twin.weight) < 1e-6)
    assert.ok(Math.abs(wgsl.heightWeight - twin.heightWeight) < 1e-6)
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(wgsl.normal[c] - twin.normal[c]) < 1e-6)
    // The place read once, then the block's most at it: as the twin, and as at its level.
    const place = run.groundPlaceAt([x, z]),
      twinPlace = groundPlaceAt(clip.origins, quad, x, z)
    assert.equal(place.level, twinPlace.level)
    if (twinPlace.level >= 0) {
      assert.deepEqual(place.cell, [twinPlace.u, twinPlace.v])
      assert.ok(Math.abs(place.fraction[0] - twinPlace.fx) < 1e-6)
      assert.ok(Math.abs(place.fraction[1] - twinPlace.fz) < 1e-6)
    }
    assert.equal(run.groundBlockMaxAt(place), groundBlockMaxAt(texels, twinPlace))
    if (twin.level >= 0) {
      // The block's range, any index modulo its side: as the twin's, about the height read there.
      const b = [Math.floor(twinPlace.u / 4), Math.floor(twinPlace.v / 4)]
      const range = groundBlockRange(texels, b[0], b[1], twin.level)
      assert.deepEqual(run.groundBlockRange(b, twin.level), [...range])
      assert.ok(range[0] <= twin.height + 1e-4 && twin.height <= range[1] + 1e-4)
      assert.equal(
        run.groundBlockMax([x, z], twin.level),
        groundBlockMax(texels, clip.origins, quad, x, z, twin.level),
      )
      assert.equal(
        groundBlockMaxAt(texels, twinPlace),
        groundBlockMax(texels, clip.origins, quad, x, z, twin.level),
      )
    }
  }
})
