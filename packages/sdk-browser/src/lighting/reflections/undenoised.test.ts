// A hit near the border of the image, or whose depth lies at the edge of the thickness the last image is held to, is the screen's by
// a draw of the pixel's noise, which the accumulation averages. A layer whose rays nothing averages (the water's front layer, its
// denoising off by default) would show that draw as grain, one pixel in two: it takes one answer for all its pixels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionSeenWgsl } from './seen.ts'
import { REFLECTION_COUNTS } from './constants.ts'

/** The answers of 8 by 8 neighbouring pixels to one hit of vignette `vignette`, `averaged` where their layer accumulates. */
function answers(averaged: boolean, vignette: number) {
  const { reflectionSeenAnswer } = shaderRun<{
    reflectionSeenAnswer: (...args: unknown[]) => { hit: boolean }
  }>(wgslModule(reflectionSeenWgsl(1)), ['reflectionSeenAnswer'], {
    reflectionView: { historyThickness: 0.1, temporal: [0, 3, 3, 0] },
    reflectionDone: (bit: number) => averaged || bit !== REFLECTION_COUNTS.REFLECTION_TEMPORAL,
    worldAt: () => [0, 0, 1],
    reflectionPast: () => ({ pixel: [10.5, 20.5], z: 0.5, valid: true }),
    reflectionHitVignette: () => vignette,
    reflectionPastTexel: () => [10, 20],
    reflectionPastShown: () => ({ texel: [10, 20], shown: true }),
    reflectionLitAt: () => [2, 2, 2],
    reflectionClampRay: (c: number[]) => c,
    reflectionMovesAt: () => false,
  })
  const hits = Array.from({ length: 64 }, (_, k) => {
    const coord = [k % 8, k >> 3]
    return reflectionSeenAnswer([0, 0, 0], [10.5, 20.5], 0.5, [10.5, 20.5], [1, 0, 0], coord, true)
      .hit
  })
  return hits.filter(Boolean).length
}

test('the pixels of a layer nothing averages take one answer to one hit', () => {
  assert.equal(answers(false, 0.6), 64)
  assert.equal(answers(false, 0.4), 0)
})

/** The names a shipped function of the reflections is run with where the rays of its layer are `averaged` or not. */
const layer = (averaged: boolean) => ({
  reflectionView: { temporal: [0, 3, 3, 0], scene: [0, 16, 0, 0] },
  reflectionDone: (bit: number) => averaged || bit !== REFLECTION_COUNTS.REFLECTION_TEMPORAL,
})
const PIXELS = Array.from({ length: 64 }, (_, k) => [k % 8, k >> 3])

test('neighbours share out the rays the triangles answer, averaged or not: no seam where they end', () => {
  for (const averaged of [true, false]) {
    // Between 0.1 of roughness, under which every ray is theirs, and 0.15, past which none is.
    for (const way of [0.25, 0.5, 0.75]) {
      const { reflectionShownSharp } = shaderRun<{
        reflectionShownSharp: (P: number[], rough: number, g: number[]) => boolean
      }>(wgslModule(reflectionSeenWgsl(1)), ['reflectionShownSharp'], {
        ...layer(averaged),
        viewEyeDistance: () => 0,
      })
      const rough = 0.1 + way * 0.05,
        sharp = PIXELS.filter((g) => reflectionShownSharp([0, 0, 0], rough, g)).length / 64
      assert.ok(Math.abs(sharp - (1 - way)) < 0.1, `${sharp} of the pixels at ${way} of the way`)
    }
  }
})

test('the far march of a layer nothing averages meets the crest of a hill whatever its draw, by one more look at most', () => {
  // A ray that sinks from 800 m to 2 km as it goes 120 pixels up the image, a wall 1500 m off up to the row `crest`, the sky above it.
  const [ahead, wall, end] = [0.1 / 800, 0.1 / 1500, 0.1 / 2000]
  const passes = (120 * (ahead - wall)) / (ahead - end)
  let looks = 0
  const run = (crest: number, averaged: boolean) =>
    shaderRun<{ reflectionLinearTrace: (ray: object, dither: number) => number[] }>(
      wgslModule(reflectionSeenWgsl(1)),
      ['reflectionLinearTrace'],
      {
        ...layer(averaged),
        reflectionView: {
          ...{ scene: [0, 16, 0, 0], march: [0.005, 2, 0, 2000], slab: [0.1, 0, 0.1, 0] },
        },
        view: { viewport: [1000, 1000] },
        slabPerspective: () => true,
        reflectionFarthest: ([, y]: number[]) => (looks++, y! < crest ? wall : 0),
      },
    )
  const ray = { o: [500, 0, ahead], d: [0, 120, end - ahead], end: 1, span: 1200, wb: 800 }
  const draws = Array.from({ length: 32 }, (_, k) => (k + 0.5) / 32)
  const share = (crest: number, averaged: boolean) => {
    const trace = run(crest, averaged)
    return draws.filter((draw) => trace.reflectionLinearTrace(ray, draw)[2] === 1).length / 32
  }
  // The crest a pixel and more above where the ray passes behind the wall, then a pixel under it.
  for (const over of [1.5, 3, 5]) {
    const averaged = share(passes + over, true)
    assert.ok(averaged > 0 && averaged < 1, `${averaged} of the draws, for the accumulation`)
    assert.equal(share(passes + over, false), 1, `${over} pixels under the crest`)
  }
  assert.equal(share(passes - 1.5, false), 0, 'above the crest, the sky')
  looks = 0
  run(passes - 1.5, false).reflectionLinearTrace(ray, 0.5)
  assert.ok(looks <= 17, `${looks} looks`)
})

test('those of a layer that accumulates its rays share it out by the noise', () => {
  for (const vignette of [0.4, 0.6]) {
    const taken = answers(true, vignette) / 64
    assert.ok(Math.abs(taken - vignette) < 0.1, `${taken} of the pixels, not ${vignette}`)
  }
})
