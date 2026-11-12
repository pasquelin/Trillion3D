// The locator the image proofs read where two images differ by (`differingPixels.ts`): a pixel counts
// past the threshold only, by its greatest colour channel, alpha never; it is visited in reading
// order with its rank, and the box holds every pixel found.
import test from 'node:test'
import assert from 'node:assert/strict'
import { channelDifference, locateDiffering } from './differingPixels.ts'

const WIDTH = 4

/** A grey RGBA image of 4 × 3 pixels, the pixels of `changed` (by index) moved by their `[r, g, b, a]` step. */
function image(changed: Record<number, readonly number[]> = {}) {
  const pixels = new Uint8Array(WIDTH * 3 * 4).fill(100)
  for (const [at, step] of Object.entries(changed))
    step.forEach((by, channel) => (pixels[Number(at) * 4 + channel] += by))
  return pixels
}

test("a pixel's difference is its greatest colour channel's, alpha left out", () => {
  const moved = image({ 0: [-2, 5, 1, 90] })
  assert.equal(channelDifference(moved, image(), 0), 5)
})

test('the pixels past the threshold are visited in reading order, ranked, and boxed', () => {
  const moved = image({ 1: [4, 0, 0, 0], 6: [0, 0, -9, 0], 9: [3, 3, 3, 0], 11: [0, 0, 0, 50] })
  const found: number[][] = []
  const box = locateDiffering(moved, image(), WIDTH, 3, (i, x, y, rank) =>
    found.push([i, x, y, rank]),
  )
  assert.deepEqual(
    found,
    [
      [4, 1, 0, 0],
      [24, 2, 1, 1],
    ],
    'a step of 3 is no difference at a threshold of 3, nor is alpha',
  )
  assert.deepEqual(box, [1, 0, 2, 1])
})

test('no pixel past the threshold: no box, no visit', () => {
  let visits = 0
  assert.equal(
    locateDiffering(image(), image(), WIDTH, 0, () => visits++),
    null,
  )
  assert.equal(visits, 0)
})
