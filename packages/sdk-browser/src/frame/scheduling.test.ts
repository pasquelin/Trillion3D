// A task posted (`taskPoster`) runs in a task of its own, after the one that posts it — the frame a
// tick that put an image on the canvas left (`../schedule/frameScheduler.ts`, `framesApart`) —, once
// a post, and never once its port is closed: a scheduler disposed draws nothing more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { taskPoster, yieldToEventLoop } from './scheduling.ts'

// Behaviour: each post runs the task once, never in the task that posts it; a post closed before it
// ran runs nothing. Mutant: `close` leaving the port open runs the last post.
test('a task posted runs once a post in a task of its own, and none once the poster is closed', async () => {
  let runs = 0,
    ran = () => {}
  const poster = taskPoster(() => {
    runs++
    ran()
  })
  const once = () => new Promise<void>((done) => (ran = done))
  let next = once()
  poster.post()
  assert.equal(runs, 0, 'not in the task that posts it')
  await next
  next = once()
  poster.post()
  await next
  assert.equal(runs, 2, 'once a post')
  poster.post()
  poster.close()
  await new Promise((done) => setTimeout(done, 20))
  assert.equal(runs, 2, 'nothing once closed')
})

test('a yield to the event loop settles in a task of its own', async () => {
  let settled = false
  const yielded = yieldToEventLoop().then(() => (settled = true))
  await Promise.resolve()
  assert.equal(settled, false, 'not in the microtasks of the task that yields')
  await yielded
  assert.equal(settled, true)
})
