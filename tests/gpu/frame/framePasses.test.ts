// The passes of each frame filed by the frame's place (`framePasses.ts`): a turn that recorded no frame shifts none
// of the next — what the resize proof reads the composite of (`mirrorResizePage.ts`). Mutant, red: each turn filed in
// its order, a turn without a frame taking the place of the next frame's labels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { passesByFrame } from './framePasses.ts'

test('a turn that recorded no frame shifts none of the next frame’s passes', () => {
  const frames: string[] = [],
    labels = new Set<string>()
  const passes = passesByFrame(frames, labels)
  // A turn whose frame was not recorded: its passes belong to no frame.
  passes.before()
  labels.add('Trillion3D held image')
  // The next turn records its frame, the composite among its passes.
  passes.before()
  labels.add('Trillion3D planar reflection composite')
  frames.push('drawn')
  // And one more, which encodes none.
  passes.before()
  frames.push('still')
  passes.end()
  assert.deepEqual([...(passes.of(0) ?? [])], ['Trillion3D planar reflection composite'])
  assert.deepEqual([...(passes.of(1) ?? [])], [])
  assert.equal(passes.of(2), undefined, 'no third frame')
})
