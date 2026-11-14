// The screen probes' temporal pass and integration: the occlusion texel a pixel reads and the tile its neighbourhood is taken in, and what the
// integration's targets hold of the numbers it writes.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { SP_OCCLUSION_CELLS } from './screen/occlusionWgsl.ts'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'
import { spIntegrate } from './screen/integrateWgsl.ts'
import { INTEGRATE_BINDINGS } from './screen/integratePassWgsl.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

type OcclusionPick = { cell: number[]; moved: number[]; valid: boolean }

/** The occlusion texel pick and the neighbourhood of a 64 by 64 image whose occlusion is cut at `downsample`, run on the shipped text: every
 *  texel `stands` on the pixel `downsample` times its cell, lies on the plane `lift` above the pixel's and is lit; the texel `(x, y)` holds `x` as its amount. */
function occlusionOf(downsample: number, lift = 0, flags = 0) {
  const run = shaderRun<{
    spOcclusionCell: (pixel: number[], s: object, noise: number) => OcclusionPick
    spOcclusionHood: (pick: OcclusionPick, local: number[], s: object) => number[][]
    spSkyAt: (cell: number[], N: number[], strength: number) => number[]
  }>(
    temporalShader(downsample, [4, 2], false, 1),
    ['spOcclusionCell', 'spOcclusionHood', 'spSkyAt'],
    {
      SP_OCCLUSION_DOWNSAMPLE: downsample,
      SP_GROUP: 8,
      sp: { size: [64, 64, 16, 0], mode: [0, 0, flags, 0], foliage: [0.7, 1, 0, 0] },
      spOcclusionLast: () => [63 / downsample, 63 / downsample].map(Math.trunc),
      spOcclusionPixel: (cell: number[]) => [cell[0] * downsample, cell[1] * downsample],
      spOcclusionTexel: (cell: number[]) => [0, 0, 1, cell[0]],
      spSurfaceAt: () => ({ lit: true, P: [0, lift, 0], N: [0, 1, 0] }),
      spDepthOf: () => 10,
    },
  )
  return run
}

test('a pixel the occlusion texels can stand for reads the one its noise picks among them, and one nothing can stand for reads the first and is not trusted', () => {
  const surface = { P: [0, 0, 0], N: [0, 1, 0] }
  // Only the texel on the pixel's own place weighs: it is the one picked, the last of the four.
  const stood = occlusionOf(2).spOcclusionCell([10, 10], surface, 0.5)
  assert.deepEqual(stood, { cell: [5, 5], moved: [1, 1], valid: true })
  // Its point lies 0.447 off the plane: a weight of 4 · 2^-10, under the hundredth the pixel is rebuilt from.
  const apart = occlusionOf(2, 0.447).spOcclusionCell([10, 10], surface, 0.5)
  assert.deepEqual(apart, { cell: [4, 4], moved: [0, 0], valid: false })
  // At the image's size the texel is the pixel's own, whatever the noise.
  assert.deepEqual(occlusionOf(1).spOcclusionCell([10, 10], surface, 0.5), {
    cell: [10, 10],
    moved: [0, 0],
    valid: true,
  })
})

