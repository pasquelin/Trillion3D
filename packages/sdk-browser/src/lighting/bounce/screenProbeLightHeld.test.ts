// The light held after what moved (`preBlurWgsl.ts` and `temporalWgsl.ts`, `spLightHeld`): for the seven images after the fast update last ran, counted down
// whatever the hold does, the history is held to the fresh light round the pixel (a probe's spacing round it) and its count cut by how far
// that moved it, so the darkness a passing car left on the road goes as the fresh light leaves it, never one image's probe noise; while the
// fast update runs its own law holds the history, and a pixel it did not reach for that long is never held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

/** The occlusion of the road, settled and still: none of these tests moves it. */
const ROAD = {
  occlusion: [0, 1, 0, 0.6],
  hood: [
    [0, 1, 0, 0.6],
    [0.05, 0.05, 0.05, 0.05],
  ],
}

/** An image of the road pixel: the fresh light `light`, a share `moving` of it moving, the fresh light round it `spread` under it to its
 *  left and over it to its right (0.05 unless named), and the history `kept` (its light, its counts, its images held) the last image wrote. */
const imageOf = (light: number, moving: number, kept: Kept, spread = 0.05) =>
  temporalPixel({
    ...ROAD,
    fresh: [light, light, light, moving],
    around: (t) => {
      const near = light + (t[0]! < 10 ? -spread : spread)
      return [near, near, near, moving]
    },
    kept: {
      light: [kept.light, kept.light, kept.light],
      occlusion: [0, 1, 0, 0.6],
      counts: [kept.frames, kept.fast, LONGEST],
      hold: kept.hold,
    },
  })
type Kept = { light: number; frames: number; fast: number; hold: number }
const keptOf = (pixel: ReturnType<typeof imageOf>): Kept => ({
  light: pixel.light[0]!,
  frames: pixel.frames,
  fast: pixel.fastHeld,
  hold: pixel.hold,
})
const SETTLED: Kept = { light: 1, frames: LONGEST, fast: 0, hold: 0 }

test('a car passing: the darkness its rays caught on the road goes as the fresh light round the pixel leaves it, not at a young history’s share', () => {
  // The open road settled at 1. Three images under the car (its rays on it: half the light moves, the fast update at its most): 0.5. Then
  // the car drives away and its rays leave it (no light moves), while the light it blocked comes back over five images: 0.4 to 1.
  let kept = SETTLED
  const images = [
    ...[0.5, 0.5, 0.5].map((light) => [light, 0.5]),
    ...[0.4, 0.55, 0.7, 0.85, 1].map((light) => [light, 0.004]),
  ]
  const shown: number[] = []
  for (const [light, moving] of images) {
    const pixel = imageOf(light!, moving!, kept)
    shown.push(pixel.light[0]!)
    kept = keptOf(pixel)
  }
  assert.ok(
    Math.abs(shown[0]! - 0.75) < 0.02,
    `under the car, the fast update's own law: half the open road kept (${shown})`,
  )
  // Held to the images the rays saw the motion (the reference's clamp), the history kept the car's 0.48 at a young share and showed
  // 0.66 here; held after it and cut, it shows the fresh light, within a step of its word.
  assert.ok(Math.abs(shown[7]! - 1) < 0.02, `the car gone: the open road again (${shown})`)
  // The road at rest from then on: the hold counts down to none and the history regrows to the longest.
  for (let image = 0; image < 14; image++) kept = keptOf(imageOf(1, 0.004, kept))
  assert.equal(kept.frames, LONGEST, 'the count whole')
  assert.equal(kept.hold, 0, 'held no more')
})

test('the hold ends by itself: a history the fresh light round it never holds is let go after seven images, then written by the plain law', () => {
  // Just after the motion: seven images to hold. The fresh light swings 0.6, 0.4 image after image within a range of ±0.01, which never
  // holds the history: cut whole at every held image — a count that never regrew kept a hold that waited for it for good.
  let kept: Kept = { light: 0.5, frames: 5, fast: 0, hold: 7 }
  const swing = (image: number) => (image % 2 ? 0.4 : 0.6)
  for (let image = 0; image < 7; image++) {
    const pixel = imageOf(swing(image), 0.004, kept, 0.01)
    assert.equal(pixel.frames, 0, `image ${image}: held and cut`)
    kept = keptOf(pixel)
  }
  assert.equal(kept.hold, 0, 'the hold counted down to none')
  const free = imageOf(swing(7), 0.004, kept, 0.01)
  assert.ok(free.frames > 0, `no more held: its count grows (${free.frames})`)
  assert.ok(
    Math.abs(free.light[0]! - (kept.light + swing(7)) / 2) < 0.02,
    `and its light blends at a half: ${free.light}`,
  )
})

