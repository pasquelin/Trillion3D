// The resampled gather's histories — its reservoirs and its accumulated light — follow the image
// before by its number, counted in the view's own frames (`run.viewFrames`): the frames another view
// draws in between move the session's count (`run.frame`), never the number of the view that did
// not draw them. A view drawn beside another one every image carries its histories on, as a view
// drawn alone does.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { beginGatherImage, endGatherImage, heldOf } from './frame.ts'
import { followsLast } from '../../../frame/loop/imageNumber.ts'

// Mutant: the image numbered by the session's frames (`run.frame`), red — the frame another view
// draws between two of this view's leaves no image before, and its histories start again at each.
test('a view drawn beside another numbers its gather by its own frames, and continues the histories of its image before', () => {
  const rt = { run: { frame: 10, viewFrames: 10 } } as unknown as WebgpuPagesRuntime
  const state = heldOf({ gpu: {} } as WebgpuPagesRuntime)
  Object.assign(state.ready, { temporal: true, accumulates: true })
  assert.equal(beginGatherImage(rt, state, true), false, 'the first image: no history')
  endGatherImage(rt, state)
  // Another view draws the session's frame 11; this view's next is the session's 12, its own 11.
  Object.assign(rt.run, { frame: 12, viewFrames: 11 })
  assert.equal(beginGatherImage(rt, state, true), true, 'the image after the history’s, its own')
  assert.equal(state.temporalImage, rt.run.viewFrames - 1, 'the reservoirs of its image before')
  assert.equal(state.accumulateImage, rt.run.viewFrames - 1, 'the light of its image before')
  // A view alone: the session's next frame is its own.
  endGatherImage(rt, state)
  Object.assign(rt.run, { frame: 13, viewFrames: 12 })
  assert.equal(
    beginGatherImage(rt, state, true),
    true,
    'one view alone: the session’s frame before',
  )
})

// Mutant: the histories made at `NEVER_SEEN` (-1), red — a new view's first frame is its 0, which
// -1 is the frame before: its first image would read reservoirs and light no image wrote.
test('a new view’s first image, its frame 0, continues no history of the gather', () => {
  const rt = { run: { frame: 7, viewFrames: 0 } } as unknown as WebgpuPagesRuntime
  const state = heldOf({ gpu: {} } as WebgpuPagesRuntime)
  assert.equal(beginGatherImage(rt, state, true), false, 'no image before its first')
  for (const last of [state.temporalImage, state.accumulateImage])
    assert.equal(followsLast(last, rt.run.viewFrames), false, 'no history written before it')
})
