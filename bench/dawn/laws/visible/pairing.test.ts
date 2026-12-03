// Which pose the image on the canvas was drawn with (#1618, `pairing.ts`): the one its engine frame
// was posed with in `beforeFrame`, never the one the path stands at when it reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPairing } from './pairing.ts'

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
