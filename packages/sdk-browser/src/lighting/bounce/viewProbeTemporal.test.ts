// The view probes' temporal pass and integration: the occlusion texel a pixel reads and the tile its neighbourhood is taken in, and what the
// integration's targets hold of the numbers it writes.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { spCommon } from './screen/commonWgsl.ts'
import {
  INTEGRATE_BINDINGS,
  SP_OCCLUSION_CELLS,
  spIntegrate,
  temporalShader,
} from '../../modules/bounce/kit.fixture.ts'
import { VIEW_PROBE_FLAGS } from './screen/viewProbeLayout.ts'

type OcclusionPick = { cell: number[]; moved: number[]; valid: boolean }
type Surface = { lit: boolean; P: number[]; N: number[] }

/** The occlusion texel pick and the neighbourhood of a 64 by 64 image whose occlusion is cut at `downsample`, run on the shipped text: every
 *  texel `stands` on the pixel `downsample` times its cell and shows the surface `surfaceAt` gives there — lit, on the plane `lift` above the
 *  pixel's unless named —, or the sky where `sky` says (no depth); the texel `(x, y)` holds `x` as its amount. `cellOf` and `hoodOf` read
 *  the tile of the pixel's workgroup, filled by its 64 threads first, as the pass does. */
function occlusionOf(
  downsample: number,
  lift = 0,
  flags = 0,
  surfaceAt: (pixel: number[]) => Surface = () => ({ lit: true, P: [0, lift, 0], N: [0, 1, 0] }),
  sky: (pixel: number[]) => boolean = () => false,
) {
  const run = shaderRun<{
    spOcclusionCell: (pixel: number[], s: object, noise: number) => OcclusionPick
    spOcclusionHood: (pick: OcclusionPick, local: number[], s: object) => number[][]
    spOcclusionInTile: (pick: OcclusionPick, local: number[]) => number[]
    spSkyAt: (cell: number[], N: number[], strength: number) => number[]
    spFillCells: (pixel: number[], lane: number) => void
    spCellAt: (at: number[]) => Surface & { word: number }
    spCellOrigin: (pixel: number[]) => number[]
  }>(
    temporalShader(downsample, [4, 2], false, 1),
    [
      'spOcclusionCell',
      'spOcclusionHood',
      'spOcclusionInTile',
      'spSkyAt',
      'spFillCells',
      'spCellAt',
      'spCellOrigin',
    ],
    {
      SP_OCCLUSION_DOWNSAMPLE: downsample,
      SP_GROUP: 8,
      sp: { size: [64, 64, 16, 0], mode: [0, 0, flags, 0], foliage: [0.7, 1, 0, 0] },
      spOcclusionLast: () => [63 / downsample, 63 / downsample].map(Math.trunc),
      spOcclusionPixel: (cell: number[]) => [cell[0] * downsample, cell[1] * downsample],
      spOcclusionWord: (cell: number[]) => cell[0],
      spOcclusionOfWord: (word: number) => [0, 0, 1, word],
      spSurfaceAt: surfaceAt,
      // Every pixel shows a surface but the ones `sky` names.
      hizOpaqueDepth: (pixel: number[]) => (sky(pixel) ? 0 : 0.5),
      spDepthOf: () => 10,
      spCellPoints: [],
      spCellNormals: [],
      spCellWords: [],
    },
  )
  const fill = (pixel: number[]) => {
    for (let lane = 0; lane < 64; lane++) run.spFillCells(pixel, lane)
  }
  return {
    ...run,
    fill,
    cellOf: (pixel: number[], s: object, noise: number) => {
      fill(pixel)
      return run.spOcclusionCell(pixel, s, noise)
    },
    hoodOf: (pixel: number[], pick: OcclusionPick, s: object) => {
      fill(pixel)
      return run.spOcclusionHood(pick, [pixel[0]! % 8, pixel[1]! % 8], s)
    },
  }
}

test('a pixel the occlusion texels can stand for reads the one its noise picks among them, and one nothing can stand for reads the first and is not trusted', () => {
  const surface = { P: [0, 0, 0], N: [0, 1, 0] }
  // Only the texel on the pixel's own place weighs: it is the one picked, the last of the four.
  const stood = occlusionOf(2).cellOf([10, 10], surface, 0.5)
  assert.deepEqual(stood, { cell: [5, 5], moved: [1, 1], valid: true })
  // Its point lies 0.447 off the plane: a weight of 4 · 2^-10, under the hundredth the pixel is rebuilt from.
  const apart = occlusionOf(2, 0.447).cellOf([10, 10], surface, 0.5)
  assert.deepEqual(apart, { cell: [4, 4], moved: [0, 0], valid: false })
  // At the image's size the texel is the pixel's own, whatever the noise.
  assert.deepEqual(occlusionOf(1).cellOf([10, 10], surface, 0.5), {
    cell: [10, 10],
    moved: [0, 0],
    valid: true,
  })
})

