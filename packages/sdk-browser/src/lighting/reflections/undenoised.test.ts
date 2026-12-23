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

test('those of a layer that accumulates its rays share it out by the noise', () => {
  for (const vignette of [0.4, 0.6]) {
    const taken = answers(true, vignette) / 64
    assert.ok(Math.abs(taken - vignette) < 0.1, `${taken} of the pixels, not ${vignette}`)
  }
})
