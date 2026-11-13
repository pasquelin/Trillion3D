// The occlusion's count cut by how far the clamp moved its history (`temporalWgsl.ts`): a history the box pulled far is young and the young
// history's filter takes it; a still view's micro-clamps stay under the dead zone, its count whole at every image; where a mover stands
// over or beside the pixel a history the box moved is taken to the box's mean, and the darkness a wheel left under a moving body goes at
// once, counted as the mean's images, never this image's few rays alone.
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

/** A road pixel under a car's body (a share `moving` of the light it reads moves: a half, the fast update at its most; held as it was the
 *  image before), whose occlusion history held `held` over ten images, under a fresh occlusion of 0.6 whose box is 0.6 ± 0.15. */
const underBody = (held: number, { moving = 0.5, frames = LONGEST } = {}) => {
  const fast = Math.min(Math.max((Math.min(moving * 10, 1) - 0.2) / 0.8, 0), 0.9)
  return temporalPixel({
    fresh: [1, 1, 1, moving],
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.15, 0.15, 0.15, 0.15],
    ],
    kept: {
      light: [1, 1, 1],
      occlusion: [0, 1, 0, held],
      counts: [Math.min((1 - fast) * LONGEST, LONGEST), fast, frames],
    },
  })
}

test('a wheel rolling under a moving body: the darkness its contact left on the still road goes at the first image it is gone', () => {
  // The front wheel stood on the pixel: its history holds the contact's 0.35, a deviation and two thirds under the box the body alone leaves.
  // Under a still view's dead zone it was held at the box's edge with all its images (0.46), then crept up an eleventh an image.
  let pixel = underBody(0.35)
  assert.ok(
    Math.abs(pixel.occlusion - 0.6) < 3e-3,
    `the wheel gone: the road under the body (${pixel.occlusion})`,
  )
  // Taken to the box's mean, nine texels of this image, it counts the four images the mean is worth: cut to none, this image's few rays
  // showed alone, a speckle round every car.
  assert.equal(pixel.occlusionFrames, 4, 'the mean’s four images')
  // Then the road under the body as it is: inside the box, its count grows again image after image (four bits of a code: 5.33, 6.67, 8).
  for (let image = 1; image <= 3; image++) {
    const before = pixel.occlusionFrames
    pixel = underBody(pixel.occlusion, { frames: before })
    assert.ok(
      pixel.occlusionFrames > before,
      `image ${image}: no image cut (${before} → ${pixel.occlusionFrames})`,
    )
  }
  // The road beside the wheel, whose history the box holds: its ten images whole, no more grain than before near the car.
  const beside = underBody(0.6)
  assert.equal(beside.occlusionFrames, LONGEST, 'the road the wheel never darkened keeps its count')
})

test('a still view keeps the dead zone of its noise — nothing moves, a far mover a few rays in a hundred see —, bit for bit as before', () => {
  // The same history held at the box's edge with all its images, an eleventh of the fresh occlusion blended: the micro-clamps of a view's
  // noise are never cut. Cut wherever any motion was seen, a still view's flicker rose from 0.513 % to 0.597 %.
  const views = {
    still: underBody(0.35, { moving: 0.004 }),
    'a far mover (3 % of the rays: a fast update of an eighth)': underBody(0.35, { moving: 0.03 }),
  }
  for (const [view, pixel] of Object.entries(views)) {
    assert.ok(Math.abs(pixel.occlusion - (0.45 + 0.15 / 11)) < 3e-3, `${view}: ${pixel.occlusion}`)
    assert.equal(pixel.occlusionFrames, LONGEST, `${view}: its count whole`)
  }
})

test('near a mover a history the box moved by a sliver goes a share of the way to the mean, as far as it moved, and keeps most of its images', () => {
  // The box 0.6 ± 0.15 moves the history 0.43 by 0.02 to its edge: a fifth of half the spread past a step of the word, so a fifth of the
  // way on to the mean (0.48) and a fifth of the way down to the mean's four images (8.8, coded 8.67). Cut to none past a step, as it was,
  // every micro-clamp near a car showed this image's few rays alone.
  const sliver = underBody(0.43)
  const taken = (0.02 - 1 / 255) / (0.075 + 1 / 255)
  const history = 0.45 + taken * 0.15
  assert.ok(
    Math.abs(sliver.occlusion - (history + (0.6 - history) / (LONGEST - taken * 6 + 1))) < 3e-3,
    `${sliver.occlusion}`,
  )
  assert.ok(Math.abs(sliver.occlusionFrames - (LONGEST - taken * 6)) <= 1 / 3 + 1e-9, `${sliver.occlusionFrames} images`)
})