test('the pixel zero is counted from the cell before the first, as the pick weighs it: the texel read is the pick’s offset past that cell', () => {
  const surface = { P: [0, 0, 0], N: [0, 1, 0] }
  // The cell before the first lies outside the image and weighs nothing: only the cell (0, 0) weighs, the last of the four, offset (1, 1) from the cell (-1, -1).
  assert.deepEqual(occlusionOf(2).cellOf([0, 0], surface, 0.5), {
    cell: [0, 0],
    moved: [1, 1],
    valid: true,
  })
})

test('the texels a pixel weighs lie within two pixels of it, so that the triangle that weighs them is never under zero', () => {
  const cellsOf = (x: number) => [0, 1].map((o) => Math.floor((x + 0.5) / 2 - 0.5) + o)
  for (let frame = 0; frame < 4; frame++) {
    const { spOcclusionPixel } = shaderRun<{ spOcclusionPixel: (cell: number[]) => number[] }>(
      wgslModule(spCommon([4, 2]), SP_OCCLUSION_CELLS),
      ['spOcclusionPixel'],
      { SP_OCCLUSION_DOWNSAMPLE: 2, sp: { size: [64, 64, 16, 0], frames: [frame, 0, 0, 0] } },
    )
    for (let x = 1; x < 40; x++)
      for (const cx of cellsOf(x))
        for (const cy of cellsOf(x)) {
          const at = spOcclusionPixel([cx, cy])
          assert.ok(Math.abs(at[0] - x) <= 2 && Math.abs(at[1] - x) <= 2, `${frame} ${x}: ${at}`)
        }
  }
})

test('the neighbourhood of an occlusion texel leaves out the texels past the workgroup’s tile, which only a downsampled occlusion has', () => {
  // The pixel's surface the plane every texel stands on: each weighs whole.
  const hood = (downsample: number, pixel: number[], cell: number[], moved: number[]) =>
    occlusionOf(downsample).hoodOf(
      pixel,
      { cell, moved, valid: true },
      {
        P: [0, 0, 0],
        N: [0, 1, 0],
      },
    )[0][3]
  // Four texels over a six wide tile: the texel (8, 8) the last column's pixel (15, 17) picked lies at the tile's right edge and has no
  // right neighbours, so the mean is of the two columns left.
  assert.equal(hood(2, [15, 17], [8, 8], [1, 0]), 7.5)
  // Away from the edge all nine count: the column of the texel is the mean.
  assert.equal(hood(2, [19, 19], [10, 10], [1, 1]), 10)
  // At the image's size the tile holds the workgroup and a texel round it: every texel has its eight.
  assert.equal(hood(1, [15, 15], [15, 15], [0, 0]), 15)
})

test('the workgroup’s tile holds, for each cell its pixels read, the surface its texel stands for and its occlusion word, the cell held to the image', () => {
  // A surface that changes from pixel to pixel, unlit at one pixel in three: what a cell holds is told from its neighbours'.
  const surfaceAt = (pixel: number[]): Surface => ({
    lit: (pixel[0]! + 2 * pixel[1]!) % 3 !== 0,
    P: [pixel[0]!, 0.5 * pixel[1]!, -pixel[0]! - pixel[1]!],
    N: [0.6, 0, 0.8].map((v, i) => (i === 1 ? pixel[1]! / 64 : v)),
  })
  // The sky at one pixel in five: no surface there, whatever its flags would say.
  const sky = (pixel: number[]) => (3 * pixel[0]! + pixel[1]!) % 5 === 0
  let cells = 0
  for (const downsample of [1, 2]) {
    const run = occlusionOf(downsample, 0, 0, surfaceAt, sky)
    const side = 8 / downsample + 2
    const last = Math.trunc(63 / downsample)
    // The workgroups at the image's first and last corners, and one inside it.
    for (const pixel of [
      [3, 5],
      [60, 62],
      [27, 44],
    ]) {
      run.fill(pixel)
      const origin = run.spCellOrigin(pixel)
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const cell = [origin[0]! + x, origin[1]! + y].map((c) => Math.min(Math.max(c, 0), last))
          const stand = [cell[0]! * downsample, cell[1]! * downsample]
          const own = surfaceAt(stand)
          const held = run.spCellAt([x, y])
          const at = `${downsample}: ${pixel} (${x}, ${y})`
          assert.equal(held.word, cell[0], at)
          // A cell of the sky is no lit surface, and nothing reads its point; any other holds its own.
          if (sky(stand)) assert.equal(held.lit, false, at)
          else assert.deepEqual({ lit: held.lit, P: held.P, N: held.N }, own, at)
          cells++
        }
    }
  }
  assert.equal(cells, 3 * (10 * 10 + 6 * 6))
})

