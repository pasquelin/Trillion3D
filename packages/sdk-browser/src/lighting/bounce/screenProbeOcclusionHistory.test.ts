// The screen probes' temporal pass: the occlusion's own count and neighbourhood near what moves and for a pixel with no history, and
// none of it where the integration applied the occlusion already. Split from `screenProbeTemporal.test.ts`, which keeps the occlusion
// texel a pixel reads, the workgroup's tile and the integration's targets.

import test from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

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
