// Where a frame of the physics streams its tiles: around the view target's eyes the world's controls
// give — the avatar in hand —, else the camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { createSessionFrame } from './sessionFrame.ts'
import { frameParts } from './sessionFrame.fixture.ts'

/** A session's parts as a frame reads them, idle, its tiles' updates heard. */
function idleParts(streamed: number[][]) {
  return frameParts(
    { step: 0, owed: 0 },
    {
      s: { dirty: false, redraw: false, drawnStep: 0, drawnOwed: 0, received: 0, owed: 0 },
      tiles: { update: (eye: ArrayLike<number>) => void streamed.push(Array.from(eye)) },
    },
  )
}

test('the tiles stream around the view target’s eyes where the controls give them, else the camera', () => {
  const streamed: number[][] = []
  const frame = createSessionFrame(idleParts(streamed))
  const camera = new Camera('perspective')
  camera.position.set(1, 2, 3)
  frame.frame(camera, null)
  frame.frame(camera, null, null, (out) => (out.set([7, 8, 9]), true))
  frame.frame(camera, null, null, () => false)
  assert.deepEqual(streamed, [
    [1, 2, 3],
    [7, 8, 9],
    [1, 2, 3],
  ])
})
