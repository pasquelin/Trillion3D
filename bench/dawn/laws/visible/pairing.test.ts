// Which pose the image on the canvas was drawn with (#1618, `pairing.ts`): the one its engine frame
// was posed with in `beforeFrame`, never the one the path stands at when it reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPairing, staleImage } from './pairing.ts'
import type { FrameVerdict } from '../../../../packages/sdk-core/src/contracts/metrics.ts'

/** An engine frame ended with `verdict`, its image numbered `image`, telling `owedShown`. */
const ending = (
  verdict: FrameVerdict | null,
  image: number | null,
  owedShown: number | null = null,
) => ({
  frameVerdict: verdict,
  image,
  owedShown,
})

test('an image is paired with the pose its own frame was drawn with', () => {
  const pairing = createPairing()
  pairing.want(60)
  assert.equal(pairing.posed(), 60)
  pairing.ended(ending('drawn', null))
  assert.equal(pairing.shown, 60)
})

test('an image drawn before the path set its next pose stays paired with the pose before', () => {
  // Seed 2, fast: an answer lands while the bench settles and the engine draws, posed at 60; the
  // path then wants 61 and the display frame it gives draws none.
  const pairing = createPairing()
  pairing.want(60)
  pairing.posed()
  pairing.ended(ending('drawn', null))
  pairing.posed()
  pairing.ended(ending('drawn', null))
  pairing.want(61)
  assert.equal(pairing.shown, 60, 'the canvas holds an image of 60: not one to judge at 61')
  pairing.posed()
  pairing.ended(ending('drawn', null))
  assert.equal(pairing.shown, 61)
})

test('a held image leaves the canvas and its pose as they were; a swapped one is shown', () => {
  const pairing = createPairing()
  pairing.want(10)
  pairing.posed()
  pairing.ended(ending('drawn', null))
  pairing.want(11)
  for (const held of ['still', 'heldOnAnswer', 'targetsAwaited', 'withheld'] as const) {
    pairing.posed()
    pairing.ended(ending(held, null))
    assert.equal(pairing.shown, 10, held)
  }
  pairing.posed()
  pairing.ended(ending(null, null))
  assert.equal(pairing.shown, 10, 'a frame that says nothing of its image')
  pairing.posed()
  pairing.ended(ending('swapped', null))
  assert.equal(pairing.shown, 11)
})

test('the images shown are counted, held ones not', () => {
  const pairing = createPairing()
  pairing.want(90)
  for (const verdict of ['drawn', 'still', 'drawn', 'withheld', 'swapped'] as const) {
    pairing.posed()
    pairing.ended(ending(verdict, null))
  }
  assert.equal(pairing.count, 3)
})

test('an image is stale only where it repeats the last one judged at another pose whose reference differs', () => {
  const a = Uint8Array.of(1, 2, 3),
    b = Uint8Array.of(1, 2, 4)
  // The references of the two poses: what the scene shows from each.
  const there = Uint16Array.of(0, 5, 5),
    moved = Uint16Array.of(0, 0, 5)
  const was = { last: a, pose: 60, reference: there }
  assert.equal(staleImage(was, Uint8Array.of(1, 2, 3), 61, moved), true)
  assert.equal(staleImage(was, b, 61, moved), false, 'a new image')
  assert.equal(
    staleImage({ ...was, pose: 90 }, a, 90, moved),
    false,
    'the same pose again: a reload',
  )
  // Past the scene's end both poses see nothing: the same image is the right one.
  assert.equal(staleImage(was, a, 61, Uint16Array.of(0, 5, 5)), false, 'the same view from both')
  const unjudged = { last: null, pose: -1, reference: null }
  assert.equal(staleImage(unjudged, a, 61, moved), false, 'after a frame unjudged')
})

test('a held image is the image of a frame whose pose is the very pose it was drawn with', () => {
  // A still eye: every frame stands at one pose, the engine rightly holds its image.
  const still = createPairing(() => true)
  still.want(0)
  still.posed()
  still.ended(ending('drawn', null))
  for (const [frame, held] of [
    [1, 'still'],
    [2, 'heldOnAnswer'],
    [3, 'withheld'],
  ] as const) {
    still.want(frame)
    still.posed()
    still.ended(ending(held, null))
    assert.equal(still.shown, frame, held)
  }
  assert.equal(still.count, 1, 'no new image shown')
  // A moving eye: a held image stays the pose before's, the frame unpaired.
  const moving = createPairing((a, b) => a === b)
  moving.want(0)
  moving.posed()
  moving.ended(ending('drawn', null))
  moving.want(1)
  moving.posed()
  moving.ended(ending('still', null))
  assert.equal(moving.shown, 0)
  // A frame that says nothing of its image pairs nothing.
  still.want(4)
  still.posed()
  still.ended(ending(null, null))
  assert.equal(still.shown, 3)
})

test('a paced image pairs with the pose it was drawn at, once the frame that puts it on tells it', () => {
  const pairing = createPairing()
  pairing.want(4)
  pairing.posed()
  pairing.ended(ending('drawn', 104))
  // Drawn for its slot at pose 5: not on the canvas yet, alone it pairs nothing.
  pairing.want(5)
  pairing.posed()
  pairing.ended(ending('drawnOwed', 105))
  assert.equal(pairing.shown, 4)
  assert.equal(pairing.count, 1)
  // The next refresh, posed at 6, puts image 105 on: the canvas holds pose 5's, not 6's.
  pairing.want(6)
  pairing.posed()
  pairing.ended(ending('still', null, 105))
  assert.equal(pairing.shown, 5)
  assert.equal(pairing.count, 2)
  // An image told shown whose drawing was never seen pairs nothing.
  pairing.posed()
  pairing.ended(ending('still', null, 999))
  assert.equal(pairing.shown, 5)
})

test('a frame not drawn pairs nothing, even at the pose the canvas holds', () => {
  const still = createPairing(() => true)
  still.want(0)
  still.posed()
  still.ended(ending('drawn', 1))
  still.want(1)
  still.posed()
  still.ended(ending('notDrawn', null))
  assert.equal(still.shown, 0)
  still.posed()
  still.ended(ending('drawnOwed', 2))
  assert.equal(still.shown, 0, 'a paced image alone, at the same pose')
})
