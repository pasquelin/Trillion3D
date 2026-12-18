// A frame that fails is said, at a bounded pace, and the loop goes on (`interactive.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { queued, start } from './interactive.fixture.ts'
import { turns } from '../../../../tests/kit/turns.ts'

/** The loop on a clock and timers in the test's hands, its `n`th image throwing what `thrown`
 *  gives, if anything (the first is drawn at start): `at(ms)` draws the next frame at `ms` and lets
 *  its feedback land; `said()`, the failures said on the console. */
function failingLoop(t: TestContext, thrown: (n: number) => Error | undefined) {
  const logged = t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0,
    drawn = 0
  t.mock.method(performance, 'now', () => now)
  const frames = frameQueue()
  const explorer = {
    render() {
      const error = thrown(++drawn)
      if (error) throw error
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  return {
    drawn: () => drawn,
    said: () => logged.mock.calls.map((call) => String(call.arguments[1])),
    async at(ms: number) {
      now = ms
      assert.ok(frames.run())
      await turns(1)
    },
  }
}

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

test('a failure whose words change at every frame is said once a second, the last one owed said then', async (t) => {
  const loop = failingLoop(t, (n) =>
    n > 1 ? Error(`Scene node node-${n} was destroyed`) : undefined,
  )
  for (const ms of [0, 16, 32, 48, 64]) await loop.at(ms)
  assert.equal(loop.said().length, 1, 'five failures in a second, one said')
  t.mock.timers.tick(1000)
  assert.equal(loop.said().length, 2, 'the last of them, a second after')
  assert.match(loop.said()[1], /node-6 was destroyed/)
  assert.equal(loop.drawn(), 6, 'every frame drawn')
})

test('a failure is said again only once the loop drew whole a second after it, whatever the pace', async (t) => {
  const fails = new Set([2, 3, 4, 6, 8])
  const loop = failingLoop(t, (n) => (fails.has(n) ? Error('WEBGPU_LOST') : undefined))
  // Failing at every frame, frames 1.5 s apart: said once.
  for (const ms of [0, 1500, 3000]) await loop.at(ms)
  assert.equal(loop.said().length, 1, 'the same failure at a slow pace: said once')
  // Drawn whole half a second after it: failing again is not said.
  for (const ms of [3500, 3600]) await loop.at(ms)
  assert.equal(loop.said().length, 1, 'whole too soon after: not again')
  // Drawn whole a second and more after it: failing again is said.
  for (const ms of [5000, 5100]) await loop.at(ms)
  t.mock.timers.tick(1000)
  assert.equal(loop.drawn(), 8)
  assert.equal(loop.said().length, 2, 'whole a second after, then failed: said again')
})

test('a failure owed goes unsaid once a newer one is said before it, the order kept', async (t) => {
  const loop = failingLoop(t, (n) => (n > 1 ? Error(`failure ${'ABC'[n - 2]}`) : undefined))
  for (const ms of [0, 990, 1005]) await loop.at(ms)
  t.mock.timers.tick(1000)
  assert.deepEqual(
    loop.said(),
    ['Error: failure A', 'Error: failure C'],
    'B, outrun by C, never said after it',
  )
})
