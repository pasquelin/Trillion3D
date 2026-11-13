// The occlusion's count cut by how far the clamp moved its history (`temporalWgsl.ts`): a history the box pulled far is young and the young
// history's filter takes it; a still view's micro-clamps stay under the dead zone, its count whole at every image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

/** A pixel whose history held the occlusion `held` (the open sky straight up), its counts whole, under a box of mean `mean` and deviation
 *  `deviation`, its own sample `sample`. */
const pulled = (held: number, mean: number, deviation: number, sample = mean, occlusionFrames = LONGEST) =>
  temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, sample],
    hood: [
      [0, 1, 0, mean],
      [deviation, deviation, deviation, deviation],
    ],
    kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, held], counts: [LONGEST, 0, occlusionFrames] },
  })

test('a history the clamp pulled far from where it stood counts no image: the dark trail of a foot on a lit floor is young, and filtered', () => {
  const trail = pulled(0.1, 0.8, 0.05)
  assert.equal(trail.frames, LONGEST, 'the light settled')
  assert.equal(trail.occlusionFrames, 0, 'the occlusion pulled 0.65 by a box of 0.05: none of its images left')
  assert.ok(trail.aside, 'set aside for the filter')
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
