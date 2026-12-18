// The image a proof reads after a pose it did not hold (`poseShown.ts`): its pose's where the frame
// put it on the canvas, or held the one before still and that one was drawn from the same camera;
// another pose's where the frame withheld its image, held it on the device or drew none. Mutants, each
// red: `still` refused (the pose already shown read as not shown, 30 frames of it a refusal); `still`
// taken whatever camera drew the image before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shownAtItsPose, shownFrame, type FrameSeen } from './poseShown.ts'

const A = [1, 0, 0, 1],
  B = [2, 0, 0, 1]
const at = (verdict: string, camera: number[]): FrameSeen => ({ verdict, camera })

test('a frame that put its image on the canvas shows its pose', () => {
  assert.equal(shownAtItsPose([at('drawn', A)]), true)
  assert.equal(shownAtItsPose([at('withheld', A), at('swapped', B)]), true)
  assert.equal(shownAtItsPose([at('drawnOwed', B)]), true, 'sent before the capture reads')
})

test('a still frame shows its pose where the image before was drawn from its camera', () => {
  assert.equal(shownAtItsPose([at('drawn', A), at('still', A)]), true, 'the pose shown already')
  assert.equal(shownAtItsPose([at('drawn', A), at('still', A), at('still', A)]), true)
  assert.equal(shownAtItsPose([at('drawn', A), at('still', B)]), false, 'another camera drew it')
  assert.equal(
    shownAtItsPose([at('drawn', A), at('withheld', B), at('still', B)]),
    false,
    'its own image withheld: the canvas holds the pose before',
  )
})

test('a frame that withheld, held or drew no image shows no pose of its own', () => {
  for (const verdict of ['withheld', 'heldOnAnswer', 'targetsAwaited', 'notDrawn'])
    assert.equal(shownAtItsPose([at('drawn', A), at(verdict, B)]), false, verdict)
  assert.equal(shownAtItsPose([]), false, 'no frame')
  assert.equal(shownAtItsPose([at('still', A)]), false, 'no image put on the canvas')
})

test('the frame that drew the image shown: the last where it put its own, the one a still frame held', () => {
  assert.equal(shownFrame([at('drawn', A), at('drawn', B)]), 1)
  assert.equal(shownFrame([at('withheld', A), at('drawn', A), at('still', A), at('still', A)]), 1)
  assert.equal(shownFrame([at('drawn', A), at('still', B)]), -1, 'another camera drew it')
  assert.equal(shownFrame([at('drawn', A), at('withheld', A)]), -1)
})
