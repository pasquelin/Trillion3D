// A page whose origin is cut off — the gate's probe reaches its server, its reads still fail: CORS,
// a refusal — is no wait on the network: after three such failures in a row its askers are refused
// with words that say so (`awaitPages` with them), and said once more; its key is never given up:
// it waits and is asked again, and every later asker is refused at its next failure; the network
// down meanwhile starts the count again.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'

/** A streamer of `a.bin` under `base`, on an origin of its own (a gate is an origin's for the whole
 *  file's tests), whose reads fail by the network, its probe answered while
 *  `reachable` holds, the clock in the test's hands: what is said, and `step`, the clock moved. */
function cutOff(t: TestContext, base: string) {
  const clock = { now: 0 },
    reachable = { now: true }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit = {}) => {
    if (init.method === 'HEAD' && reachable.now) return new Response(null, { status: 200 })
    throw new TypeError('Failed to fetch')
  })
  const said: string[] = []
  const pages = [{ url: 'a.bin', bytes: 4, sha256: '' }]
  const streamer = createPageStreamer(pages, base, {
    cache: createPageCache(),
    onStalled: ({ cause }) => void said.push(String(cause)),
  })
  t.after(() => streamer.dispose())
  const step = async (ms: number) => {
    for (const end = clock.now + ms; clock.now < end;) {
      clock.now += 50
      t.mock.timers.tick(50)
      for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
    }
  }
  /** `a.bin` asked: how it ended, as it stands. */
  const ask = () => {
    const state = { error: undefined as unknown }
    void streamer.request(['a.bin'], { signal: streamer.signal }).catch((e) => (state.error = e))
    return state
  }
  return { streamer, said, step, ask, reachable }
}

test('a page whose origin is cut off refuses its askers by name after three failures, and every later one at its next', async (t) => {
  const { streamer, said, step, ask } = cutOff(t, 'http://cors/')
  const first = ask()
  await step(80_000)
  assert.match(
    String(first.error),
    /PAGE_STREAM_FAILED: a\.bin .*cannot read http:\/\/cors: CORS or refused/,
  )
  assert.equal(said.length, 2, 'said at its first failure, then once found cut off')
  assert.match(said[1], /cannot read http:\/\/cors: CORS or refused/)
  assert.deepEqual(
    [streamer.failed('a.bin'), streamer.stats().failed],
    [false, 1],
    'never given up',
  )
  const later = ask()
  await step(1_000)
  assert.deepEqual([later.error, streamer.loading('a.bin')], [undefined, true], 'it waits its turn')
  await step(130_000)
  assert.match(String(later.error), /cannot read http:\/\/cors/, 'refused at its next failure')
  assert.equal(said.length, 2, 'said no more')
})

test('the network down between two failures of a cut-off origin starts their count again', async (t) => {
  const { said, step, ask, reachable } = cutOff(t, 'http://blink/')
  const asked = ask()
  await step(30_000) // a first failure, cut off
  reachable.now = false // the network down: its probe fails, its reads wait
  await step(60_000)
  reachable.now = true
  await step(60_000) // cut off again: the count begins anew
  assert.equal(asked.error, undefined, 'never three in a row: no asker refused')
  assert.equal(said.length, 1)
})
