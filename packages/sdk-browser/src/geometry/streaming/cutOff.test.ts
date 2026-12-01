// A page whose address is cut off — its server answers a probe of it, its read still fails by the
// network: CORS, a refusal — is refused at its first confirmed cut-off, as one past its tries, by
// name, its object with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'

test('a page whose address is cut off is refused at once, by name: never waited for', async (t) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit = {}) => {
    if (init.cache === 'no-store') return new Response(null) // its server answers a probe
    throw new TypeError('Failed to fetch')
  })
  const said: string[] = []
  const pages = [{ url: 'a.bin', bytes: 4, sha256: '' }]
  const streamer = createPageStreamer(pages, 'http://cors/', {
    cache: createPageCache(),
    onStalled: ({ cause }) => void said.push(String(cause)),
  })
  t.after(() => streamer.dispose())
  let error: unknown
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch((e) => (error = e))
  for (; clock.now < 10_000 && !error;) {
    clock.now += 50
    t.mock.timers.tick(50)
    for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
  }
  assert.match(
    String(error),
    /PAGE_STREAM_FAILED: a\.bin after one attempt: .*cannot read http:\/\/cors\/a\.bin: CORS or refused/,
  )
  assert.deepEqual(
    [streamer.failed('a.bin'), said.length],
    [true, 1],
    'refused for good, said once',
  )
})