test('every pixel’s pick and neighbourhood read the cells of its own workgroup’s tile: the cell picked is the one its neighbourhood centres on, its four inside the tile', () => {
  const surface = { P: [0, 0, 0], N: [0, 1, 0] }
  let picks = 0
  for (const downsample of [1, 2]) {
    const run = occlusionOf(downsample)
    const side = 8 / downsample + 2
    for (const y of [0, 1, 7, 8, 30, 62, 63])
      for (let x = 0; x < 64; x++) {
        run.fill([x, y])
        for (const noise of [0, 0.3, 0.6, 0.99]) {
          const pick = run.spOcclusionCell([x, y], surface, noise)
          const origin = run.spCellOrigin([x, y])
          const inTile = run.spOcclusionInTile(pick, [x % 8, y % 8])
          assert.deepEqual(
            [origin[0]! + inTile[0]!, origin[1]! + inTile[1]!],
            pick.cell,
            `${downsample}: (${x}, ${y}) at ${noise}`,
          )
          // The cells a downsampled pick weighs (its base and the one past it on each axis) lie in the tile, as does the cell picked.
          const base = pick.cell.map((c, i) => c - pick.moved[i]!)
          for (const c of [...base, ...base.map((b) => b + 1)].map((b, i) => b - origin[i % 2]!))
            assert.ok(downsample === 1 || (c >= 0 && c < side), `${downsample}: (${x}, ${y}) ${c}`)
          assert.ok(inTile.every((t) => t >= 0 && t < side))
          picks++
        }
      }
  }
  assert.equal(picks, 2 * 7 * 64 * 4)
})

test('the integration’s targets hold a light as the 11-11-10 word does, rounded either way by the noise, and the share that moves on eight bits', () => {
  const stored = shaderRun<{
    spStored: (c: number[], e: number) => number[]
    spStoredMoving: (moving: number) => number
  }>(
    wgslModule(
      spIntegrate({
        ...INTEGRATE_BINDINGS.at,
        extraAo: false,
        bentNormal: false,
        mips: 1,
        numerical: false,
      }),
    ),
    ['spStored', 'spStoredMoving'],
    {},
  )
  // Half way between two steps of the six bit mantissa: the noise decides which.
  const between = [1.0078125, 1.0078125, 1.0078125]
  assert.equal(stored.spStored(between, 0.01)[0], 1)
  assert.equal(stored.spStored(between, 0.99)[0], 1.015625)
  assert.deepEqual(stored.spStored([0, 0, 0], 0.9), [0, 0, 0], 'none stays none')
  assert.equal(stored.spStoredMoving(0.004), 1 / 255, 'the least share is one step')
  assert.equal(stored.spStoredMoving(0.2), 51 / 255)
  assert.equal(stored.spStoredMoving(7), 1, 'held to one')
})

test('the open sky weighs the rough specular only where the occlusion is applied during the integration, and is the whole sky else', () => {
  const N = [0, 1, 0]
  const sky = (flags: number) => occlusionOf(1, 0, flags).spSkyAt([0, 0], N, 1)
  const F = VIEW_PROBE_FLAGS
  assert.deepEqual(
    sky(F.occlusion),
    [0, 1, 0, 1],
    'the occlusion searched but not applied here: none',
  )
  assert.deepEqual(sky(F.occlusionInIntegration), [0, 1, 0, 1], 'applied but not searched: none')
  assert.equal(
    sky(F.occlusion | F.occlusionInIntegration)[3],
    0,
    'applied: the amount of the texel (here 0)',
  )
})

test('the workgroup fills its tile of occlusion cells before any of its threads leaves, those past the image’s edge too, wherever a pick or a neighbourhood reads it', () => {
  for (const downsample of [1, 2]) {
    const code = temporalShader(downsample, [4, 2], true, 1)
    const kernel = code.slice(code.indexOf('fn temporal('))
    assert.match(
      kernel,
      /let cells=occluded&&\(SP_OCCLUSION_DOWNSAMPLE>1u\|\|clamps\|\|spFlag\(SP_FLAG_YOUNG_HISTORY\)\);\s*if\(cells\)\{spFillCells\(id\.xy,lane\);\}\s*if\(lane==0u\)\{atomicStore\(&spTileMarked,0u\);\}\s*workgroupBarrier\(\);\s*if\(any\(id\.xy>=sp\.size\.xy\)\)\{return;\}/,
    )
    // A workgroup leaves whole before it fills anything where its tile of pixels is past the list (`spListedPixelTile`), the same for
    // every thread; a thread leaves alone only past the barrier.
    assert.match(
      kernel,
      /let listed=spListedPixelTile\(group,groups\);\s*if\(listed\.z==0u\)\{return;\}/,
    )
    assert.ok(
      kernel.indexOf('workgroupBarrier();') < kernel.indexOf('if(any(id.xy>=sp.size.xy)){return;}'),
    )
    // The pick and the neighbourhood read no surface nor occlusion texel of their own: the tile's.
    for (const name of ['fn spOcclusionCell(', 'fn spOcclusionHood(']) {
      const body = code.slice(code.indexOf(name), code.indexOf('\n}', code.indexOf(name)))
      assert.doesNotMatch(body, /spSurfaceAt|spOcclusionTexel|textureLoad/, name)
      assert.match(body, /spCellAt\(/, name)
    }
  }
})
