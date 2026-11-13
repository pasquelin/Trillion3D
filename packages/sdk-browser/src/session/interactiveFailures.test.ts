// A frame that fails is said, at a bounded pace, and the loop goes on (`interactive.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { queued, start } from './interactive.fixture.ts'

test('a frame that throws is said once on the console and to the page, and the loop goes on', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const frames = frameQueue(),
    reported: unknown[] = []
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn > 1) throw new Error('WEBGPU_LOST')
      return {}
    },
    resize() {},
  }
  // Reported as an uncaught error is, the page's own watcher names it.
  const reportError = (error: unknown) => void reported.push(error)
  start(explorer, { ...queued(frames), reportError }, { config: { pixelRatio: 1, onFrame() {} } })
  assert.ok(frames.run())
  assert.equal(drawn, 2)
  assert.equal(frames.size, 1, 'a frame after it')
  assert.ok(frames.run())
  assert.equal(drawn, 3, 'drawn again')
  assert.equal(logged.mock.callCount(), 1, 'the same failure said once')
  assert.match(String(logged.mock.calls[0].arguments[0]), /A frame failed/)
  assert.match(String(logged.mock.calls[0].arguments[1]), /WEBGPU_LOST/)
  assert.match(String(reported), /WEBGPU_LOST/)
  assert.equal(reported.length, 1)
})

test('a failure whose words change at every frame is said once a second, the last one owed said then', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const frames = frameQueue()
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn > 1) throw new Error(`Scene node node-${drawn} was destroyed`)
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (let frame = 0; frame < 5; frame++, now += 16) assert.ok(frames.run())
  assert.equal(logged.mock.callCount(), 1, 'five failures in a second, one said')
  now = 1000
  t.mock.timers.tick(1000)
  assert.equal(logged.mock.callCount(), 2, 'the last of them, a second after')
  assert.match(String(logged.mock.calls[1].arguments[1]), /node-6 was destroyed/)
  assert.equal(drawn, 6, 'every frame drawn')
})

test('a failure that comes back after a second without it is said again, never while it keeps coming', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const frames = frameQueue()
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn % 2 === 0) throw new Error('WEBGPU_LOST')
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (let frame = 0; frame < 3; frame++, now += 2000) assert.ok(frames.run())
  assert.equal(logged.mock.callCount(), 2, 'failed, two seconds without, failed again: said twice')
  for (let frame = 0, at = 4016; frame < 6; frame++, at += 16) {
    now = at
    assert.ok(frames.run())
  }
  t.mock.timers.tick(1000)
  assert.equal(logged.mock.callCount(), 2, 'failing every other frame: not again, then nor after')
})

test('a failure owed goes unsaid once a newer one is said before it, the order kept', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const frames = frameQueue()
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn > 1) throw new Error(`failure ${'ABC'[drawn - 2]}`)
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (const at of [0, 990, 1005]) {
    now = at
    assert.ok(frames.run())
  }
  t.mock.timers.tick(1000)
  const said = logged.mock.calls.map((call) => String(call.arguments[1]))
  assert.deepEqual(
    said,
    ['Error: failure A', 'Error: failure C'],
    'B, outrun by C, never said after it',
  )
})
