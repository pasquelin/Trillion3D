// A tick that put a paced image on the canvas (`apart`) draws its frame in a task of its own, after
// the tick's callback (`post`): the browser shows the image as the rendering update after the
// callbacks runs, before the frame's script. A frame so left that has not run when the next tick
// comes is drawn first; a tick that put none draws at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createExplorerFrameScheduler } from './frameScheduler.ts'

test('a frame whose tick put an image on the canvas is drawn in a task of its own, never out of order', () => {
  const posted: (() => void)[] = [],
    drawn: string[] = []
  let tick: FrameRequestCallback | undefined,
    apart = true,
    at = 0
  const scheduler = createExplorerFrameScheduler({
    request: (callback) => ((tick = callback), 1),
    cancel: () => {},
    render: () => void drawn.push(`frame ${at}`),
    pending: () => new Promise<never>(() => {}),
    error: (error) => {
      throw error
    },
    apart: () => apart,
    post: (task) => void posted.push(task),
  })
  scheduler.invalidate()
  tick!((at = 1))
  assert.deepEqual(drawn, [], 'not drawn in the tick’s callback')
  posted.shift()!()
  assert.deepEqual(drawn, ['frame 1'], 'drawn in the task posted after it')
  tick!((at = 2))
  tick!((at = 3))
  assert.deepEqual(drawn, ['frame 1', 'frame 3'], 'the one left drawn first, at the next tick')
  posted.splice(0).forEach((task) => task())
  assert.deepEqual(drawn, ['frame 1', 'frame 3', 'frame 3'], 'each left one drawn once')
  apart = false
  tick!((at = 4))
  assert.deepEqual(drawn.at(-1), 'frame 4', 'a tick that put no image draws at once')
  assert.equal(posted.length, 0)
  scheduler.dispose()
})
