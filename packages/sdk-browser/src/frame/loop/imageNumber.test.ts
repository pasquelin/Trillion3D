// The image number: a session's own starts again at each opening, the world's (`ImageClock`)
// runs on across them; a frame held on an answer moves neither.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceImageNumber } from './imageNumber.ts'
import { createImageClock, imageAtMs } from '../../diagnostic/time/imageClock.ts'

const session = () => ({
  ...{ frame: 0, images: 0, viewFrames: 0, viewImages: 0 },
  ...{ frameHeld: false, heldEmpty: false },
})

test("the world's image number runs on across its sessions; a session's own starts again", () => {
  const clock = createImageClock()
  const first = session()
  advanceImageNumber(first, false, clock)
  advanceImageNumber(first, false, clock)
  const second = session()
  assert.equal(clock.images, 2, 'the next image of the world')
  advanceImageNumber(second, false, clock)
  assert.deepEqual([second.frame, clock.images], [1, 3])
})

test('a frame held on an answer moves neither number; a still image held moves both', () => {
  const clock = createImageClock()
  const run = session()
  advanceImageNumber(run, true, clock)
  assert.deepEqual([run.frame, clock.images], [0, 0], 'held on an answer: no image')
  advanceImageNumber({ ...run, frameHeld: true }, true, clock)
  assert.equal(clock.images, 1, 'a still image held is an image')
})

test("a frame asked and not drawn moves the frame, no image counted: the session's nor the world's", () => {
  const clock = createImageClock()
  const run = session()
  advanceImageNumber(run, false, clock, false)
  assert.deepEqual([run.frame, run.images, clock.images], [1, 0, 0])
  advanceImageNumber(run, false, clock)
  assert.deepEqual([run.frame, run.images, clock.images], [2, 1, 1])
  assert.deepEqual([run.viewFrames, run.viewImages], [2, 1], "the drawn view's own move with them")
})

test("an image's time is since the world started", () => {
  const clock = createImageClock()
  const atMs = imageAtMs(clock)
  assert.ok(Number.isInteger(atMs) && atMs >= 0 && atMs < 1000, 'whole ms since the start')
})
