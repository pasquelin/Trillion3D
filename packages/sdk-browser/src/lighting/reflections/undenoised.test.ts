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

test('the share out stands still from an image to the next where nothing averages it, and turns where the rays accumulate', () => {
  const sharp = (averaged: boolean, image: number) => {
    const { reflectionShownSharp } = shaderRun<{
      reflectionShownSharp: (P: number[], rough: number, g: number[]) => boolean
    }>(wgslModule(reflectionSeenWgsl(1)), ['reflectionShownSharp'], {
      ...layer(averaged),
      ...{ reflectionView: { temporal: [0, image, 3, 0] }, viewEyeDistance: () => 0 },
    })
    return PIXELS.map((g) => reflectionShownSharp([0, 0, 0], 0.125, g))
  }
  assert.deepEqual(sharp(false, 3), sharp(false, 4))
  assert.notDeepEqual(sharp(true, 3), sharp(true, 4))
})

/** The share of 32 draws whose far march meets something, and the most looks one takes: a ray that sinks from 800 m to 2 km as it goes 120
 *  pixels up an image `high` pixels tall, whose depth is `depthAt(y)`. */
function farMarch(depthAt: (y: number) => number, averaged: boolean, high = 1000) {
  let looks = 0
  const { reflectionLinearTrace } = shaderRun<{
    reflectionLinearTrace: (ray: object, dither: number) => number[]
  }>(wgslModule(reflectionSeenWgsl(1)), ['reflectionLinearTrace'], {
    ...layer(averaged),
    reflectionView: { scene: [0, 16, 0, 0], march: [0.005, 2, 0, 2000], slab: [0.1, 0, 0.1, 0] },
    view: { viewport: [1000, high] },
    slabPerspective: () => true,
    reflectionFarthest: ([, y]: number[]) => (looks++, y! < high ? depthAt(y!) : NaN),
  })
  const ray = { o: [500, 0, AHEAD], d: [0, 120, END - AHEAD], end: 1, span: 1200, wb: 800 }
  let [met, most] = [0, 0]
  for (let k = 0; k < 32; k++) {
    looks = 0
    const [, y, hit] = reflectionLinearTrace(ray, (k + 0.5) / 32)
    if (hit === 1) {
      met++
      assert.ok(y! < high, `met at ${y}, out of the image`)
    }
    most = Math.max(most, looks)
  }
  return { share: met / 32, most }
}
/** The device's depths of the ray's two ends and of a wall 1500 m off, and the row at which the ray passes behind that wall. */
const [AHEAD, WALL, END] = [0.1 / 800, 0.1 / 1500, 0.1 / 2000]
const PASSES = (120 * (AHEAD - WALL)) / (AHEAD - END)

test('the far march of a layer nothing averages meets the crest of a hill whatever its draw, by one more look at most', () => {
  const wallUpTo = (crest: number) => (y: number) => (y < crest ? WALL : 0)
  for (const over of [1.5, 3, 5]) {
    const averaged = farMarch(wallUpTo(PASSES + over), true).share
    assert.ok(averaged > 0 && averaged < 1, `${averaged} of the draws, for the accumulation`)
    assert.equal(
      farMarch(wallUpTo(PASSES + over), false).share,
      1,
      `${over} pixels under the crest`,
    )
  }
  const above = farMarch(wallUpTo(PASSES - 1.5), false)
  assert.equal(above.share, 0, 'above the crest, the sky')
  assert.ok(above.most <= 17, `${above.most} looks`)
})

test('so does it at the border of the image: a wall it passes behind before it leaves, never one past the border nor a ground it does not reach', () => {
  const wall = () => WALL
  for (const over of [2, 4, 6]) {
    const { share, most } = farMarch(wall, false, Math.ceil(PASSES) + over)
    assert.equal(share, 1, `the border ${over} pixels past where the ray meets the wall`)
    assert.ok(most <= 17, `${most} looks`)
    assert.ok(
      farMarch(wall, true, Math.ceil(PASSES) + over).share < 1,
      'the accumulation shares it',
    )
  }
  assert.equal(farMarch(wall, false, Math.floor(PASSES) - 1).share, 0, 'met past the border alone')
  // A ground that falls away as fast as the ray sinks, half a step under it all along.
  const sinks = (AHEAD - END) / 120
  const ground = (y: number) => AHEAD - sinks * (y + 4)
  for (const high of [40, 61, 97]) assert.equal(farMarch(ground, false, high).share, 0)
})

test('those of a layer that accumulates its rays share it out by the noise', () => {
  for (const vignette of [0.4, 0.6]) {
    const taken = answers(true, vignette) / 64
    assert.ok(Math.abs(taken - vignette) < 0.1, `${taken} of the pixels, not ${vignette}`)
  }
})
