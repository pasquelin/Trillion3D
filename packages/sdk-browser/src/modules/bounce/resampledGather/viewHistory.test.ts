// The resampled gather's histories — its reservoirs and its accumulated light — follow the image
// before by its number, counted in the view's own frames (`viewFrames`): the frames another view
// draws in between move the session's count (`run.frame`), never the number of the view that did
// not draw them. A view drawn beside another one every image carries its histories on, as a view
// drawn alone does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noiseClock } from '../../../frame/revisions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { beginGatherImage, endGatherImage, heldOf } from './frame.ts'

// Mutant: the image numbered by the session's frames (`run.frame`), red — the frame another view
// draws between two of this view's leaves no image before, and its histories start again at each.
test('a view drawn beside another numbers its gather by its own frames, and continues the histories of its image before', () => {
  const noise = { ...noiseClock() }
  const rt = { run: { frame: 10, gate: { hold: { noise } } } } as unknown as WebgpuPagesRuntime
  const state = heldOf({ gpu: {} } as WebgpuPagesRuntime)
  Object.assign(state.ready, { temporal: true, accumulates: true })
  assert.equal(beginGatherImage(rt, state, true), false, 'the first image: no history')
  endGatherImage(state)
  // Another view draws the session's frame 11 (`framesAway`); this view's next is the session's 12.
  rt.run.frame = 12
  noise.framesAway += 1
  assert.equal(beginGatherImage(rt, state, true), true, 'the image after the history’s, its own')
  assert.equal(state.temporalImage, state.image - 1, 'the reservoirs of its image before')
  assert.equal(state.accumulateImage, state.image - 1, 'the light of its image before')
  // A view alone: the session's next frame is its own.
  endGatherImage(state)
  rt.run.frame = 13
  assert.equal(
    beginGatherImage(rt, state, true),
    true,
    'one view alone: the session’s frame before',
  )
})
