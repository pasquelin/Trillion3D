// The screen probes' history at rest (`temporalWgsl.ts`): a still pixel's light converges, image after image, to its mean; in motion the
// history is the longest, as it was; a light that changes is let go at once.

import test from 'node:test'
import assert from 'node:assert/strict'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

/** The light a still pixel's probes leave it at image `k`, of mean `mean`: scattered by fifteen percent in a turn of eight images (the
 *  probes' ray directions and tile jitter) and eight in a turn of three, so that every twenty-four images average to the mean exactly. */
const sample = (k: number, mean: number) =>
  mean * (1 + 0.15 * Math.sin((2 * Math.PI * k) / 8) + 0.08 * Math.sin((2 * Math.PI * k) / 3 + 1))

/** The images to come from a history `from` (its light, its counts: the light's frames, the fast update, the occlusion's, the images past
 *  the longest), each fed the words the last wrote: `still` whether the reads are still ones; the fresh light round the pixel spans the
 *  scatter of a light of `mean` (each neighbour's probes at another jitter). The blue noise turns by the golden ratio an image. */
function images(count: number, still: boolean, from: { light: number; counts: number[] }, mean = 0.8, first = 0) {
  let kept = { light: [from.light, from.light, from.light], occlusion: [0, 1, 0, 0.9], counts: from.counts }
  const out: ReturnType<typeof temporalPixel>[] = []
  for (let k = first; k < first + count; k++) {
    const x = sample(k, mean)
    const pixel = temporalPixel({
      fresh: [x, x, x, 0.01],
      occlusion: [0, 1, 0, 0.9],
      hood: [[0, 1, 0, 0.9], [0.01, 0.01, 0.01, 0.01]],
      kept,
      range: [[0.75 * mean, 0.75 * mean, 0.75 * mean], [1.25 * mean, 1.25 * mean, 1.25 * mean], [0, 0, 0], [0, 0, 0]],
      still,
      noise: (k * 0.6180339887) % 1,
    })
    kept = {
      light: pixel.light,
      occlusion: [0, 1, 0, pixel.occlusion],
      counts: [pixel.frames, 0, pixel.occlusionFrames, pixel.still],
    }
    out.push(pixel)
  }
  return out
}

/** One level of a display showing the light at white: a 255th of the sRGB curve, whose slope there is 0.44 — 0.9 % of the light (a
 *  fifth of a level at mid grey). */
const LEVEL = 0.009

const settled = { light: 0.8, counts: [LONGEST, 0, LONGEST, 0] }

test('a still pixel’s light converges: from 150 images on, two images differ by under a level, its mean within a percent', () => {
  const run = images(200, true, settled)
  assert.equal(run.at(-1)!.still, 127, 'the history holds the longest and 127 images more')
  assert.equal(run.at(-1)!.frames, LONGEST)
  for (let k = 150; k < 200; k++) {
    const change = Math.abs(run[k].light[0] - run[k - 1].light[0]) / run[k - 1].light[0]
    assert.ok(change < LEVEL, `image ${k}: ${(change * 100).toFixed(2)} %`)
  }
  const mean = run.slice(-24).reduce((sum, pixel) => sum + pixel.light[0], 0) / 24
  assert.ok(Math.abs(mean / 0.8 - 1) < 0.01, `its mean ${mean}`)
})

test('in motion the history holds the longest, as it did: no image past it', () => {
  const run = images(40, false, settled)
  assert.ok(run.every((pixel) => pixel.still === 0 && pixel.frames === LONGEST))
})

test('a history three quarters of a width outside the fresh light round it loses half its images, those past the longest first', () => {
  // The range 0.6 to 1 (a width of 0.4), the history 1.3: half of its 137 images, the longest ten and 58.5 past them, and this one.
  const [pixel] = images(1, true, { light: 1.3, counts: [LONGEST, 0, LONGEST, 127] }, 0.8)
  assert.equal(pixel.frames, LONGEST)
  assert.ok(pixel.still >= 58 && pixel.still <= 61, `${pixel.still}`)
})

test('a light put out is let go at once, the images held past the longest with it', () => {
  const rest = images(160, true, settled).at(-1)!
  assert.equal(rest.still, 127)
  // Half the light: the fresh light round the pixel lies a whole width under its history.
  const [out] = images(1, true, { light: rest.light[0], counts: [LONGEST, 0, LONGEST, rest.still] }, 0.4, 160)
  assert.ok(Math.abs(out.light[0] / sample(160, 0.4) - 1) < 0.01, `the new light whole: ${out.light}`)
  assert.deepEqual([out.frames, out.still], [0, 0], 'none of its images left')
})