test('a pixel whose probes see a dynamic object standing still at every image is written by the fast update’s law alone, never held', () => {
  // Its rays counted as moving at every image: the fast update at its most, the count cut to one image, the history far outside the fresh
  // light round it. The image the base draws: the history and the fresh light at a half each, image after image.
  let kept: Kept = { light: 0.5, frames: LONGEST, fast: 0, hold: 0 }
  for (let image = 0; image < 4; image++) {
    const pixel = imageOf(1, 0.5, kept, 0.01)
    assert.ok(
      Math.abs(pixel.light[0]! - (kept.light + 1) / 2) < 0.02,
      `image ${image}: a half, unheld (${pixel.light})`,
    )
    kept = keptOf(pixel)
  }
})

/** A held road pixel (three images left to hold) whose history settled at `kept` (five images), under the fresh light `light` of a texel:
 *  its own and its eight next texels' (`near`), the others' (`far`). */
const heldUnder = (kept: number, light: (t: number[], near: boolean) => number[]) =>
  temporalPixel({
    ...ROAD,
    fresh: light([10, 10], true),
    around: (t) => light(t, Math.max(Math.abs(t[0]! - 10), Math.abs(t[1]! - 10)) <= 1),
    kept: {
      light: [kept, kept, kept],
      occlusion: [0, 1, 0, 0.6],
      counts: [5, 0, LONGEST],
      hold: 3,
    },
  })
const grey = (c: number, read = 0.004) => [c, c, c, read]

test('the probes’ noise of one image never restarts a held history: its range is taken a probe’s spacing round the pixel, over other probes', () => {
  // This image the probes the pixel reads are 8 % bright over all their footprint, its eight next texels with it; a probe's spacing away
  // the probes round them are 8 % dark to the left and bright to the right. Ranged over the next texels the settled 1 lay outside and was
  // cut, the light shown this image's 1.08: a cloud of the probes' noise wherever it happened.
  const pixel = heldUnder(1, (t, near) => grey(near ? 1.08 : t[0]! < 10 ? 0.92 : 1.08))
  assert.ok(pixel.frames > 5, `its count grows: ${pixel.frames}`)
  assert.ok(
    Math.abs(pixel.light[0]! - (1 + 0.08 / 7)) < 0.02,
    `a seventh of the new light: ${pixel.light}`,
  )
})

test('a held history is ranged over the texels that read the probes alone: one that read none (the sky past the kerb) widens nothing', () => {
  // The car's darkness, 0.5, kept; the road lit at 1 all round but for one texel a spacing up and left that read no probe (zero).
  const pixel = heldUnder(0.5, (t, near) =>
    !near && t[0]! < 10 && t[1]! < 10 ? grey(0, 0) : grey(1),
  )
  assert.equal(pixel.frames, 0, 'cut whole: the zero is no light of the probes')
  assert.ok(Math.abs(pixel.light[0]! - 1) < 0.02, `the road again: ${pixel.light}`)
})

test('a still pixel no moving light reaches is never held: a history far from the fresh light round it blends at an eleventh, its count whole', () => {
  const pixel = imageOf(1, 0.004, { light: 0.5, frames: LONGEST, fast: 0, hold: 0 })
  assert.ok(Math.abs(pixel.light[0]! - (0.5 + 0.5 / 11)) < 0.01, `its eleventh: ${pixel.light}`)
  assert.equal(pixel.frames, LONGEST)
  assert.equal(pixel.hold, 0)
  assert.equal(
    pixel.stores.size,
    4,
    'the history’s words, the shading, the depth and the light’s short memory: no store more',
  )
})

test('the hold’s law: the history held to the fresh range, its images cut by how far it lay outside, none within half the range’s width, all from a whole one', () => {
  const { spLightHeld } = shaderRun<{
    spLightHeld: (
      light: number[],
      rough: number[],
      range: number[][],
    ) => { light: number[]; cut: number }
  }>(temporalShader(1, [4, 2], true, 1), ['spLightHeld'], {})
  const range = [
    [0.4, 0.4, 0.4],
    [0.6, 0.6, 0.6],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const held = (light: number) => spLightHeld([light, light, light], [0, 0, 0], range)
  assert.deepEqual([held(0.5).light[0], held(0.5).cut], [0.5, 0], 'inside: as it is')
  assert.ok(
    Math.abs(held(0.65).light[0]! - 0.6) < 1e-6 && held(0.65).cut === 0,
    'a quarter of a width out: held, no image cut',
  )
  assert.ok(Math.abs(held(0.75).cut - 0.5) < 1e-6, 'three quarters out: half its images')
  assert.equal(held(0.85).cut, 1, 'a width and a quarter out: all of them')
  assert.equal(held(0.15).cut, 1, 'under the range alike')
})
