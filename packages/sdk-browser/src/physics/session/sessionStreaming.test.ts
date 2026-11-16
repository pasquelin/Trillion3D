// Where a frame of the physics streams its tiles: around the view target's eyes the world's controls
// give — the avatar in hand, as Unreal's streaming source is its view target's —, else the camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { createSessionFrame } from './sessionFrame.ts'
import type { SessionParts } from './sessionParts.ts'
import { createStepHooks } from '../step/stepHooks.ts'

/** A session's parts as a frame reads them, idle, its tiles' updates heard. */
function idleParts(streamed: number[][]) {
  const drawn = { step: 0, owed: 0 }
  return {
    s: { dirty: false, redraw: false, drawnStep: 0, drawnOwed: 0, received: 0, owed: 0 },
    clock: { drawn, frame: () => 0, advanced: 0, paused: false, asked: 0 },
    link: { at: () => 0, flush() {}, advance() {} },
    touched: { id: 0, eye: null },
    stats: { mainMs: 0 },
    view: () => 100,
    tiles: { update: (eye: ArrayLike<number>) => void streamed.push(Array.from(eye)) },
    ragdolls: null,
    pushes: { write() {} },
    character: { flush() {} },
    vehicles: { flush() {} },
    bodies: { left: [] },
    // No page hook held: the frame sends its steps at once and the page reads the newest tick.
    ...{ hooks: createStepHooks(), reads: { follow() {}, reach() {} } },
  } as unknown as SessionParts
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
