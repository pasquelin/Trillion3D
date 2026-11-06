// The cut's two-pass occlusion holds back what the previous image's pyramid hides, and a still view
// under the antialiasing jitter converges to a held image. A wall and a slab behind it: seen beside
// the wall, the slab is drawn into the pyramid; hidden behind it, the main pass holds it for the
// post pass (`occluded`), the post pass's pyramid hides it again (`postHidden > 0`), and the image is
// held within the limit. Every held image equals a fresh engine's at the same pose within three display
// steps, temporal antialiasing on (`twoPassPage.ts`): the history keeps the reference's 11-11-10 colour,
// whose exponential average, its dither frozen at rest, comes to rest on a value its own past chose. Its
// blue, a float of five mantissa bits (red and green have six), rounds a colour by half of 1/32 of
// itself: at the light of this scene (display 200, linear 0.58, 154 display steps a unit there) 1.4
// steps, either way in each of the two histories — under three steps on a few pixels (3 of 9216 measured,
// a hundredth at most); a cut held back or hidden wrongly differs by a whole colour, or on more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof, assertSoundProof } from '../../kit/device/enginePageProof.ts'

type Reading = Awaited<ReturnType<typeof import('./twoPassPage.ts').runTwoPass>>

/** Display steps two 11-11-10 histories of one pose may rest apart, and on how many pixels at most
 *  (the header's bounds). */
const HISTORY_STEPS = 3,
  HISTORY_PIXELS = (96 * 96) / 100 // a hundredth of the proofs' viewport (`VIEWPORT`, 96 × 96)

test('the previous pyramid holds back, the post pass hides, and the still view holds', async () => {
  const reading = (await runPageProof(
    resolve(import.meta.dirname, 'twoPassPage.ts'),
    'hizTwoPass',
    'runTwoPass',
  )) as Reading
  console.log(JSON.stringify({ adapter: reading.adapter, steps: reading.steps }))
  assertSoundProof(reading)
  const [beside, hidden, again] = reading.steps
  for (const { x, images, gap, where, maxChannelError } of reading.steps) {
    assert.ok(images !== null, `at x=${x}, the still view was never held`)
    assert.ok(
      maxChannelError <= HISTORY_STEPS && gap <= HISTORY_PIXELS,
      `at x=${x}, the held image differs from a fresh engine's on ${gap} pixels, by ${maxChannelError} at most: ${where.join('; ')}`,
    )
  }
  assert.ok(beside.slab > 0, 'beside the wall, the slab is seen')
  assert.equal(hidden.slab, 0, 'behind the wall, the slab is hidden')
  assert.ok(again.slab > 0, 'beside the wall again, the slab is seen again')
  // Drawn beside the wall, then hidden: the previous pyramid holds the slab back from the main
  // pass, and the post pass's pyramid hides it again. The counts are the cut's, every image: what
  // the main pass held is published, what the post pass hid is asserted.
  assert.equal(beside.postHidden, 0, 'beside the wall, the post pass hides nothing')
  assert.ok(hidden.postHidden > 0, 'behind the wall, the post pass hid nothing the main pass held')
})
