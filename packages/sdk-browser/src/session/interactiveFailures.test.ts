// A frame that fails is said, at a bounded pace, and the loop goes on (`interactive.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { queued, start } from './interactive.fixture.ts'

/** An explorer whose frame number `n` fails with `failure(n)`, draws whole where that is none; `count.drawn` counts the
 *  frames it was asked for. */
function explorerOf(failure: (drawn: number) => Error | undefined) {
  const count = { drawn: 0 }
  const explorer = {
    render() {
      const error = failure(++count.drawn)
      if (error) throw error
      return {}
    },
    resize() {},
  }
  return { explorer, count }
}

/** The mocked timers and the clock `performance.now` tells, which the test sets. */
function mockedClock(t: TestContext) {
  const clock = { now: 0 }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => clock.now)
  return clock
}

test('a frame that throws is said once on the console and to the page, and the loop goes on', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const frames = frameQueue(),
    reported: unknown[] = []
  const { explorer, count } = explorerOf((drawn) =>
    drawn > 1 ? new Error('WEBGPU_LOST') : undefined,
  )
  // Reported as an uncaught error is, the page's own watcher names it.
  const reportError = (error: unknown) => void reported.push(error)
  start(explorer, { ...queued(frames), reportError }, { config: { pixelRatio: 1, onFrame() {} } })
  assert.ok(frames.run())
  assert.equal(count.drawn, 2)
  assert.equal(frames.size, 1, 'a frame after it')
  assert.ok(frames.run())
  assert.equal(count.drawn, 3, 'drawn again')
  assert.equal(logged.mock.callCount(), 1, 'the same failure said once')
  assert.match(String(logged.mock.calls[0].arguments[0]), /A frame failed/)
  assert.match(String(logged.mock.calls[0].arguments[1]), /WEBGPU_LOST/)
  assert.match(String(reported), /WEBGPU_LOST/)
  assert.equal(reported.length, 1)
})

test('a failure whose words change at every frame is said once a second, the last one owed said then', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const clock = mockedClock(t)
  const frames = frameQueue()
  const { explorer, count } = explorerOf((drawn) =>
    drawn > 1 ? new Error(`Scene node node-${drawn} was destroyed`) : undefined,
  )
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (let frame = 0; frame < 5; frame++, clock.now += 16) assert.ok(frames.run())
  assert.equal(logged.mock.callCount(), 1, 'five failures in a second, one said')
  clock.now = 1000
  t.mock.timers.tick(1000)
  assert.equal(logged.mock.callCount(), 2, 'the last of them, a second after')
  assert.match(String(logged.mock.calls[1].arguments[1]), /node-6 was destroyed/)
  assert.equal(count.drawn, 6, 'every frame drawn')
})

test('a failure is said again only once the loop drew whole a second after it, whatever the pace', async (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const clock = mockedClock(t)
  const frames = frameQueue()
  const fails = new Set([2, 3, 4, 6, 8])
  const { explorer, count } = explorerOf((drawn) =>
    fails.has(drawn) ? new Error('WEBGPU_LOST') : undefined,
  )
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  const frameAt = async (at: number) => {
    clock.now = at
    assert.ok(frames.run())
    await new Promise(setImmediate)
  }
  // Failing at every frame, frames 1.5 s apart: said once.
  for (const at of [0, 1500, 3000]) await frameAt(at)
  assert.equal(logged.mock.callCount(), 1, 'the same failure at a slow pace: said once')
  // Drawn whole half a second after it: failing again is not said.
  for (const at of [3500, 3600]) await frameAt(at)
  assert.equal(logged.mock.callCount(), 1, 'whole too soon after: not again')
  // Drawn whole a second and more after it: failing again is said.
  for (const at of [5000, 5100]) await frameAt(at)
  t.mock.timers.tick(1000)
  assert.equal(count.drawn, 8)
  assert.equal(logged.mock.callCount(), 2, 'whole a second after, then failed: said again')
})

test('a failure owed goes unsaid once a newer one is said before it, the order kept', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const clock = mockedClock(t)
  const frames = frameQueue()
  const { explorer } = explorerOf((drawn) =>
    drawn > 1 ? new Error(`failure ${'ABC'[drawn - 2]}`) : undefined,
  )
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (const at of [0, 990, 1005]) {
    clock.now = at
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
