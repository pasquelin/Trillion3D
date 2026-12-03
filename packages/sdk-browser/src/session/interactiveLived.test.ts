// The loop of a session that does not draw (`SessionState.drawing`): each display frame is lived —
// the host's prologue, then the session's frame without its image (`live`) —, its first at start
// too, never drawn, never left out nor held by the engine, waiting on no device and running no
// epilogue; drawn again from the display frame after the session draws again. On a stub window
// whose frames the test runs (`interactive.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { decided, frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { queued, start } from './interactive.fixture.ts'

test('a session that does not draw lives every display frame without its image, and draws again from the next one once it draws', async () => {
  const frames = frameQueue()
  const log: string[] = []
  const explorer = {
    render: () => (log.push('render'), {}),
    live: () => void log.push('live'),
    resize() {},
  }
  const config = {
    interactive: true,
    beforeFrame: () => void log.push('before'),
    onFrame: () => void log.push('after'),
  }
  const { runtime } = start(explorer, queued(frames), { config, drawing: false })
  const { engine } = runtime
  engine.skipsFrame = () => (log.push('skip'), false)
  engine.drawsApart = () => (log.push('apart'), false)
  engine.holdsFrame = () => (log.push('holds'), false)
  runtime.pendingFrame = async () => (log.push('pending'), false)
  assert.deepEqual(log, ['before', 'live'], 'the first frame, at start, lived')
  log.length = 0
  for (let tick = 0; tick < 3; tick++) assert.ok(frames.run(), 'a frame at every display frame')
  await decided()
  assert.deepEqual(
    log,
    ['before', 'live', 'before', 'live', 'before', 'live'],
    'lived: no image, no epilogue, nothing the engine leaves out, holds or answers',
  )
  log.length = 0
  runtime.state.drawing = true
  assert.ok(frames.run())
  await decided()
  assert.deepEqual(
    log,
    ['skip', 'apart', 'holds', 'before', 'render', 'after', 'pending'],
    'drawn from the next display frame',
  )
})

test('a frame lived without its image makes no answer of its own: it waits for no device', async (t) => {
  const frames = frameQueue()
  const explorer = { render: () => ({}), live() {}, resize() {} }
  start(explorer, queued(frames), { config: { interactive: true }, drawing: false })
  const made = t.mock.method(Promise, 'resolve')
  for (let tick = 0; tick < 3; tick++) assert.ok(frames.run(), 'a frame at every display frame')
  await decided()
  const answers = made.mock.calls.filter((call) => call.arguments[0] === false)
  assert.equal(answers.length, 0, 'none made a frame')
})
