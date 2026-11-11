// A still view whose pixels each miss several picks, one found after the other, holds within a few images of its last tile: the images after a
// landing hear every pixel (`hearsEveryPixel`), as a barrier's do, where the speaking pixels alone — one in 256, every other row walking its picks —
// found a pixel's next missing tile a round of the rows after its last, and the verification each find restarted never ended.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileCounters } from './counters.ts'
import { hearsEveryPixel, verifyImages } from './convergeRules.ts'
import { FEEDBACK_EVERY, createWebgpuTileFeedback } from './feedback.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The model view's squares of `FEEDBACK_EVERY` pixels, a row of them, its pixels, and the picks each misses: what the pool lacks at first. */
const SQUARES = 16,
  ROW = 4,
  PIXELS = SQUARES * FEEDBACK_EVERY,
  MISSING = 4

/**
 * Images until the model view holds (`counters.verifying` over a round of `phases` closed, nothing pending), at most `bound`; `hearing` says whether
 * an image hears every pixel. Each image, the pixels that speak — all of them on an image that hears every pixel, one in `FEEDBACK_EVERY` else, at
 * the image's phase — on its walking rows name their first missing pick; the next pass lands what the last image named, as the pump does a tile in
 * hand, and counts its quiet passes as the pump does.
 */
function settle(
  hearing: (counters: ReturnType<typeof createTileCounters>) => boolean,
  phases: number,
  bound: number,
) {
  const missing = new Uint8Array(PIXELS).fill(MISSING)
  const counters = createTileCounters()
  let named = 0,
    dense = 0
  for (let image = 0; image < bound; image++) {
    // The pass of this image lands what the last image named.
    const served = named
    for (let p = 0; p < PIXELS; p++) if (missing[p]! & 0x80) missing[p] = (missing[p]! & 0x7f) - 1
    counters.quiet = served || counters.pending ? 0 : counters.quiet + 1
    if (!counters.pending && !counters.verifying(verifyImages(phases)))
      return { images: image, dense }
    const every = hearing(counters)
    if (every) dense++
    named = 0
    const round = Math.floor(image / FEEDBACK_EVERY)
    for (let p = 0; p < PIXELS; p++) {
      // A square's one speaking pixel at the image's phase, or all of them.
      if (!every && p % FEEDBACK_EVERY !== image % FEEDBACK_EVERY) continue
      // Every other row of squares walks; the rows swap each image that hears every pixel, once a round else (`feedbackSwap`).
      if ((Math.floor(p / FEEDBACK_EVERY / ROW) + (every ? image : round)) % 2 !== 0) continue
      if (missing[p]! === 0 || missing[p]! & 0x80) continue
      missing[p] = missing[p]! | 0x80
      named++
    }
  }
  return { images: bound, dense }
}

test('a still view hears every pixel on the images after a landing, with nothing left on its way; a view that moves, or tiles still coming, hear as before', () => {
  assert.equal(
    hearsEveryPixel(true, { pending: 0, quiet: 0 }),
    true,
    'a pass landed tiles: this image hears every pixel',
  )
  assert.equal(
    hearsEveryPixel(true, { pending: 0, quiet: 1 }),
    true,
    'and the next, for the other rows',
  )
  assert.equal(
    hearsEveryPixel(true, { pending: 0, quiet: 2 }),
    false,
    'both rows heard: the verification goes on as ever',
  )
  assert.equal(
    hearsEveryPixel(true, { pending: 3, quiet: 0 }),
    false,
    'tiles on their way would only be named again',
  )
  assert.equal(
    hearsEveryPixel(false, { pending: 0, quiet: 0 }),
    false,
    'a view that moves hears its speaking pixels alone',
  )
  const grown = (since: number) => hearsEveryPixel(true, { pending: 0, quiet: 9 }, since)
  assert.equal(grown(0), true, 'the pool grew: what it refused is asked again')
  assert.equal(grown(1), true, 'and on the other rows')
  assert.equal(grown(2), false, 'then the view verifies as ever')
})

test('a still view whose pixels miss four picks each holds within a few images of its last tile, where the speaking pixels alone never let it hold', () => {
  for (const phases of [1, 8, 32]) {
    const heard = settle((counters) => hearsEveryPixel(true, counters), phases, 4096)
    // A pick a landing, two images to hear both rows and one for the feedback's lag, then a quiet round.
    const bound = 4 * (MISSING + 1) + verifyImages(phases) + 2
    assert.ok(
      heard.images <= bound,
      `${phases} phases: held after ${heard.images} images, bound ${bound}`,
    )
    assert.ok(heard.dense <= 2 * (MISSING + 1), `${heard.dense} images heard every pixel`)
    const sparse = settle(() => false, phases, 4 * FEEDBACK_EVERY)
    assert.equal(
      sparse.images,
      4 * FEEDBACK_EVERY,
      `${phases} phases: the speaking pixels alone still find tiles a thousand images on`,
    )
  }
})

test('an image of a still view that hears every pixel speaks so in every pass that asks its word, the reduction’s included, until the next image says otherwise', () => {
  const feedback = createWebgpuTileFeedback(fakeDevice().device, 4)
  const every = (word: number) => (word & FEEDBACK_EVERY) !== 0
  assert.equal(every(feedback.phaseWord(false)), false, 'an ordinary image: its speaking pixels')
  feedback.hearEvery(true)
  assert.equal(every(feedback.phaseWord(false, true)), true, 'the opaque resolve’s word')
  assert.equal(every(feedback.phaseWord(false)), true, 'a blended fragment’s and the reduction’s')
  feedback.hearEvery(false)
  assert.equal(
    every(feedback.phaseWord(false)),
    false,
    'the next image hears its speaking pixels again',
  )
  assert.equal(
    every(feedback.phaseWord(true)),
    true,
    'a barrier hears every pixel whatever the view',
  )
})
