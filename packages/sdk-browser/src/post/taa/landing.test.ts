// Only what the history no longer describes — a view cut, new targets, the pass switched — drops
// it, the jitter back to phase zero, as a camera cut restarts the sample sequence.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countStillImage, dropTaaHistory, forgetsViewBefore } from './landing.ts'
import { createTaaFrameState } from './frameState.ts'

test('a dropped history restarts the jitter at phase zero', () => {
  const frame = Object.assign(createTaaFrameState(), { sample: 3, hasHistory: true })
  dropTaaHistory(frame)
  assert.deepEqual([frame.sample, frame.hasHistory], [0, false])
})

test('a view without the pass has nothing to drop', () => {
  assert.doesNotThrow(() => dropTaaHistory(undefined))
})

// A motion no revision tells — a deformation playing — restarts the still images in a row and not
// the images since the view changed: the view is held only once the history forgot it, as after a
// change (#1598). Held at a whole history's count, 74 images at half the display's side, it kept
// about a third of what the motion left.
test('a history that followed a motion no revision told forgets it before its view is held; one that followed none as before', () => {
  const frame = createTaaFrameState()
  // Each image submitted as it is kept: its stamp written into the frame at once.
  const submitted = { set: (key: string, value: unknown) => Object.assign(frame, { [key]: value }) }
  const kept = (still: boolean) => countStillImage(frame, still, submitted)
  const forgetting = 370
  const held = (since: number) => !forgetsViewBefore(frame, since, forgetting)
  for (let i = 0; i < 74; i++) kept(true)
  assert.equal(held(Infinity), true, 'opened still: none to forget')
  kept(false)
  assert.equal(frame.accumulated, 1, 'the motion begins the run anew')
  for (let i = 1; i < 74; i++) kept(true)
  assert.equal(held(Infinity), false, '74 images after it stopped')
  for (let i = 74; i < forgetting; i++) kept(true)
  assert.equal(held(Infinity), true, 'forgotten')
  assert.equal(held(10), false, 'a change told counts from itself')
  dropTaaHistory(frame)
  assert.equal(held(Infinity), true, 'dropped: none to forget')
})
