// Which pose the image on the canvas was drawn with (#1618, `pairing.ts`): the one its engine frame
// was posed with in `beforeFrame`, never the one the path stands at when it reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPairing, staleImage } from './pairing.ts'

test('an image is paired with the pose its own frame was drawn with', () => {
  const pairing = createPairing()
  pairing.want(60)
  assert.equal(pairing.posed(), 60)
  pairing.ended('drawn')
  assert.equal(pairing.shown, 60)
})

test('an image drawn before the path set its next pose stays paired with the pose before', () => {
  // Seed 2, fast: an answer lands while the bench settles and the engine draws, posed at 60; the
  // path then wants 61 and the display frame it gives draws none.
  const pairing = createPairing()
  pairing.want(60)
  pairing.posed()
  pairing.ended('drawn')
  pairing.posed()
  pairing.ended('drawn')
  pairing.want(61)
  assert.equal(pairing.shown, 60, 'the canvas holds an image of 60: not one to judge at 61')
  pairing.posed()
  pairing.ended('drawn')
  assert.equal(pairing.shown, 61)
})

test('a held image leaves the canvas and its pose as they were; a swapped one is shown', () => {
  const pairing = createPairing()
  pairing.want(10)
  pairing.posed()
  pairing.ended('drawn')
  pairing.want(11)
  for (const held of ['still', 'heldOnAnswer', 'targetsAwaited', 'withheld'] as const) {
    pairing.posed()
    pairing.ended(held)
    assert.equal(pairing.shown, 10, held)
  }
  pairing.posed()
  pairing.ended(null)
  assert.equal(pairing.shown, 10, 'a frame that says nothing of its image')
  pairing.posed()
  pairing.ended('swapped')
  assert.equal(pairing.shown, 11)
})

test('the images shown are counted, held ones not', () => {
  const pairing = createPairing()
  pairing.want(90)
  for (const verdict of ['drawn', 'still', 'drawn', 'withheld', 'swapped'] as const) {
    pairing.posed()
    pairing.ended(verdict)
  }
  assert.equal(pairing.count, 3)
})

test('an image is stale only where it repeats the last one judged at another pose, the eye moving', () => {
  const a = Uint8Array.of(1, 2, 3),
    b = Uint8Array.of(1, 2, 4)
  assert.equal(staleImage({ last: a, pose: 60 }, Uint8Array.of(1, 2, 3), 61, true), true)
  assert.equal(staleImage({ last: a, pose: 60 }, b, 61, true), false, 'a new image')
  assert.equal(
    staleImage({ last: a, pose: 90 }, a, 90, true),
    false,
    'the same pose again: a reload',
  )
  assert.equal(staleImage({ last: a, pose: 60 }, a, 61, false), false, 'the eye still')
  assert.equal(staleImage({ last: null, pose: -1 }, a, 61, true), false, 'after a frame unjudged')
})

test('a held image is the image of a frame whose pose is the very pose it was drawn with', () => {
  // A still eye: every frame stands at one pose, the engine rightly holds its image.
  const still = createPairing(() => true)
  still.want(0)
  still.posed()
  still.ended('drawn')
  for (const [frame, held] of [
    [1, 'still'],
    [2, 'heldOnAnswer'],
    [3, 'withheld'],
  ] as const) {
    still.want(frame)
    still.posed()
    still.ended(held)
    assert.equal(still.shown, frame, held)
  }
  assert.equal(still.count, 1, 'no new image shown')
  // A moving eye: a held image stays the pose before's, the frame unpaired.
  const moving = createPairing((a, b) => a === b)
  moving.want(0)
  moving.posed()
  moving.ended('drawn')
  moving.want(1)
  moving.posed()
  moving.ended('still')
  assert.equal(moving.shown, 0)
  // A frame that says nothing of its image pairs nothing.
  still.want(4)
  still.posed()
  still.ended(null)
  assert.equal(still.shown, 3)
})