test('the pixel zero is counted from the cell before the first, as the pick weighs it: the texel read is the pick’s offset past that cell', () => {
  const surface = { P: [0, 0, 0], N: [0, 1, 0] }
  // The cell before the first lies outside the image and weighs nothing: only the cell (0, 0) weighs, the last of the four, offset (1, 1) from the cell (-1, -1).
  assert.deepEqual(occlusionOf(2).spOcclusionCell([0, 0], surface, 0.5), {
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
  const hood = (downsample: number, cell: number[], moved: number[], local: number[]) =>
    occlusionOf(downsample).spOcclusionHood({ cell, moved, valid: true }, local, {
      P: [0, 0, 0],
      N: [0, 1, 0],
    })[0][3]
  // Four texels over a six wide tile: the texel picked at its right edge has no right neighbours, so the mean is of the two columns left.
  assert.equal(hood(2, [10, 10], [1, 0], [7, 1]), 9.5)
  // Away from the edge all nine count: the column of the texel is the mean.
  assert.equal(hood(2, [10, 10], [0, 0], [3, 3]), 10)
  // At the image's size the tile holds the workgroup and a texel round it: every texel has its eight.
  assert.equal(hood(1, [10, 10], [0, 0], [7, 7]), 10)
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
  const F = SCREEN_PROBE_FLAGS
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

test('near a moving object the occlusion keeps its own count: the fast update cuts the light’s history to an image, not the occlusion’s', () => {
  // A history of ten images (occlusion 0.5, light 0) under a fresh light half of which moves (the fast update at its most, 0.9), the
  // fresh light round the pixel from 0 to 1 (it holds the history's), and a texel of 0.9 whose neighbourhood, 0.7 ± 0.3, holds the
  // history's 0.5 within its deviation: no clamp. The occlusion's fresh sample is that neighbourhood's mean, not the pixel's one texel.
  const moving = {
    fresh: [1, 1, 1, 0.5],
    around: (t: number[]) => (t[0]! < 10 ? [0, 0, 0, 0.5] : [1, 1, 1, 0.5]),
    occlusion: [0, 1, 0, 0.9],
    hood: [
      [0, 1, 0, 0.7],
      [0.5, 0.5, 0.5, 0.3],
    ],
    kept: { light: [0, 0, 0], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
  }
  const pixel = temporalPixel(moving)
  // The light's history is cut to (1 − 0.9) · 10 = one frame: the new light takes a half.
  assert.ok(Math.abs(pixel.light[0] - 0.5) < 0.01, `light ${pixel.light}`)
  assert.ok(pixel.frames < 1, `the light holds an image: ${pixel.frames}`)
  // The occlusion's is not: 0.5 + 0.2 / 11, the mean an eleventh (0.6 with the light's share; 0.5 + 0.4 / 11 with the one texel).
  assert.ok(Math.abs(pixel.occlusion - (0.5 + 0.2 / 11)) < 3e-3, `occlusion ${pixel.occlusion}`)
  assert.equal(pixel.occlusionFrames, LONGEST, 'and keeps its ten images')
  // Where no clamp holds the occlusion's history (its scale zero), the fast update cuts it as the light's: no trail behind the object;
  // and the pixel's own texel is its sample, as the search found it.
  const unclamped = temporalPixel({ ...moving, clamp: 0 })
  assert.ok(Math.abs(unclamped.occlusion - 0.7) < 3e-3, `occlusion ${unclamped.occlusion}`)
  assert.equal(unclamped.occlusionFrames, unclamped.frames)
  // A pixel with no history takes this image's neighbourhood's mean whole and counts none, either way.
  const fresh = temporalPixel({
    fresh: [1, 1, 1, 0.5],
    occlusion: [0, 1, 0, 0.9],
    hood: moving.hood,
  })
  assert.ok(Math.abs(fresh.occlusion - 0.7) < 3e-3, `occlusion ${fresh.occlusion}`)
  assert.deepEqual([fresh.frames, fresh.occlusionFrames], [0, 0])
})

test('a pixel with no history keeps the mean and the deviation of its occlusion’s neighbourhood, which the young history’s filter holds its neighbours to from its first image', () => {
  const hood = [
    [0, 1, 0, 0.6],
    [0.2, 0.2, 0.2, 0.2],
  ]
  const uncovered = temporalPixel({ fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood })
  assert.deepEqual([uncovered.occlusionFrames, uncovered.aside], [0, true], 'young, set aside')
  assert.ok(
    Math.abs(uncovered.hoodMean - 0.6) < 1e-6,
    `the mean ${uncovered.hoodMean}, not its own sample`,
  )
  assert.ok(Math.abs(uncovered.deviation - 0.2) < 1e-6, `the deviation ${uncovered.deviation}`)
  // A settled pixel the clamp holds keeps them too, as it kept the deviation.
  const settled = temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, 0.6],
    hood,
    kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST] },
  })
  assert.ok(Math.abs(settled.hoodMean - 0.6) < 1e-6, `settled: the mean ${settled.hoodMean}`)
  // Where nothing reads them — no young history's words, no history the clamp holds — no neighbourhood is taken.
  const plain = temporalPixel(
    { fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] },
    SCREEN_PROBE_FLAGS.temporal |
      SCREEN_PROBE_FLAGS.occlusion |
      SCREEN_PROBE_FLAGS.occlusionTemporal,
  )
  assert.deepEqual([plain.hoodMean, plain.deviation], [0, 0])
})

test('where the integration applied the occlusion to the light already, the temporal pass keeps none of it: no cell picked, no neighbourhood, its history occlusion the whole amount', () => {
  const code = temporalShader(2, [4, 2], true, 1)
  assert.match(
    code,
    /let occluded=spFlag\(SP_FLAG_OCCLUSION\)&&!spFlag\(SP_FLAG_OCCLUSION_IN_INTEGRATION\);/,
  )
  assert.match(code, /if\(occluded\)\{pick=spOcclusionCell\(at,s,noise\);\}/)
  assert.match(
    code,
    /var occlusion=select\(vec4f\(0\.0,0\.0,1\.0,1\.0\),spOcclusionTexel\(pick\.cell\),occluded\);/,
  )
  assert.match(
    code,
    /let clamps=occluded&&spFlag\(SP_FLAG_OCCLUSION_TEMPORAL\)&&sp\.occlusion\.w>0\.0;/,
  )
  assert.match(
    code,
    /let hooded=\(clamps&&kept\.held>0\.0\)\|\|\(occluded&&spFlag\(SP_FLAG_YOUNG_HISTORY\)&&occlusionFrames<spYoungSettled\(\)\);/,
  )
  assert.match(code, /if\(hooded\)\{hood=spOcclusionHood\(pick,local,s\);\}/)
})
