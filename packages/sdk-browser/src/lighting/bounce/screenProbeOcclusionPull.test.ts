// The occlusion's count cut by how far the clamp moved its history (`temporalWgsl.ts`): a history the box pulled far is young and the young
// history's filter takes it; a still view's micro-clamps stay under the dead zone, its count whole at every image — the box never narrower
// than the noise the history has seen, whose deviation it carries beside its counts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

/** A pixel whose history held the occlusion `held` (the open sky straight up), its counts whole and the deviation `kept`, under a box of
 *  mean `mean` and deviation `deviation`, its own sample `sample`. */
const pulled = (held: number, mean: number, deviation: number, sample = mean, occlusionFrames = LONGEST, kept = 0) =>
  temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, sample],
    hood: [
      [0, 1, 0, mean],
      [deviation, deviation, deviation, deviation],
    ],
    kept: {
      light: [0.5, 0.5, 0.5],
      occlusion: [0, 1, 0, held],
      counts: [LONGEST, 0, occlusionFrames],
      deviation: kept,
    },
  })

/** A seeded draw in [0, 1) (mulberry32): the same noise at every run. */
function draws(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('a history the clamp pulled far from where it stood counts no image: the dark trail of a foot on a lit floor is young, and filtered', () => {
  const trail = pulled(0.1, 0.8, 0.05)
  assert.equal(trail.frames, LONGEST, 'the light settled')
  assert.equal(trail.occlusionFrames, 0, 'the occlusion pulled 0.65 by a box of 0.05: none of its images left')
  assert.ok(trail.aside, 'set aside for the filter')
  assert.ok(Math.abs(trail.deviation - 0.05) < 1 / 255, `its deviation this image's alone: ${trail.deviation}`)
  // The noise its history saw widens the box, never keeps a history the change left far behind.
  const noisy = pulled(0.1, 0.8, 0.05, 0.8, LONGEST, 0.2)
  assert.equal(noisy.occlusionFrames, 0, 'pulled 0.5 past a box of 0.2: none left either')
})

test('a still view’s noise never cuts the occlusion’s count: 64 images whose box moves by one and a half deviations either way', () => {
  // The box of an image: its eight neighbours its mean plus or minus 0.02, its centre the mean, which swings by 1.5 deviations an image.
  const deviation = 0.02 * Math.sqrt(8 / 9)
  let held = 0.5,
    frames = LONGEST
  for (let image = 0; image < 64; image++) {
    const mean = 0.5 + 1.5 * deviation * (image % 2 ? -1 : 1)
    const pixel = pulled(held, mean, deviation, mean, frames)
    assert.equal(pixel.occlusionFrames, LONGEST, `image ${image}: the count whole`)
    assert.equal(pixel.aside, false, `image ${image}: nothing set aside`)
    held = pixel.occlusion
    frames = pixel.occlusionFrames
  }
})

test('a still view’s bounded noise never cuts the occlusion’s count: nine samples of an image all at the open sky give a box of no width', () => {
  // A flat road open to the sky, as the GPU searches it: whole (1) seven times in ten, else 0.97 — a mean of 0.991, a deviation of
  // √(0.7 · 0.3) · 0.03 = 0.0137. One image in 25 (0.7⁹) the nine samples round the pixel are all 1: their box has no width, the history
  // lies 0.009 under it, past the dead zone of a step of the word, and the clamp cut the whole count — 5 % of a still road's pixels
  // young at any image (green under a half in the view of the history's frames), a fresh pattern each image. The noise of each image
  // and the pixel's blue noise are drawn; the history carries its deviation as the pass keeps it.
  const draw = draws(1598)
  let held = 0.991,
    frames = LONGEST,
    deviation = 0.0137
  for (let image = 0; image < 300; image++) {
    const samples = Array.from({ length: 9 }, () => (draw() < 0.7 ? 1 : 0.97))
    const mean = samples.reduce((sum, x) => sum + x, 0) / 9
    const spread = Math.sqrt(Math.max(samples.reduce((sum, x) => sum + x * x, 0) / 9 - mean * mean, 0))
    const pixel = temporalPixel({
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, samples[4]!],
      hood: [
        [0, 1, 0, mean],
        [0, 0, 0, spread],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, held], counts: [LONGEST, 0, frames], deviation },
      noise: draw(),
    })
    const box = `box ${mean.toFixed(4)} ± ${spread.toFixed(4)}, history ${held.toFixed(4)} ± ${deviation.toFixed(4)}`
    assert.equal(pixel.occlusionFrames, LONGEST, `image ${image}: the count whole (${box})`)
    assert.equal(pixel.aside, false, `image ${image}: nothing set aside`)
    held = pixel.occlusion
    frames = pixel.occlusionFrames
    deviation = pixel.deviation
  }
})

test('the deviation a history holds is the root of the mean of its neighbourhood’s squared deviations over its images, rounded either way by the pixel’s noise', () => {
  // Kept 3 steps of 255, this image's 4, a settled count (an eleventh): √((10 · 9 + 16) / 11) = 3.104 steps, which rounding to the nearest
  // would leave at 3 for ever; sixteen noises round it to 3 fourteen times and 4 twice, 3.125.
  const held = (noise: number, deviation: number) =>
    temporalPixel({
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0, 0, 0, deviation],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST], deviation: 3 / 255 },
      noise,
    }).deviation * 255
  const steps = Array.from({ length: 16 }, (_, k) => held((k + 0.5) / 16, 4 / 255))
  assert.ok(Math.abs(steps.reduce((sum, s) => sum + s, 0) / 16 - 3.125) < 1e-6, `${steps}`)
  // An image whose nine samples hold one value takes an eleventh of the history's deviation, not all of it: √(90 / 11) = 2.86 steps.
  assert.ok(Math.abs(held(0.5, 0) - 3) < 1e-6, 'three steps kept')
})
